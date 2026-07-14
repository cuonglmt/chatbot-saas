import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import Redis from 'ioredis';

/**
 * Reference to a buffered message (the message is already persisted as a
 * ChatwootMessage; we only keep a lightweight ref here).
 */
export interface BufferedMessageRef {
  conversationId: string;
  messageId: string;
  createdAt: number; // epoch ms
  orgId: string;
  chatwootConvId: number;
  chatwootInboxId: number;
  priority: number;
  /** This message carries an attachment (screenshot). When it's the LAST message we extend the
   *  quiet window so the customer's follow-up text describing the error joins the same batch
   *  (the vision OCR uses that text as context). */
  hasAttachment?: boolean;
}

interface BufferMeta {
  firstMsgAt: number;
  lastMsgAt: number;
  count: number;
  orgId: string;
  chatwootConvId: number;
  chatwootInboxId: number;
  priority: number;
}

export interface DrainResult {
  ready: boolean;
  /** When not ready, how long to wait before re-checking (ms). */
  remainingMs: number;
  messageIds: string[];
  meta: BufferMeta | null;
}

/**
 * Debounce buffer for inbound conversation messages.
 *
 * Design: the Redis LIST is the source of truth; a delayed Bull
 * `flush-conversation` job is merely a wakeup that re-validates the buffer when
 * it fires. A stale wakeup just reschedules itself — a message is never lost —
 * and the buffer survives an app restart (unlike an in-process setTimeout).
 *
 * Follows the ioredis usage pattern of {@link SyncLockService}.
 */
@Injectable()
export class MessageBufferService implements OnModuleDestroy {
  private readonly logger = new Logger(MessageBufferService.name);
  private readonly redis: Redis;

  private readonly enabled: boolean;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly maxMsgs: number;
  private readonly ttlSeconds: number;
  private readonly imageExtraMs: number;

  // Monotonic suffix to keep reschedule wakeup jobIds unique within the process.
  private seq = 0;

  private readonly MSGS_KEY = (id: string) => `msgbuf:msgs:${id}`;
  private readonly META_KEY = (id: string) => `msgbuf:meta:${id}`;

  constructor(
    private readonly config: ConfigService,
    @InjectQueue('message-buffer') private readonly bufferQueue: Queue,
  ) {
    this.redis = new Redis({
      host: this.config.get('REDIS_HOST', 'localhost'),
      port: this.config.get('REDIS_PORT', 6379),
      password: this.config.get('REDIS_PASSWORD'),
    });

    this.enabled = this.config.get('MESSAGE_BUFFER_ENABLED', 'true') === 'true';
    this.debounceMs = parseInt(this.config.get('MESSAGE_BUFFER_DEBOUNCE_MS', '20000'), 10);
    this.maxWaitMs = parseInt(this.config.get('MESSAGE_BUFFER_MAX_WAIT_MS', '60000'), 10);
    this.maxMsgs = parseInt(this.config.get('MESSAGE_BUFFER_MAX_MSGS', '15'), 10);
    this.ttlSeconds = parseInt(this.config.get('MESSAGE_BUFFER_TTL_SECONDS', '300'), 10);
    // Extra quiet window added when the last buffered message has an attachment (capped by maxWait).
    this.imageExtraMs = parseInt(this.config.get('MESSAGE_BUFFER_IMAGE_EXTRA_MS', '10000'), 10);

    this.logger.log(
      `MessageBuffer: enabled=${this.enabled}, debounce=${this.debounceMs}ms, ` +
        `maxWait=${this.maxWaitMs}ms, maxMsgs=${this.maxMsgs}, imageExtra=${this.imageExtraMs}ms`,
    );
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Append a message ref to its conversation buffer and (re)schedule the flush
   * wakeup. Atomic append via Lua so concurrent webhooks for the same
   * conversation never lose a message.
   */
  async addMessage(ref: BufferedMessageRef): Promise<void> {
    const msgsKey = this.MSGS_KEY(ref.conversationId);
    const metaKey = this.META_KEY(ref.conversationId);

    // KEYS[1]=msgs, KEYS[2]=meta ; ARGV: messageId, now, ttl, orgId, chatwootConvId,
    // chatwootInboxId, priority, lastHasAtt(0/1)
    const lua = `
      redis.call('RPUSH', KEYS[1], cjson.encode({ messageId = ARGV[1], createdAt = tonumber(ARGV[2]) }))
      if redis.call('HEXISTS', KEYS[2], 'firstMsgAt') == 0 then
        redis.call('HSET', KEYS[2], 'firstMsgAt', ARGV[2])
        redis.call('HSET', KEYS[2], 'orgId', ARGV[4])
        redis.call('HSET', KEYS[2], 'chatwootConvId', ARGV[5])
        redis.call('HSET', KEYS[2], 'chatwootInboxId', ARGV[6])
        redis.call('HSET', KEYS[2], 'priority', ARGV[7])
      end
      redis.call('HSET', KEYS[2], 'lastMsgAt', ARGV[2])
      redis.call('HSET', KEYS[2], 'lastHasAtt', ARGV[8])
      local count = redis.call('HINCRBY', KEYS[2], 'count', 1)
      redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
      redis.call('EXPIRE', KEYS[2], tonumber(ARGV[3]))
      return count
    `;

    const now = Date.now();
    const count = (await this.redis.eval(
      lua,
      2,
      msgsKey,
      metaKey,
      ref.messageId,
      now.toString(),
      this.ttlSeconds.toString(),
      ref.orgId,
      ref.chatwootConvId.toString(),
      ref.chatwootInboxId.toString(),
      ref.priority.toString(),
      ref.hasAttachment ? '1' : '0',
    )) as number;

    // The append above is the durable record. Scheduling the wakeup is
    // best-effort: if it fails (e.g. Bull's Redis connection is down) we must
    // NOT rethrow, or the caller's fail-open path would enqueue a single-message
    // job for a message that is ALSO in the buffer — double-processing it once a
    // later message flushes the buffer. On failure the message stays buffered
    // and is flushed by the next message's wakeup.
    const cap = count >= this.maxMsgs;
    // If this (latest) message has an attachment, wait a bit longer so the customer's follow-up
    // text lands in the same batch. drainIfReady re-validates against the same effective window.
    const delay = cap ? 0 : this.debounceMs + (ref.hasAttachment ? this.imageExtraMs : 0);
    try {
      await this.scheduleWakeup(ref.conversationId, delay, cap);
    } catch (err: any) {
      this.logger.error(
        `Buffered message ${ref.messageId} but failed to schedule flush wakeup ` +
          `(conversation ${ref.conversationId}); it will flush on the next message: ${err?.message}`,
      );
    }
  }

  /**
   * Schedule a flush wakeup.
   *
   * - Coalesced (unique=false): fixed jobId so rapid-fire messages collapse to a
   *   single pending wakeup.
   * - Unique (unique=true): a fresh jobId. REQUIRED when rescheduling from inside
   *   an active wakeup — Bull ignores an add whose jobId still exists (the active
   *   job), which would silently drop the reschedule and strand the buffer.
   */
  async scheduleWakeup(conversationId: string, delay: number, unique = false): Promise<void> {
    const jobId = unique
      ? `flush:${conversationId}:${Date.now()}-${this.seq++}`
      : `flush:${conversationId}`;
    await this.bufferQueue.add(
      'flush-conversation',
      { conversationId },
      {
        delay,
        jobId,
        removeOnComplete: true,
        removeOnFail: { count: 100 },
      },
    );
  }

  /**
   * Atomically decide readiness and, if ready, drain the buffer. The LRANGE+DEL
   * happen in one Lua script so a message appended mid-flush is never dropped
   * (it either makes this batch or starts a fresh buffer for the next wakeup).
   */
  async drainIfReady(conversationId: string): Promise<DrainResult> {
    const msgsKey = this.MSGS_KEY(conversationId);
    const metaKey = this.META_KEY(conversationId);

    const lua = `
      if redis.call('EXISTS', KEYS[2]) == 0 then
        return cjson.encode({ ready = 0, remainingMs = 0, messages = {} })
      end
      local meta = redis.call('HGETALL', KEYS[2])
      local m = {}
      for i = 1, #meta, 2 do m[meta[i]] = meta[i+1] end
      local now = tonumber(ARGV[1])
      local quietFor = now - tonumber(m['lastMsgAt'])
      local waitedFor = now - tonumber(m['firstMsgAt'])
      local count = tonumber(m['count'])
      local debounce = tonumber(ARGV[2])
      local maxWait = tonumber(ARGV[3])
      local maxMsgs = tonumber(ARGV[4])
      local imageExtra = tonumber(ARGV[5])
      -- Last message had an attachment → extend the quiet window so a follow-up text joins it.
      if m['lastHasAtt'] == '1' then debounce = debounce + imageExtra end
      local ready = (quietFor >= debounce) or (waitedFor >= maxWait) or (count >= maxMsgs)
      if ready then
        local msgs = redis.call('LRANGE', KEYS[1], 0, -1)
        redis.call('DEL', KEYS[1])
        redis.call('DEL', KEYS[2])
        return cjson.encode({ ready = 1, remainingMs = 0, messages = msgs, meta = m })
      else
        local remaining = debounce - quietFor
        if remaining < 1000 then remaining = 1000 end
        return cjson.encode({ ready = 0, remainingMs = remaining, messages = {} })
      end
    `;

    const now = Date.now();
    const raw = (await this.redis.eval(
      lua,
      2,
      msgsKey,
      metaKey,
      now.toString(),
      this.debounceMs.toString(),
      this.maxWaitMs.toString(),
      this.maxMsgs.toString(),
      this.imageExtraMs.toString(),
    )) as string;

    const parsed = JSON.parse(raw) as {
      ready: number;
      remainingMs: number;
      messages: string[];
      meta?: Record<string, string>;
    };

    if (!parsed.ready) {
      return { ready: false, remainingMs: parsed.remainingMs, messageIds: [], meta: null };
    }

    // Sort by createdAt to preserve chronological order, dedupe message ids.
    const entries = parsed.messages
      .map((s) => JSON.parse(s) as { messageId: string; createdAt: number })
      .sort((a, b) => a.createdAt - b.createdAt);
    const seen = new Set<string>();
    const messageIds: string[] = [];
    for (const e of entries) {
      if (!seen.has(e.messageId)) {
        seen.add(e.messageId);
        messageIds.push(e.messageId);
      }
    }

    const meta = parsed.meta
      ? {
          firstMsgAt: Number(parsed.meta.firstMsgAt),
          lastMsgAt: Number(parsed.meta.lastMsgAt),
          count: Number(parsed.meta.count),
          orgId: parsed.meta.orgId,
          chatwootConvId: Number(parsed.meta.chatwootConvId),
          chatwootInboxId: Number(parsed.meta.chatwootInboxId),
          priority: Number(parsed.meta.priority),
        }
      : null;

    return { ready: true, remainingMs: 0, messageIds, meta };
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }
}
