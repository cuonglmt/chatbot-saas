import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';
import { IssueData } from '@/ai-engine/conversation-analyzer.service';
import { LlmChainService } from '@/ai-engine/llm-chain.service';

export interface PendingConfirmation {
  id: string;
  issues: IssueData[];
  sourceContext: string | null;
}

/**
 * Holds a per-conversation "do you want a ticket?" ask so the next customer
 * message (Có/Không) resolves into ticket creation or a polite close. Only one
 * awaiting record per conversation; opening a new one supersedes the old.
 */
@Injectable()
export class TicketConfirmationService {
  private readonly logger = new Logger(TicketConfirmationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: LlmChainService,
  ) {}

  /** The still-open ask for this conversation, if any. Expires after `maxAgeMin`. */
  async findAwaiting(
    conversationId: string,
    maxAgeMin = 120,
  ): Promise<PendingConfirmation | null> {
    const row = await this.prisma.ticketConfirmation.findFirst({
      where: { conversationId, status: 'awaiting' },
      orderBy: { askedAt: 'desc' },
    });
    if (!row) return null;
    if (Date.now() - row.askedAt.getTime() > maxAgeMin * 60000) {
      await this.resolve(row.id, 'expired');
      return null;
    }
    return { id: row.id, issues: (row.issues as any) ?? [], sourceContext: row.sourceContext };
  }

  /** Open a fresh ask (supersedes any prior awaiting one for this conversation). */
  async open(input: {
    conversationId: string;
    organizationId: string;
    issues: IssueData[];
    sourceContext?: string | null;
  }): Promise<void> {
    try {
      await this.prisma.ticketConfirmation.updateMany({
        where: { conversationId: input.conversationId, status: 'awaiting' },
        data: { status: 'expired' },
      });
      await this.prisma.ticketConfirmation.create({
        data: {
          conversationId: input.conversationId,
          organizationId: input.organizationId,
          issues: input.issues as any,
          sourceContext: input.sourceContext ?? null,
          status: 'awaiting',
        },
      });
    } catch (e: any) {
      this.logger.warn(`open confirmation failed (non-fatal): ${e?.message}`);
    }
  }

  async resolve(id: string, status: 'confirmed' | 'declined' | 'expired'): Promise<void> {
    try {
      await this.prisma.ticketConfirmation.update({ where: { id }, data: { status } });
    } catch (e: any) {
      this.logger.debug(`resolve confirmation ${id} failed: ${e?.message}`);
    }
  }

  /**
   * Awaiting asks that have gone unanswered for `remindMin` and have NOT been reminded yet
   * → candidates for a single follow-up nudge. Returns the conversation + org so the caller
   * can resolve the Chatwoot conversation id and send the reminder.
   */
  async findRemindCandidates(remindMin: number, limit = 50) {
    const cutoff = new Date(Date.now() - remindMin * 60000);
    return this.prisma.ticketConfirmation.findMany({
      where: { status: 'awaiting', remindedAt: null, askedAt: { lte: cutoff } },
      orderBy: { askedAt: 'asc' },
      take: limit,
      select: { id: true, conversationId: true, organizationId: true },
    });
  }

  /** Awaiting asks already reminded ≥ `closeMin` ago with still no reply → close (expire). */
  async findCloseCandidates(closeMin: number, limit = 50) {
    const cutoff = new Date(Date.now() - closeMin * 60000);
    return this.prisma.ticketConfirmation.findMany({
      where: { status: 'awaiting', remindedAt: { not: null, lte: cutoff } },
      orderBy: { remindedAt: 'asc' },
      take: limit,
      select: { id: true, conversationId: true, organizationId: true },
    });
  }

  async markReminded(id: string): Promise<void> {
    try {
      await this.prisma.ticketConfirmation.update({
        where: { id },
        data: { remindedAt: new Date() },
      });
    } catch (e: any) {
      this.logger.debug(`markReminded ${id} failed: ${e?.message}`);
    }
  }

  /** Classify a customer reply to the "tạo phiếu không?" ask as yes / no / unclear (LLM-based). */
  async classifyReply(text: string, organizationId?: string): Promise<'yes' | 'no' | 'unclear'> {
    const raw = (text || '').trim();
    if (!raw) return 'unclear';
    // Classify via the LLM. The old accent-stripped keyword-SUBSTRING heuristic misread
    // ubiquitous Vietnamese/logistics tokens — "500 kg"/"khối" → matched NO, "có thể" → matched
    // YES, a '?'/interrogative → dropped a real confirmation — so it created or declined tickets
    // wrongly. Fail-safe: no provider OR any error → 'unclear', which the orchestrator handles as
    // a fresh message (never a wrong ticket create/decline).
    if (this.chain.providerCount() === 0) return 'unclear';
    try {
      const res = await this.chain.completeMessages(
        [
          {
            role: 'system',
            content:
              'Bối cảnh: bot vừa hỏi khách "Bạn có muốn mình tạo phiếu hỗ trợ cho vấn đề này không?". ' +
              'Phân loại câu trả lời của khách thành ĐÚNG MỘT từ: yes | no | unclear.\n' +
              '- yes = khách đồng ý tạo phiếu (vd "có", "ừ", "ok", "tạo giúp mình", "vâng").\n' +
              '- no = khách từ chối / không cần (vd "thôi", "không cần", "để sau", "tự xử lý được").\n' +
              '- unclear = KHÔNG phải câu trả lời Có/Không cho câu hỏi đó (hỏi việc khác, mô tả vấn đề mới, mơ hồ).\n' +
              'CHỈ in ra đúng một từ: yes, no, hoặc unclear.',
          },
          { role: 'user', content: raw.slice(0, 500) },
        ],
        { label: 'ticket-confirm-', temperature: 0, maxTokens: 8, timeoutMsOverride: 15000, orgId: organizationId },
      );
      const out = (res?.text || '').toLowerCase();
      if (/\bno\b/.test(out)) return 'no';
      if (/\byes\b/.test(out)) return 'yes';
      return 'unclear';
    } catch (e: any) {
      this.logger.debug(`classifyReply LLM failed: ${e?.message}`);
      return 'unclear';
    }
  }
}
