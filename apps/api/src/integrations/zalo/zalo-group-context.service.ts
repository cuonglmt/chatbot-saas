import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { ZALO_GROUP_NAMES } from './zalo-groups.data';

export interface GroupContextEntry {
  t: number; // epoch ms
  oa: boolean; // true = OA/ASM reply, false = customer/other member
  s: string; // sender id (Zalo userId) — to keep only the reporter's own messages
  name: string;
  text: string;
  img?: string; // image url for a NON-@ image message (so the ticket can still OCR + attach it)
}

/**
 * Per-Zalo-group rolling context buffer. Zalo group events carry the group id in
 * `recipient.id`; a single OA serves many groups, so we key by that. We record EVERY group
 * message — customer messages AND OA/ASM replies (`oa_send_group_*`) — even ones that don't
 * @-mention the OA and never become tickets. When an @-message does create a ticket, the
 * orchestrator reads this buffer (by the group mapped to the conversation) and embeds the
 * surrounding thread (reporter + ASM) as context, so the ticket reflects the real discussion.
 *
 * Pure Redis, best-effort: any failure is swallowed (never breaks ingestion). TTL-bounded.
 */
@Injectable()
export class ZaloGroupContextService implements OnModuleDestroy {
  private readonly logger = new Logger(ZaloGroupContextService.name);
  private readonly redis: Redis;
  private readonly enabled: boolean;
  private readonly ttl: number;
  private readonly cap: number;

  private readonly MSGS_KEY = (groupId: string) => `zalo:gctx:${groupId}`;
  private readonly CONV_KEY = (chatwootConvId: number | string) => `zalo:gctx:conv:${chatwootConvId}`;

  constructor(private readonly config: ConfigService) {
    this.redis = new Redis({
      host: this.config.get('REDIS_HOST', 'localhost'),
      port: this.config.get('REDIS_PORT', 6379),
      password: this.config.get('REDIS_PASSWORD'),
    });
    this.enabled = this.config.get('ZALO_GROUP_CONTEXT_ENABLED', 'true') !== 'false';
    this.ttl = parseInt(this.config.get('ZALO_GROUP_CONTEXT_TTL_S', '900'), 10); // 15 min
    this.cap = parseInt(this.config.get('ZALO_GROUP_CONTEXT_MAX', '25'), 10);
    this.logger.log(`ZaloGroupContext: ${this.enabled ? 'enabled' : 'OFF'} (ttl=${this.ttl}s, cap=${this.cap})`);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Resolve a Zalo group id → its human name (from docs/group-zalo.xlsx). Null if unknown. */
  groupName(groupId: string | null | undefined): string | null {
    if (!groupId) return null;
    return ZALO_GROUP_NAMES[groupId] || null;
  }

  /** The Zalo group id mapped to a Chatwoot conversation (set on @-bridge), or null. */
  async groupForConversation(chatwootConvId: number | string): Promise<string | null> {
    if (!chatwootConvId) return null;
    try {
      const mapRaw = await this.redis.get(this.CONV_KEY(chatwootConvId));
      if (!mapRaw) return null;
      try {
        return JSON.parse(mapRaw).g || null;
      } catch {
        return mapRaw; // old plain-string format = groupId
      }
    } catch {
      return null;
    }
  }

  /** Record one group message into its group's rolling buffer (best-effort). */
  async record(groupId: string, entry: GroupContextEntry): Promise<void> {
    if (!this.enabled || !groupId || !entry.text) return;
    try {
      const key = this.MSGS_KEY(groupId);
      await this.redis
        .multi()
        .rpush(key, JSON.stringify(entry))
        .ltrim(key, -this.cap, -1)
        .expire(key, this.ttl)
        .exec();
    } catch (e: any) {
      this.logger.debug(`gctx record failed: ${e?.message}`);
    }
  }

  /** Remember which group + reporter a Chatwoot conversation belongs to (set on @-bridge). */
  async mapConversation(
    chatwootConvId: number | string,
    groupId: string,
    reporterId: string,
  ): Promise<void> {
    if (!this.enabled || !groupId || !chatwootConvId) return;
    try {
      await this.redis.set(
        this.CONV_KEY(chatwootConvId),
        JSON.stringify({ g: groupId, r: reporterId || '' }),
        'EX',
        this.ttl,
      );
    } catch (e: any) {
      this.logger.debug(`gctx map failed: ${e?.message}`);
    }
  }

  /**
   * The recent group thread for a Chatwoot conversation + the reporter id, so the caller can
   * keep only the reporter's own messages + ASM/OA replies (drop other members' chatter).
   */
  async contextForConversation(
    chatwootConvId: number | string,
  ): Promise<{ entries: GroupContextEntry[]; reporterId: string }> {
    const empty = { entries: [] as GroupContextEntry[], reporterId: '' };
    if (!this.enabled || !chatwootConvId) return empty;
    try {
      const mapRaw = await this.redis.get(this.CONV_KEY(chatwootConvId));
      if (!mapRaw) return empty;
      let groupId = '';
      let reporterId = '';
      try {
        const m = JSON.parse(mapRaw);
        groupId = m.g || '';
        reporterId = m.r || '';
      } catch {
        groupId = mapRaw; // backward-compat with the old plain-string value
      }
      if (!groupId) return empty;
      const raw = await this.redis.lrange(this.MSGS_KEY(groupId), 0, -1);
      const entries = raw
        .map((s) => {
          try {
            return JSON.parse(s) as GroupContextEntry;
          } catch {
            return null;
          }
        })
        .filter((e): e is GroupContextEntry => !!e)
        .sort((a, b) => a.t - b.t);
      return { entries, reporterId };
    } catch (e: any) {
      this.logger.debug(`gctx context failed: ${e?.message}`);
      return empty;
    }
  }

  async onModuleDestroy() {
    await this.redis.quit().catch(() => undefined);
  }
}
