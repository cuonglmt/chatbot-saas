import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { ZaloGroupContextService } from '../../integrations/zalo/zalo-group-context.service';
import { sanitizeZaloText } from './zalo-text.util';

export interface RecordMissInput {
  organizationId: string;
  chatwootConversationId: number;
  chatwootConversationDbId: string;
  system?: string | null;
  detectedBy?: string;
  topScore?: number | null;
}

/**
 * Records a RAG miss (orchestrator escalated → `needs-agent`) into `knowledge_gaps`.
 * Snapshots the Zalo group id + reporter at detection time (the Redis mapping is a
 * 15-min TTL) so the relearning scheduler can later find the ASM's answer in
 * `zalo_group_messages` and pair it into a KB draft. Never throws — a failure here
 * must not break the orchestrator's delivery path.
 */
@Injectable()
export class KnowledgeGapService {
  private readonly logger = new Logger(KnowledgeGapService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly groupContext: ZaloGroupContextService,
  ) {}

  async recordMiss(input: RecordMissInput): Promise<void> {
    try {
      // Resolve group + reporter from the (still-fresh) Redis buffer, plus the reporter's
      // own messages as the question text. The pairing LLM later refines this from the
      // full group thread, so an approximate question here is fine.
      const [{ entries, reporterId }, zaloGroupId] = await Promise.all([
        this.groupContext.contextForConversation(input.chatwootConversationId),
        this.groupContext.groupForConversation(input.chatwootConversationId),
      ]);

      const question = this.buildQuestion(entries, reporterId);
      if (!question) return; // nothing to attribute the miss to yet

      // Dedup: one OPEN gap per conversation → bump occurrences instead of duplicating.
      // Also refresh `question` to the latest miss: a conversation can raise several distinct
      // unanswered questions, and the pairing LLM reads the full group thread anyway, so
      // tracking the most recent question (rather than only the first) is the useful signal.
      const existing = await this.prisma.knowledgeGap.findFirst({
        where: {
          organizationId: input.organizationId,
          chatwootConversationId: input.chatwootConversationId,
          status: 'open',
        },
        select: { id: true },
      });
      if (existing) {
        await this.prisma.knowledgeGap.update({
          where: { id: existing.id },
          data: { occurrences: { increment: 1 }, question },
        });
        return;
      }

      await this.prisma.knowledgeGap.create({
        data: {
          organizationId: input.organizationId,
          chatwootConversationId: input.chatwootConversationId,
          zaloGroupId: zaloGroupId ?? null,
          reporterZaloId: reporterId || null,
          question,
          system: input.system ? input.system.toUpperCase() : null,
          detectedBy: input.detectedBy ?? 'orchestrator',
          topScore: input.topScore ?? null,
          status: 'open',
        },
      });
      this.logger.log(
        `Recorded knowledge gap (conv=${input.chatwootConversationId}, group=${zaloGroupId ?? '—'})`,
      );
    } catch (e: any) {
      this.logger.debug(`recordMiss failed (non-fatal): ${e?.message}`);
    }
  }

  /** Reporter's own recent messages in the group = the customer question. */
  private buildQuestion(
    entries: Array<{ oa: boolean; s: string; text: string }>,
    reporterId: string,
  ): string {
    // Sanitize BEFORE filtering so entries that were only a mention/media placeholder
    // ("[Hình ảnh]", "[@2000...]") drop out entirely instead of becoming the question.
    const mine = entries
      .filter((e) => !e.oa && (!reporterId || e.s === reporterId))
      .map((e) => sanitizeZaloText(e.text))
      .filter(Boolean);
    const pool = mine.length ? mine : entries.filter((e) => !e.oa).map((e) => sanitizeZaloText(e.text));
    const joined = pool
      .filter(Boolean)
      .slice(-5)
      .join('\n')
      .trim();
    return joined.length > 1000 ? joined.slice(0, 1000) : joined;
  }
}
