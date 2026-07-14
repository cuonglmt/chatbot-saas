import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { KnowledgeBaseService } from './knowledge-base.service';
import { isLowValue } from './utils/low-value.util';
import { DraftJudgeService, JudgeResult } from './draft-judge.service';

export interface CaptureLearningInput {
  organizationId: string;
  system?: string | null;
  question: string;
  answer: string;
  chatwootConversationId?: number | null;
  conversationDbId?: string | null;
  agentName?: string | null;
  /**
   * Skip the aggressive small-talk/short-message filter. Set by the relearning pairing
   * path, where an LLM has ALREADY extracted+vetted a clean (question, answer) pair and
   * explicitly judged it a real resolution — re-applying the raw-message heuristics there
   * only drops valid but concise pairs ("Bấm F5", "Lỗi 404?").
   */
  trusted?: boolean;
}

/**
 * Learning loop: turn an agent's answer to an escalated question into a PENDING
 * knowledge-base draft. Drafts are stored with sourceType='learned',
 * processingStatus='draft', isActive=false → invisible to RAG (vector search
 * requires is_active=true AND processing_status='indexed'). An admin reviews and
 * approves; approval chunks+embeds the content so future questions are answered.
 */
@Injectable()
export class KnowledgeLearningService {
  private readonly logger = new Logger(KnowledgeLearningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly kb: KnowledgeBaseService,
    private readonly draftJudge: DraftJudgeService,
  ) {}

  async capture(input: CaptureLearningInput): Promise<{ created: boolean; id?: string }> {
    const question = (input.question || '').trim();
    const answer = (input.answer || '').trim();
    if (question.length < 5 || answer.length < 5) return { created: false };

    // Skip small talk / acknowledgements on either side — these were flooding the
    // review queue with drafts like "cám ơn nhé!" and "ok rồi em nhé thanks".
    // Bypassed for trusted (LLM-vetted) pairs so valid-but-concise answers aren't dropped.
    if (!input.trusted && (isLowValue(question) || isLowValue(answer))) {
      this.logger.debug(
        `Skipped low-value learning capture (q="${question.slice(0, 40)}" a="${answer.slice(0, 40)}")`,
      );
      return { created: false };
    }

    const system = (input.system || '').toUpperCase();
    const title = question.length > 200 ? `${question.slice(0, 197)}…` : question;

    // Dedup: one pending draft per (conversation, question).
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: {
        organizationId: input.organizationId,
        sourceType: 'learned',
        processingStatus: 'draft',
        title,
      },
      select: { id: true },
    });
    if (existing) return { created: false, id: existing.id };

    const tags = ['learned'];
    if (['COS', 'STM', 'SWM'].includes(system)) tags.unshift(system); // tags[0] = system → used by RAG system filter

    const row = await this.prisma.knowledgeBase.create({
      data: {
        organizationId: input.organizationId,
        title,
        content: answer,
        contentType: 'text',
        language: 'vi',
        sourceType: 'learned',
        category: 'learned',
        tags,
        visibility: 'organization',
        processingStatus: 'draft',
        isActive: false, // hidden from RAG until approved
        contentChunks: [],
        metadata: {
          question,
          answer,
          system: system || null,
          chatwootConversationId: input.chatwootConversationId ?? null,
          conversationDbId: input.conversationDbId ?? null,
          agentName: input.agentName ?? null,
        },
      },
      select: { id: true },
    });
    this.logger.log(`Captured learned KB draft ${row.id} (system=${system || '—'})`);
    // Phase B: score the draft in the background so the review queue can rank it. Never blocks
    // capture / relearning; judge disabled or failing → draft stays unscored (still reviewable).
    if (this.draftJudge.isEnabled()) {
      void this.scoreDraft(input.organizationId, row.id, { question, answer, system, title }).catch(
        () => undefined,
      );
    }
    return { created: true, id: row.id };
  }

  /** Judge a draft and store the verdict in `metadata.judge` (fire-and-forget from capture). */
  private async scoreDraft(
    organizationId: string,
    id: string,
    data: { question: string; answer: string; system?: string | null; title: string },
  ): Promise<void> {
    try {
      const judge = await this.draftJudge.judge({ organizationId, ...data });
      if (!judge) return;
      const row = await this.prisma.knowledgeBase.findUnique({
        where: { id },
        select: { metadata: true },
      });
      const metadata = { ...(((row?.metadata as any) ?? {}) as Record<string, any>), judge };
      await this.prisma.knowledgeBase.update({ where: { id }, data: { metadata: metadata as any } });
    } catch (e: any) {
      this.logger.debug(`scoreDraft ${id} failed: ${e?.message}`);
    }
  }

  async listPending(organizationId: string, limit = 50) {
    const where = {
      organizationId,
      sourceType: 'learned',
      processingStatus: 'draft',
      isActive: false,
    };
    const [items, total] = await Promise.all([
      this.prisma.knowledgeBase.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.max(1, Math.min(limit, 200)),
        select: { id: true, title: true, content: true, tags: true, metadata: true, createdAt: true },
      }),
      this.prisma.knowledgeBase.count({ where }),
    ]);
    // Phase B: surface higher-quality drafts first. Attach the judge verdict and rank by score
    // (unscored → neutral 0.5 so they sit in the middle, not hidden). Stable sort keeps newest-
    // first within an equal score. Note: ranks only within this page (≤200) — DB-level ordering
    // on a JSON field isn't portable; fine while the backlog fits a page.
    const ranked = items
      .map((it) => ({ ...it, judge: (((it.metadata as any)?.judge as JudgeResult) ?? null) }))
      .sort((a, b) => (b.judge?.score ?? 0.5) - (a.judge?.score ?? 0.5));
    return { items: ranked, total };
  }

  /**
   * Bulk-reject a page of drafts (backlog hygiene). Scoped to processingStatus='draft'
   * so a concurrent approve wins the race; rejected rows are recoverable (nothing is
   * deleted). Deliberately no bulk-approve — approving runs indexing and needs human eyes.
   */
  async rejectMany(organizationId: string, ids: string[]): Promise<{ count: number }> {
    if (!Array.isArray(ids) || ids.length === 0) return { count: 0 };
    if (ids.length > 200) throw new BadRequestException('Tối đa 200 drafts mỗi lần');
    const { count } = await this.prisma.knowledgeBase.updateMany({
      where: {
        id: { in: ids },
        organizationId,
        sourceType: 'learned',
        processingStatus: 'draft',
      },
      data: { processingStatus: 'rejected', isActive: false },
    });
    this.logger.log(`Bulk-rejected ${count}/${ids.length} learned draft(s)`);
    return { count };
  }

  /** Approve a draft: optional edit, activate, then chunk+embed so RAG can use it. */
  async approve(
    organizationId: string,
    id: string,
    opts: { title?: string; content?: string } = {},
  ) {
    const draft = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, sourceType: 'learned' },
    });
    if (!draft) throw new NotFoundException('Learned draft not found');

    const content = (opts.content ?? draft.content ?? '').trim();
    // Apply edits first, but DON'T activate yet — only flip isActive after indexing
    // succeeds, so a failed embedding leaves it as an inactive draft (still in the
    // review queue for retry) rather than a half-activated, un-indexed entry.
    await this.prisma.knowledgeBase.update({
      where: { id },
      data: {
        ...(opts.title ? { title: opts.title } : {}),
        ...(opts.content !== undefined ? { content } : {}),
      },
    });
    await this.kb.indexContent(organizationId, id, content);
    await this.prisma.knowledgeBase.update({ where: { id }, data: { isActive: true } });
    this.logger.log(`Approved + indexed learned KB ${id}`);
    return { success: true, id };
  }

  async reject(organizationId: string, id: string) {
    const draft = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, sourceType: 'learned' },
      select: { id: true },
    });
    if (!draft) throw new NotFoundException('Learned draft not found');
    await this.prisma.knowledgeBase.update({
      where: { id },
      data: { processingStatus: 'rejected', isActive: false },
    });
    return { success: true, id };
  }
}
