import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/services/prisma.service';
import { LlmChainService } from '../../ai-engine/llm-chain.service';
import { DraftJudgeService, JudgeResult } from '../knowledge-base/draft-judge.service';
import { sanitizeZaloText } from './zalo-text.util';

export interface LearnedPair {
  question: string;
  answer: string;
  confidence: number;
  isGeneralizable: boolean;
  judge: JudgeResult | null; // null when the extraction gate rejected it (not judged)
  wouldCapture: boolean; // passes extraction gate AND judge verdict keep|review
}

export interface ConversationLearnResult {
  conversationId: string;
  chatwootConversationId: string;
  messageCount: number;
  pairs: LearnedPair[];
}

/**
 * Upgrade_02 relearning expansion: learn from a FULL Chatwoot conversation (customer
 * incoming + staff outgoing, one conversation_id thread) instead of a single reply.
 * PURE extract+judge — no side effects; the caller (scheduler / script) decides whether to
 * capture the `wouldCapture` pairs and mark the conversation learned.
 *
 * Selectivity ("chắt lọc") is layered: (1) the extractor LLM must mark a pair isGeneralizable
 * (reusable knowledge, not a one-off order/customer) with confidence ≥ threshold; (2) the
 * Phase-B DraftJudgeService must verdict keep|review. Anything else is skipped.
 */
@Injectable()
export class ConversationLearningService {
  private readonly logger = new Logger(ConversationLearningService.name);
  private readonly minConfidence: number;
  private readonly maxMessages: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly chain: LlmChainService,
    private readonly draftJudge: DraftJudgeService,
  ) {
    const mc = parseFloat(this.config.get('RELEARNING_CONV_MIN_CONFIDENCE', '0.6'));
    this.minConfidence = Number.isFinite(mc) ? mc : 0.6;
    this.maxMessages = parseInt(this.config.get('RELEARNING_CONV_MAX_MESSAGES', '60'), 10) || 60;
  }

  /** Extract 0..n generalizable Q/A from the full conversation and judge each. No writes. */
  async extractAndJudge(
    organizationId: string,
    conversationDbId: string,
    dupKeys?: Set<string>,
  ): Promise<ConversationLearnResult | null> {
    const conv = await this.prisma.chatwootConversation.findFirst({
      where: { id: conversationDbId, organizationId },
      select: { id: true, chatwootConversationId: true },
    });
    if (!conv) return null;

    const rows = await this.prisma.chatwootMessage.findMany({
      where: { conversationId: conversationDbId },
      orderBy: { createdAt: 'asc' },
      take: this.maxMessages,
      select: { content: true, messageType: true, senderType: true },
    });

    // Full thread: customer (incoming/contact) + staff (outgoing/user). Drop the bot's own AI
    // private-note drafts ("🤖 …") and non-text activity/template so we learn from humans only.
    const lines: string[] = [];
    for (const m of rows) {
      if (m.messageType !== 'incoming' && m.messageType !== 'outgoing') continue;
      const text = sanitizeZaloText(m.content || '');
      if (!text || text.startsWith('🤖')) continue;
      const who = m.senderType === 'contact' ? 'Khách' : 'NV';
      if (text.length > 2) lines.push(`[${who}] ${text}`);
    }
    const transcript = lines.join('\n').slice(0, 6000);
    if (lines.length < 2 || !/\[NV\]/.test(transcript)) {
      // Need at least a customer turn + a staff turn to be worth learning.
      return { conversationId: conv.id, chatwootConversationId: conv.chatwootConversationId, messageCount: rows.length, pairs: [] };
    }

    const extracted = await this.extract(organizationId, transcript);
    const pairs: LearnedPair[] = [];
    for (const p of extracted) {
      const question = (p.question || '').trim();
      const answer = (p.answer || '').trim();
      const passesGate = Boolean(
        p.isGeneralizable && (p.confidence ?? 0) >= this.minConfidence && question.length >= 5 && answer.length >= 5,
      );
      let judge: JudgeResult | null = null;
      if (passesGate) {
        judge = await this.draftJudge.judge(
          { organizationId, question, answer, system: null, title: question },
          dupKeys,
        );
      }
      pairs.push({
        question,
        answer,
        confidence: p.confidence ?? 0,
        isGeneralizable: !!p.isGeneralizable,
        judge,
        wouldCapture: passesGate && (judge?.verdict === 'keep' || judge?.verdict === 'review'),
      });
    }
    return { conversationId: conv.id, chatwootConversationId: conv.chatwootConversationId, messageCount: rows.length, pairs };
  }

  private async extract(
    organizationId: string,
    transcript: string,
  ): Promise<Array<{ question?: string; answer?: string; isGeneralizable?: boolean; confidence?: number }>> {
    if (this.chain.providerCount() === 0) return [];
    const sys =
      'Bạn là biên tập viên Cơ sở tri thức (KB) cho đội hỗ trợ hệ thống logistics Smartlog (TMS/WMS/COS). ' +
      'Đọc TOÀN BỘ hội thoại hỗ trợ giữa Khách và Nhân viên (NV) rồi trích các MỤC TRI THỨC tái dùng được. CHỈ trả JSON.';
    const user =
      `HỘI THOẠI (theo thứ tự thời gian):\n${transcript}\n\n` +
      `Nhiệm vụ: TỔNG HỢP cả luồng (vấn đề → nguyên nhân gốc → cách xử lý) rồi trích 0..n cặp Q/A tái dùng.\n` +
      `QUY TẮC:\n` +
      `- Mỗi cặp: "question" = câu hỏi/vấn đề chuẩn hoá, TỔNG QUÁT (bỏ mã đơn/booking/tên riêng cụ thể); ` +
      `"answer" = tổng hợp nguyên nhân + các bước xử lý mà NV đã hướng dẫn, gọn–rõ–đủ.\n` +
      `- "isGeneralizable"=false nếu chỉ là xử lý CÁ BIỆT một đơn/một khách (không tái dùng cho người khác).\n` +
      `- BỎ chào hỏi, cảm ơn, xác nhận, trao đổi vận hành vụn vặt, và hội thoại CHƯA ngã ngũ (chưa có giải pháp).\n` +
      `- Nếu hội thoại không có tri thức tái dùng → trả "pairs": [].\n\n` +
      `Trả về DUY NHẤT JSON:\n` +
      `{"pairs":[{"question":"...","answer":"...","isGeneralizable":true|false,"confidence":0.0-1.0}]}`;
    try {
      const res = await this.chain.completeMessages(
        [
          { role: 'system', content: sys },
          { role: 'user', content: user },
        ],
        { label: 'conv-learn-', temperature: 0.2, maxTokens: 1500, orgId: organizationId },
      );
      const m = (res?.text || '').match(/\{[\s\S]*\}/);
      if (!m) return [];
      const obj = JSON.parse(m[0]);
      return Array.isArray(obj?.pairs) ? obj.pairs : [];
    } catch (e: any) {
      this.logger.debug(`extract failed: ${e?.message}`);
      return [];
    }
  }
}
