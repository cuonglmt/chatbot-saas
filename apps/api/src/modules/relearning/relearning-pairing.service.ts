import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/services/prisma.service';
import { ConversationAnalyzerService } from '../../ai-engine/conversation-analyzer.service';
import { KnowledgeLearningService } from '../knowledge-base/knowledge-learning.service';
import { sanitizeZaloText } from './zalo-text.util';

/**
 * For one RAG-miss (knowledge_gaps row), pull the ASM's answer from the durably
 * persisted Zalo group thread (zalo_group_messages after the miss), have an LLM
 * extract a clean (question, answer) pair — ignoring chatter/acks — and turn it
 * into a KB draft via the existing capture() flow (small-talk filter + dedup +
 * /knowledge-learning review → approve → embed). No cosine, no new LLM client.
 */
@Injectable()
export class RelearningPairingService {
  private readonly logger = new Logger(RelearningPairingService.name);
  private readonly minConfidence: number;
  private readonly maxAgeMin: number;
  private readonly maxMessages: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly analyzer: ConversationAnalyzerService,
    private readonly learning: KnowledgeLearningService,
  ) {
    const mc = parseFloat(this.config.get('RELEARNING_MIN_CONFIDENCE', '0.6'));
    // Guard against a non-numeric env value: NaN would make every `confidence < NaN`
    // comparison false, silently disabling the confidence gate.
    this.minConfidence = Number.isFinite(mc) ? mc : 0.6;
    this.maxAgeMin = parseInt(this.config.get('RELEARNING_MAX_AGE_MIN', '1440'), 10);
    this.maxMessages = parseInt(this.config.get('RELEARNING_MAX_MESSAGES', '40'), 10);
  }

  async pairGap(organizationId: string, gapId: string): Promise<{ status: string }> {
    const gap = await this.prisma.knowledgeGap.findFirst({
      where: { id: gapId, organizationId },
    });
    if (!gap || gap.status !== 'open') return { status: 'skipped' };

    const ageMin = (Date.now() - gap.detectedAt.getTime()) / 60000;
    const tooOld = ageMin > this.maxAgeMin;

    if (!gap.zaloGroupId) {
      if (tooOld) await this.mark(gap.id, 'no_answer');
      return { status: 'no_group' };
    }

    // ASM answers + reporter messages in the group AFTER the miss. Filter to OA + the
    // reporter AT THE DB LEVEL so the maxMessages cap counts relevant messages — otherwise
    // in a busy group the cap fills with other members' chatter and the ASM answer (arriving
    // after 40 chatter messages) is excluded, leaving the gap stuck at 'awaiting_answer'.
    const messages = await this.prisma.zaloGroupMessage.findMany({
      where: {
        organizationId,
        zaloGroupId: gap.zaloGroupId,
        eventTs: { gt: gap.detectedAt },
        ...(gap.reporterZaloId
          ? { OR: [{ isOa: true }, { senderZaloId: gap.reporterZaloId }] }
          : {}),
      },
      orderBy: { eventTs: 'asc' },
      take: this.maxMessages,
    });

    const hasAsmAnswer = messages.some((m) => m.isOa);
    if (!hasAsmAnswer) {
      if (tooOld) await this.mark(gap.id, 'no_answer');
      return { status: 'awaiting_answer' };
    }

    // Only the reporter's own messages + ASM replies (skip other members' chatter).
    const relevant = messages.filter(
      (m) => m.isOa || !gap.reporterZaloId || m.senderZaloId === gap.reporterZaloId,
    );
    // Cap the transcript: the LLM only needs enough thread to extract one Q/A pair,
    // and oversized prompts burn the (TPD-limited) provider quota.
    const transcript = relevant
      .map((m) => ({ role: m.isOa ? 'ASM' : 'Khách', text: sanitizeZaloText(m.text) }))
      .filter((m) => m.text.length > 0)
      .map((m) => `[${m.role}] ${m.text}`)
      .filter((l) => l.length > 6)
      .join('\n')
      .slice(0, 4000);

    const prompt = this.buildPrompt(gap.question, transcript);
    let raw: string;
    try {
      // Output is one small JSON object — don't reserve the analyzer's default budget.
      raw = await this.analyzer.complete(prompt, organizationId, { maxTokens: 1024 });
    } catch (e: any) {
      this.logger.warn(`LLM pairing failed for gap ${gap.id}: ${e?.message}`);
      throw e; // let Bull retry
    }

    const parsed = this.parseJson(raw);
    if (!parsed || !parsed.isResolved || (parsed.confidence ?? 0) < this.minConfidence) {
      // Not a confident resolution yet — retry on a later cycle, or give up if too old.
      if (tooOld) await this.mark(gap.id, 'no_answer');
      return { status: 'not_resolved' };
    }

    const question = String(parsed.question || gap.question || '').trim();
    const answer = String(parsed.answer || '').trim();
    if (question.length < 5 || answer.length < 5) {
      if (tooOld) await this.mark(gap.id, 'no_answer');
      return { status: 'empty_pair' };
    }

    const res = await this.learning.capture({
      organizationId,
      system: gap.system,
      question,
      answer,
      chatwootConversationId: gap.chatwootConversationId ?? null,
      agentName: 'zalo-asm',
      trusted: true, // LLM already extracted+vetted the pair; skip the raw small-talk filter
    });

    // Only close the gap as 'resolved' when a draft actually exists (created new OR deduped
    // to an existing one). If capture rejected the pair, do NOT mark 'resolved' with a null
    // kb id (that both lies in the ledger and, since the scheduler only re-runs 'open' gaps,
    // loses the answer forever) — mark it 'no_answer' so it stops retrying but is auditable.
    if (res.created || res.id) {
      await this.prisma.knowledgeGap.update({
        where: { id: gap.id },
        data: { status: 'resolved', resolvedKbId: res.id ?? null },
      });
      this.logger.log(`Paired gap ${gap.id} → draft ${res.id} (created=${res.created})`);
      return { status: 'resolved' };
    }
    await this.mark(gap.id, 'no_answer');
    this.logger.warn(`Gap ${gap.id}: capture rejected the extracted pair; marked no_answer`);
    return { status: 'rejected' };
  }

  private async mark(id: string, status: string) {
    await this.prisma.knowledgeGap.update({ where: { id }, data: { status } });
  }

  private buildPrompt(question: string, transcript: string): string {
    return [
      'Bạn là trợ lý xây dựng tri thức hỗ trợ khách hàng (tiếng Việt).',
      'Dưới đây là câu hỏi khách hàng mà bot KHÔNG trả lời được, và đoạn hội thoại nhóm sau đó',
      'nơi nhân viên (ASM) đã xử lý. Hãy trích ra MỘT cặp câu hỏi–câu trả lời có thể tái dùng làm',
      'tài liệu KB.',
      '',
      'QUY TẮC:',
      '- Chỉ lấy khi ASM thực sự giải quyết vấn đề bằng thông tin/hướng dẫn cụ thể.',
      '- BỎ QUA lời chào, cảm ơn, xác nhận ("ok", "đã nhận", "cảm ơn"), và trao đổi vận hành vụn vặt.',
      '- Chuẩn hoá câu hỏi thành dạng tổng quát, sạch (bỏ @mention, tên riêng nếu không cần).',
      '- Câu trả lời viết gọn, rõ, đúng nội dung ASM đã hướng dẫn.',
      '- Nếu KHÔNG có giải pháp thực sự, đặt isResolved=false.',
      '',
      `CÂU HỎI KHÁCH (bot bí): ${question || '(không rõ)'}`,
      '',
      'HỘI THOẠI NHÓM SAU ĐÓ:',
      transcript || '(trống)',
      '',
      'Trả về DUY NHẤT một JSON (không giải thích thêm):',
      '{"isResolved": true|false, "question": "...", "answer": "...", "confidence": 0.0-1.0}',
    ].join('\n');
  }

  /** Parse the model's JSON, tolerating ```json fences and surrounding prose. */
  private parseJson(
    raw: string,
  ): { isResolved?: boolean; question?: string; answer?: string; confidence?: number } | null {
    if (!raw) return null;
    let s = raw.trim();
    s = s.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}
