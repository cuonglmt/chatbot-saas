import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/services/prisma.service';
import { LlmChainService } from '../../ai-engine/llm-chain.service';
import { normalizedTitleKey } from './utils/low-value.util';

export interface JudgeResult {
  score: number; // 0..1
  verdict: 'keep' | 'review' | 'drop';
  reasons: string[];
  model?: string;
  at?: string;
}

const RUBRIC_SYS =
  'Bạn là biên tập viên Cơ sở tri thức (KB) cho đội hỗ trợ hệ thống logistics Smartlog (TMS/WMS/COS). ' +
  'Nhiệm vụ: chấm một MỤC ỨNG VIÊN (cặp câu hỏi khách – giải đáp do nhân viên trả lời) xem có đáng đưa vào KB ' +
  'để trả lời khách trong tương lai không. CHỈ trả về JSON theo đúng định dạng yêu cầu.';

/**
 * LLM-judge for `learned` KB drafts (Phase B). Scores a captured (question, answer) pair on a
 * G-Eval-style rubric so the review queue can be prioritised (keep first) and, once the judge is
 * aligned to human approve/reject decisions, obvious junk auto-parked. Uses the shared
 * LlmChainService (no fine-tune, no Python). Fail-safe: any error/misparse → null (caller leaves
 * the draft untouched). Never auto-approves — indexing still needs a human.
 */
@Injectable()
export class DraftJudgeService {
  private readonly logger = new Logger(DraftJudgeService.name);
  private readonly enabled: boolean;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly chain: LlmChainService,
  ) {
    this.enabled = this.config.get<string>('KB_DRAFT_JUDGE_ENABLED', 'false') === 'true';
  }

  isEnabled(): boolean {
    return this.enabled && this.chain.providerCount() > 0;
  }

  /** Normalised titles of the org's INDEXED-active KB — used for the duplicate check. */
  async loadIndexedTitleKeys(organizationId: string): Promise<Set<string>> {
    const rows = await this.prisma.knowledgeBase.findMany({
      where: { organizationId, isActive: true, processingStatus: 'indexed' },
      select: { title: true },
    });
    return new Set(rows.map((r) => normalizedTitleKey(r.title || '')).filter(Boolean));
  }

  /**
   * Judge one draft. If it duplicates an already-indexed doc (same normalised title) it is a
   * cheap deterministic `drop` (no LLM call). Otherwise one LLM call scores the rubric.
   * @param dupKeys pass the pre-loaded indexed title-keys (backfill) to avoid re-querying per draft.
   */
  async judge(
    input: { organizationId: string; question: string; answer: string; system?: string | null; title: string },
    dupKeys?: Set<string>,
  ): Promise<JudgeResult | null> {
    const key = normalizedTitleKey(input.title || input.question || '');
    const keys = dupKeys ?? (await this.loadIndexedTitleKeys(input.organizationId));
    if (key && keys.has(key)) {
      return { score: 0.1, verdict: 'drop', reasons: ['Trùng tiêu đề với KB đã indexed'], model: 'rule', at: new Date().toISOString() };
    }

    if (this.chain.providerCount() === 0) return null;
    const user =
      `CÂU HỎI KHÁCH:\n${(input.question || '').slice(0, 1500)}\n\n` +
      `GIẢI ĐÁP (nhân viên):\n${(input.answer || '').slice(0, 3000)}\n\n` +
      `Hệ thống gán: ${input.system || '—'}\n\n` +
      `Chấm theo tiêu chí (nội bộ, không cần in ra):\n` +
      `- hasAnswer: giải đáp có nội dung hướng dẫn/thông tin THỰC (không phải chào/cảm ơn/"đã xử lý"/hỏi ngược).\n` +
      `- selfContained: hiểu được mà KHÔNG cần ngữ cảnh hội thoại riêng (không phụ thuộc "đơn này", "ảnh trên"…).\n` +
      `- reusable: tổng quát, dùng lại được cho khách khác (không phải xử lý cá biệt 1 đơn/1 người).\n` +
      `- systemTagOk: nội dung khớp hệ thống được gán (nếu có).\n\n` +
      `Trả về DUY NHẤT một JSON (không kèm chữ nào khác):\n` +
      `{"score": <số 0..1>, "verdict": "keep"|"review"|"drop", "reasons": ["lý do ngắn", ...]}\n` +
      `- keep (score ≥ 0.7): đạt cả 4 tiêu chí, nên duyệt vào KB.\n` +
      `- review (0.4–0.7): có ích nhưng cần người sửa/bổ sung.\n` +
      `- drop (< 0.4): rác/cá biệt/không có nội dung hữu ích → không nên vào KB.`;

    try {
      const res = await this.chain.completeMessages(
        [
          { role: 'system', content: RUBRIC_SYS },
          { role: 'user', content: user },
        ],
        { label: 'kb-judge-', temperature: 0.1, maxTokens: 400, orgId: input.organizationId },
      );
      const parsed = this.parse(res?.text);
      if (!parsed) return null;
      return { ...parsed, model: (res as any)?.provider ?? 'llm', at: new Date().toISOString() };
    } catch (e: any) {
      this.logger.debug(`judge failed: ${e?.message}`);
      return null;
    }
  }

  /** Extract + validate the JSON verdict; tolerant of prose around the object. Null on any doubt. */
  private parse(text: string | null | undefined): Pick<JudgeResult, 'score' | 'verdict' | 'reasons'> | null {
    if (!text) return null;
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    let obj: any;
    try {
      obj = JSON.parse(m[0]);
    } catch {
      return null;
    }
    const verdict = obj?.verdict;
    if (verdict !== 'keep' && verdict !== 'review' && verdict !== 'drop') return null;
    let score = Number(obj?.score);
    if (!Number.isFinite(score)) score = verdict === 'keep' ? 0.8 : verdict === 'review' ? 0.55 : 0.2;
    score = Math.max(0, Math.min(1, score));
    const reasons = Array.isArray(obj?.reasons)
      ? obj.reasons.filter((r: any) => typeof r === 'string').slice(0, 5)
      : [];
    return { score, verdict, reasons };
  }
}
