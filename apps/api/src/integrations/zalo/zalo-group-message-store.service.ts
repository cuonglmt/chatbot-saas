import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/services/prisma.service';

export interface PersistGroupMessageInput {
  /** Chatwoot inbox id the OA maps to → used to resolve organizationId. */
  chatwootInboxId: number | string;
  system?: string | null;
  zaloGroupId: string;
  senderZaloId: string;
  isOa: boolean;
  senderName?: string | null;
  text: string;
  imgUrl?: string | null;
  eventTs: Date;
}

/**
 * Durably persists Zalo group messages (customer AND ASM/OA replies) into
 * `zalo_group_messages`. The `oa_send_group_*` (ASM answer) stream is otherwise
 * only kept in a 15-min Redis buffer (ZaloGroupContextService) and dropped — this
 * is the persistent knowledge source the relearning loop pairs from.
 *
 * Best-effort: every failure is swallowed so it can never break Zalo ingestion
 * (the hottest path). Resolves organizationId from CHATWOOT_INBOX_ORG_MAPPING,
 * the same mapping the Chatwoot webhook uses.
 */
@Injectable()
export class ZaloGroupMessageStore {
  private readonly logger = new Logger(ZaloGroupMessageStore.name);
  private readonly inboxOrgMapping = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    try {
      const raw = this.config.get('CHATWOOT_INBOX_ORG_MAPPING', '{}');
      const mapping = JSON.parse(raw);
      for (const [inboxId, orgId] of Object.entries(mapping)) {
        this.inboxOrgMapping.set(String(inboxId), orgId as string);
      }
    } catch (e: any) {
      this.logger.warn(`Invalid CHATWOOT_INBOX_ORG_MAPPING: ${e?.message}`);
    }
  }

  async persist(input: PersistGroupMessageInput): Promise<void> {
    try {
      const organizationId = this.inboxOrgMapping.get(String(input.chatwootInboxId));
      if (!organizationId) return; // no org mapping → nothing to attribute to
      const text = (input.text || '').trim();
      // OA/ASM replies are the whole point of this table and are identified by isOa (not by
      // sender id) downstream, so an oa_send_group event that lacks a sender id must NOT be
      // dropped — fall back to a placeholder id. Customer messages still need a real sender id
      // (used to isolate the reporter's own messages during pairing).
      const senderZaloId = (input.senderZaloId || '').trim() || (input.isOa ? 'oa' : '');
      if (!input.zaloGroupId || !senderZaloId || !text) return;

      await this.prisma.zaloGroupMessage.create({
        data: {
          organizationId,
          zaloGroupId: input.zaloGroupId,
          senderZaloId,
          isOa: input.isOa,
          senderName: input.senderName ?? null,
          text,
          imgUrl: input.imgUrl ?? null,
          system: input.system ? input.system.toUpperCase() : null,
          eventTs: input.eventTs,
        },
      });
    } catch (e: any) {
      // Never break ingestion; this is a best-effort side write.
      this.logger.debug(`persist group message failed: ${e?.message}`);
    }
  }
}
