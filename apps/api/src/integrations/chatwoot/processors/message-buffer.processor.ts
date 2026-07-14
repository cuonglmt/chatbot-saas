import { Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Job, Queue } from 'bull';
import { MessageBufferService } from '../services/message-buffer.service';

interface FlushJob {
  conversationId: string;
}

/**
 * Consumes `flush-conversation` wakeups. When the conversation buffer is ready
 * (quiet long enough, or hit a safety cap), drains it and enqueues ONE batched
 * `process-message` job onto the `ai-response` queue. Otherwise reschedules the
 * wakeup for the remaining quiet window.
 */
@Processor('message-buffer')
export class MessageBufferProcessor {
  private readonly logger = new Logger(MessageBufferProcessor.name);

  constructor(
    private readonly buffer: MessageBufferService,
    @InjectQueue('ai-response') private readonly aiQueue: Queue,
  ) {}

  @Process('flush-conversation')
  async flush(job: Job<FlushJob>) {
    const { conversationId } = job.data;
    const result = await this.buffer.drainIfReady(conversationId);

    if (!result.ready) {
      // remainingMs === 0 means the buffer is already empty/drained (e.g. a stale
      // wakeup after a cap flush) — do nothing, or we'd reschedule delay=0 forever.
      if (result.remainingMs <= 0) {
        return { rescheduled: false, empty: true };
      }
      // Not quiet yet — re-arm with a UNIQUE wakeup. We're inside the active job
      // whose jobId still exists, so a coalesced (fixed) id would be ignored.
      await this.buffer.scheduleWakeup(conversationId, result.remainingMs, true);
      return { rescheduled: true, in: result.remainingMs };
    }

    if (result.messageIds.length === 0 || !result.meta) {
      return { drained: 0 };
    }

    const { meta } = result;
    await this.aiQueue.add(
      'process-message',
      {
        organizationId: meta.orgId,
        conversationId,
        messageId: result.messageIds[result.messageIds.length - 1],
        messageIds: result.messageIds,
        chatwootConversationId: meta.chatwootConvId,
        chatwootInboxId: meta.chatwootInboxId,
        priority: meta.priority,
      },
      {
        priority: meta.priority,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 500 },
        // Must exceed the orchestrator's worst-case LLM time (router timeout × rounds
        // + per-issue RAG calls). The 30s global default would kill the job mid-pipeline
        // and retry it — re-running already-persisted ticket/Problem side effects.
        timeout: parseInt(process.env.ORCH_JOB_TIMEOUT_MS ?? '120000', 10),
      },
    );

    this.logger.log(
      `Flushed ${result.messageIds.length} message(s) for conversation ${conversationId} -> ai-response`,
    );
    return { drained: result.messageIds.length };
  }
}
