import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmChainService } from './llm-chain.service';
import { VectorSearchService } from '../modules/rag/services/vector-search.service';
import { HybridSearchService } from '../modules/rag/services/hybrid-search.service';
import { PrismaService } from '../common/services/prisma.service';
import { ChatwootInboxSystemService } from '../integrations/chatwoot/chatwoot-inbox-system.service';
import { SystemSelector } from '../common/system-codes';

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatRequest {
  message: string;
  system?: SystemSelector;
  conversationId?: string; // Chatwoot conversation DB id - auto-resolve system from inbox
  history?: ChatMessage[];
  customerName?: string;
}

export interface ChatResponse {
  reply: string;
  confidence: 'high' | 'medium' | 'low' | 'no_match';
  sources: Array<{ title: string; content: string; similarity: number }>;
  shouldCreateTicket: boolean;
  ticketReason?: string;
  performanceMs: number;
  /** True when the reply is a canned degradation (every LLM provider failed),
   *  not a real answer — an infra failure, not a knowledge gap. */
  degraded?: boolean;
  /** CRAG active + verdict 'ambiguous': the reply is a partial answer + a clarifying question.
   *  The caller should deliver it but NOT treat the issue as resolved (no ticket) nor open the
   *  ask-to-create flow — wait for the customer's clarification on the next turn. */
  awaitingClarification?: boolean;
}

/** Slim chunk shape the answer path needs, regardless of retriever (vector | hybrid). */
type AnswerChunk = { knowledgeBaseId: string | null; content: string; similarity: number };

type CragLabel = 'correct' | 'ambiguous' | 'incorrect';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  // Confidence band thresholds on top-chunk cosine similarity. Config-driven because the
  // absolute cosine distribution depends on the embedding model/config — hardcoded bands
  // (the old 0.75/0.5/0.3) silently mis-fire when that changes. Defaults calibrated to the
  // current bge-m3 distribution (relevant ≈0.55–0.68). Cosine is only a FALLBACK; the LLM
  // relevance verdict is the primary signal.
  private readonly confHigh: number;
  private readonly confMedium: number;
  private readonly confLow: number;
  // How many KB chunks to retrieve as candidates for the LLM judge. Larger = better recall
  // (the procedural answer chunk may rank below the top few keyword-adjacent ones).
  private readonly searchTopK: number;
  // Optional fixed LLM timeout for the chat path. The shared chain defaults to
  // per-provider timeouts (zai 90s, kimi 180s) — fine for the queued orchestrator,
  // but the direct HTTP /chat endpoint may want the old 30s ceiling back.
  private readonly llmTimeoutMs: number | undefined;

  // --- Core RAG Upgrade 01 / Phase A flags (all default to legacy behaviour) ---
  // Use hybrid (RRF vector+FTS) on the answer path instead of vector-only.
  private readonly hybridOnAnswer: boolean;
  // Corrective-retrieval gate: 3-label (correct/ambiguous/incorrect) instead of RELEVANCE yes/no.
  private readonly cragEnabled: boolean;
  // Shadow: compute+log the 3-label but keep legacy delivery (correct→high else no_match); no re-query.
  private readonly cragShadow: boolean;
  // Max reformulate-and-retry rounds when the gate returns "ambiguous" (active mode only).
  private readonly cragRequeryMax: number;

  constructor(
    private vectorSearch: VectorSearchService,
    private config: ConfigService,
    private prisma: PrismaService,
    private inboxSystem: ChatwootInboxSystemService,
    private chain: LlmChainService,
    private hybridSearch: HybridSearchService,
  ) {
    this.confHigh = parseFloat(this.config.get('KB_CONF_HIGH', '0.70'));
    this.confMedium = parseFloat(this.config.get('KB_CONF_MEDIUM', '0.60'));
    this.confLow = parseFloat(this.config.get('KB_CONF_LOW', '0.45'));
    // Default 5: measured that 10 gave no recall gain on the failing cases (the answer chunk
    // isn't in top-10 — it's a KB-coverage/chunking limit, not a candidate-count one) while
    // ~doubling prompt tokens and worsening the LLM rate-limit. Tunable via env if needed.
    this.searchTopK = parseInt(this.config.get('KB_SEARCH_TOPK', '5'), 10);
    const t = parseInt(this.config.get('CHAT_LLM_TIMEOUT_MS', ''), 10);
    this.llmTimeoutMs = Number.isFinite(t) && t > 0 ? t : undefined;

    this.hybridOnAnswer = this.config.get('RAG_HYBRID_ON_ANSWER', 'false') === 'true';
    this.cragEnabled = this.config.get('RAG_CRAG_GATE_ENABLED', 'false') === 'true';
    this.cragShadow = this.config.get('RAG_CRAG_SHADOW', 'true') === 'true';
    this.cragRequeryMax = Math.max(0, parseInt(this.config.get('RAG_CRAG_REQUERY_MAX', '1'), 10) || 0);
  }

  async chat(orgId: string, req: ChatRequest): Promise<ChatResponse> {
    const start = Date.now();

    // 1. Resolve system: explicit > conversation inbox > undefined (search all)
    let system = req.system !== 'default' ? req.system : undefined;
    if (!system && req.conversationId) {
      system = (await this.resolveSystemFromConversation(req.conversationId)) as any;
    }

    // 2. RAG search (initial retrieval — vector or hybrid depending on flag)
    let searchQuery = req.message;
    let topChunks = await this.retrieve(orgId, searchQuery, system);

    // Log KB query
    try {
      const ts = this.topScoreOf(topChunks);
      await this.prisma.kbQueryLog.create({
        data: {
          organizationId: orgId,
          kbId: topChunks[0]?.knowledgeBaseId ?? null,
          query: req.message.substring(0, 500),
          resultsCount: topChunks.length,
          topScore: ts > 0 ? ts : null,
        },
      });
    } catch (e) {
      // Don't let logging break chat
    }

    // Cosine band is only a FALLBACK signal: over a large corpus the top-chunk cosine has a
    // high floor even for off-topic queries and overlaps relevant — it cannot reliably gate
    // relevance on its own. The primary signal is the LLM's verdict (below).
    let topSimilarity = this.topScoreOf(topChunks);
    let confidence: ChatResponse['confidence'] = this.cosineBand(topSimilarity);

    // 3. Build context from KB chunks
    let kbContext = this.buildContext(topChunks);

    // 4. Generate LLM response with KB context
    let reply = '';
    let shouldCreateTicket = false;
    let ticketReason: string | undefined;
    let degraded = false;
    let awaitingClarification = false;

    if (this.chain.providerCount() === 0) {
      reply = 'Xin lỗi, trợ lý AI chưa được cấu hình. Vui lòng liên hệ nhân viên hỗ trợ.';
      confidence = 'no_match';
      degraded = true;
    } else {
      let body: string | null = null;
      let cragLabel: CragLabel | null = null;
      let requeries = 0;

      // Judge loop. In CRAG active mode an "ambiguous" verdict reformulates the query and
      // retries retrieval (≤ cragRequeryMax). Legacy/shadow modes run exactly once.
      for (;;) {
        const systemPrompt = this.cragEnabled
          ? this.buildCragSystemPrompt(system || req.system || 'default', kbContext)
          : this.buildSystemPrompt(system || req.system || 'default', kbContext, confidence);

        const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
          { role: 'system', content: systemPrompt },
        ];
        if (req.history) {
          for (const h of req.history.slice(-6)) {
            messages.push({ role: h.role as 'user' | 'assistant', content: h.content });
          }
        }
        messages.push({ role: 'user', content: req.message });

        // Shared chain: first success wins, 429/errors fail over to the next provider.
        try {
          const res = await this.chain.completeMessages(messages, {
            label: 'chat-',
            temperature: 0.3,
            maxTokens: 1024,
            timeoutMsOverride: this.llmTimeoutMs,
            orgId,
          });
          body = res.text;
        } catch {
          body = null;
        }
        if (body === null) break;

        if (this.cragEnabled) {
          cragLabel = this.parseCragLabel(body);
          body = this.stripLabelLine(body);
          if (
            !this.cragShadow &&
            cragLabel === 'ambiguous' &&
            requeries < this.cragRequeryMax
          ) {
            const reformed = await this.reformulateQuery(orgId, req.message);
            if (reformed && reformed.toLowerCase() !== searchQuery.toLowerCase()) {
              requeries++;
              searchQuery = reformed;
              topChunks = await this.retrieve(orgId, searchQuery, system);
              topSimilarity = this.topScoreOf(topChunks);
              // #7: keep the cosine-band fallback in sync with the re-queried retrieval — else a
              // null-label re-judge would report the stale pre-requery confidence.
              confidence = this.cosineBand(topSimilarity);
              kbContext = this.buildContext(topChunks);
              continue; // re-judge with the reformulated retrieval
            }
          }
        }
        break;
      }

      if (body === null) {
        // Every provider failed (e.g. all rate-limited). Escalate rather than passing off a
        // raw KB chunk as if it were a verified answer.
        reply =
          'Xin lỗi, hệ thống AI tạm thời quá tải. Vui lòng thử lại sau ít phút hoặc để nhân viên hỗ trợ bạn.';
        confidence = 'no_match';
        degraded = true;
      } else if (this.cragEnabled) {
        // Map the 3-label verdict to confidence. Shadow keeps legacy delivery (correct→high
        // else no_match) and only LOGS the richer label; active mode lets it drive delivery.
        if (this.cragShadow) {
          confidence = cragLabel === 'correct' ? 'high' : cragLabel ? 'no_match' : confidence;
        } else if (cragLabel === 'correct') {
          confidence = 'high';
        } else if (cragLabel === 'ambiguous') {
          confidence = 'medium';
          // The reply is a partial answer + a clarifying question. Signal the orchestrator to
          // deliver it but NOT open a ticket / ask-to-create yet (medium=0.7 would otherwise hit
          // the 0.70 resolve threshold and create a premature ticket before the customer replies).
          awaitingClarification = true;
        } else if (cragLabel === 'incorrect') {
          confidence = 'no_match';
        } // cragLabel === null → keep cosine-band fallback computed above

        this.logger.log(
          `[CRAG] label=${cragLabel ?? 'none'} shadow=${this.cragShadow} requeries=${requeries} ` +
            `retriever=${this.hybridOnAnswer ? 'hybrid' : 'vector'} conf=${confidence} topSim=${topSimilarity.toFixed(3)}`,
        );

        ({ reply, shouldCreateTicket, ticketReason } = this.parseTicket(body));
      } else {
        // LEGACY: LLM-as-judge relevance gate — first line "RELEVANCE: yes|no" overrides
        // confidence; if the tag is absent, keep the cosine-band fallback computed above.
        const relMatch = body.match(/^\s*RELEVANCE:\s*(yes|no)/i);
        if (relMatch) {
          confidence = relMatch[1].toLowerCase() === 'yes' ? 'high' : 'no_match';
          body = body.replace(/^\s*RELEVANCE:\s*(yes|no)\s*/i, '').trim();
        }
        ({ reply, shouldCreateTicket, ticketReason } = this.parseTicket(body));
      }
    }

    const sources = topChunks.slice(0, 3).map((c) => ({
      title: '', // Will be enriched by controller
      content: c.content.substring(0, 200),
      similarity: c.similarity,
    }));

    return {
      reply,
      confidence,
      sources,
      shouldCreateTicket,
      ticketReason,
      performanceMs: Date.now() - start,
      degraded,
      awaitingClarification,
    };
  }

  /** Retrieve KB candidates via hybrid (RRF vector+FTS) or vector-only, normalized to AnswerChunk. */
  private async retrieve(
    orgId: string,
    query: string,
    system: string | undefined,
  ): Promise<AnswerChunk[]> {
    if (this.hybridOnAnswer) {
      // Resilience: hybrid runs vector+FTS in parallel with no per-leg fallback, so an FTS
      // error would otherwise take down the whole answer. Degrade to vector-only on any hybrid
      // failure instead of throwing out of chat().
      try {
        const r = await this.hybridSearch.search(orgId, query, {
          system,
          topK: this.searchTopK,
          minSimilarity: 0.3,
        });
        return r.results.map((c) => ({
          knowledgeBaseId: c.knowledgeBaseId ?? null,
          content: c.content,
          similarity: c.vectorSimilarity,
        }));
      } catch (e: any) {
        this.logger.warn(`Hybrid retrieval failed, falling back to vector-only: ${e?.message}`);
        // fall through to vector search below
      }
    }
    const r = await this.vectorSearch.searchByText(orgId, query, {
      system,
      topK: this.searchTopK,
      minSimilarity: 0.3,
    });
    return r.results.map((c) => ({
      knowledgeBaseId: c.knowledgeBaseId ?? null,
      content: c.content,
      similarity: c.similarity,
    }));
  }

  /** Highest cosine similarity across chunks (robust for hybrid where the top-RRF chunk may
   *  be FTS-only with vectorSimilarity=0). For vector-only this equals results[0].similarity. */
  private topScoreOf(chunks: AnswerChunk[]): number {
    return chunks.reduce((m, c) => Math.max(m, c.similarity || 0), 0);
  }

  private cosineBand(topSimilarity: number): ChatResponse['confidence'] {
    return topSimilarity > this.confHigh
      ? 'high'
      : topSimilarity > this.confMedium
        ? 'medium'
        : topSimilarity > this.confLow
          ? 'low'
          : 'no_match';
  }

  private buildContext(chunks: AnswerChunk[]): string {
    return chunks
      // Hybrid: keep all top-K (FTS-only chunks have vectorSimilarity=0 but were fused by
      // rank, so dropping them here would throw away the keyword recall hybrid exists for).
      // Vector-only: keep the >0.4 floor as before.
      .filter((c) => this.hybridOnAnswer || c.similarity > 0.4)
      .map(
        (c, i) => `[Tài liệu ${i + 1}] (relevance: ${(c.similarity * 100).toFixed(0)}%)\n${c.content}`,
      )
      .join('\n\n');
  }

  private parseTicket(body: string): {
    reply: string;
    shouldCreateTicket: boolean;
    ticketReason?: string;
  } {
    // Match the open bracket only: the contract is "[CREATE_TICKET:lý do]".
    if (body.includes('[CREATE_TICKET')) {
      const ticketReason =
        body.match(/\[CREATE_TICKET:(.*?)\]/)?.[1] || 'AI detected issue needing support';
      return {
        reply: body.replace(/\[CREATE_TICKET[^\]]*\]/g, '').trim(),
        shouldCreateTicket: true,
        ticketReason,
      };
    }
    return { reply: body, shouldCreateTicket: false };
  }

  private parseCragLabel(body: string): CragLabel | null {
    const m = body.match(/^\s*RETRIEVAL:\s*(correct|ambiguous|incorrect)/i);
    if (m) return m[1].toLowerCase() as CragLabel;
    // Tolerate a model that falls back to the legacy tag.
    const r = body.match(/^\s*RELEVANCE:\s*(yes|no)/i);
    if (r) return r[1].toLowerCase() === 'yes' ? 'correct' : 'incorrect';
    return null;
  }

  private stripLabelLine(body: string): string {
    return body
      .replace(/^\s*RETRIEVAL:\s*(correct|ambiguous|incorrect)\s*/i, '')
      .replace(/^\s*RELEVANCE:\s*(yes|no)\s*/i, '')
      .trim();
  }

  /** One cheap LLM call to rewrite the query for a second retrieval pass (CRAG ambiguous). */
  private async reformulateQuery(orgId: string, message: string): Promise<string | null> {
    try {
      const res = await this.chain.completeMessages(
        [
          {
            role: 'system',
            content:
              'Bạn là công cụ viết lại truy vấn tìm kiếm. Viết lại câu hỏi của người dùng thành MỘT truy vấn tìm kiếm tiếng Việt ngắn gọn, rõ từ khoá, GIỮ NGUYÊN ý định. CHỈ trả về truy vấn, không giải thích, không dấu ngoặc.',
          },
          { role: 'user', content: message },
        ],
        {
          label: 'chat-requery-',
          temperature: 0.1,
          maxTokens: 80,
          timeoutMsOverride: this.llmTimeoutMs,
          orgId,
        },
      );
      const q = (res.text || '')
        .trim()
        .replace(/^["']|["']$/g, '')
        .split('\n')[0]
        .trim();
      return q.length >= 3 ? q : null;
    } catch {
      return null;
    }
  }

  private systemLabelOf(system: string): string {
    return system === 'COS'
      ? 'COS (Container Operating System)'
      : system === 'STM'
        ? 'STM (Smart Transport Management - TMS)'
        : system === 'SWM'
          ? 'SWM (Smart Warehouse Management - WMS)'
          : 'Smartlog';
  }

  private buildSystemPrompt(system: string, kbContext: string, _confidence: string): string {
    const systemLabel = this.systemLabelOf(system);

    return `Bạn là trợ lý AI hỗ trợ khách hàng của hệ thống ${systemLabel} - Smartlog.

## ĐỊNH DẠNG BẮT BUỘC (đọc kỹ trước tiên):
DÒNG ĐẦU TIÊN của câu trả lời PHẢI là đúng một trong hai: "RELEVANCE: yes" hoặc "RELEVANCE: no".
- "yes" = [TÀI LIỆU THAM KHẢO] bên dưới THỰC SỰ chứa thông tin trả lời được câu hỏi.
- "no" = tài liệu KHÔNG chứa thông tin phù hợp — kể cả khi khách chỉ chào hỏi / cảm ơn / nhắn linh tinh / hỏi ngoài phạm vi hệ thống.
Nếu "no": từ dòng tiếp theo, viết 2–3 câu tiếng Việt lịch sự GIẢI THÍCH NGẮN GỌN, bám sát câu hỏi cụ thể của khách, VÌ SAO chưa trả lời được — ví dụ: tài liệu hiện chỉ đề cập phần A mà chưa có phần B mà khách đang hỏi; hoặc câu hỏi nằm ngoài phạm vi hệ thống ${systemLabel}; hoặc cần khách nói rõ thêm điểm nào. Sau đó cho biết sẽ chuyển nhân viên hỗ trợ kiểm tra giúp. TUYỆT ĐỐI KHÔNG bịa nội dung/quy trình/bước thao tác không có trong tài liệu, và KHÔNG trả lời như thể đã tìm thấy đáp án.

## Quy tắc BẮT BUỘC:
- Trả lời bằng tiếng Việt, ngắn gọn, chính xác
- CHỈ trả lời dựa trên thông tin trong [TÀI LIỆU THAM KHẢO] bên dưới
- TUYỆT ĐỐI KHÔNG bịa đặt thông tin, quy trình, hoặc bước thao tác không có trong tài liệu
- Nếu câu hỏi mơ hồ → hỏi lại để làm rõ
- Nếu phát hiện đây là lỗi hệ thống hoặc vấn đề cần nhân viên can thiệp → thêm tag [CREATE_TICKET:lý do] vào cuối câu trả lời

## TÀI LIỆU THAM KHẢO:
${kbContext || '(Không có tài liệu phù hợp)'}`;
  }

  /** Corrective-retrieval (CRAG) 3-label prompt + Self-RAG groundedness. */
  private buildCragSystemPrompt(system: string, kbContext: string): string {
    const systemLabel = this.systemLabelOf(system);

    return `Bạn là trợ lý AI hỗ trợ khách hàng của hệ thống ${systemLabel} - Smartlog.

## ĐỊNH DẠNG BẮT BUỘC (đọc kỹ trước tiên):
DÒNG ĐẦU TIÊN PHẢI là đúng một trong ba:
"RETRIEVAL: correct" | "RETRIEVAL: ambiguous" | "RETRIEVAL: incorrect".
- "correct" = [TÀI LIỆU THAM KHẢO] chứa ĐỦ thông tin để trả lời CHÍNH XÁC câu hỏi.
- "ambiguous" = tài liệu CÓ liên quan nhưng CHƯA đủ/mơ hồ để trả lời chắc chắn.
- "incorrect" = tài liệu KHÔNG chứa thông tin phù hợp — kể cả khi khách chào hỏi / cảm ơn / nhắn linh tinh / hỏi ngoài phạm vi hệ thống.

Sau dòng nhãn:
- Nếu "correct": trả lời câu hỏi bằng tiếng Việt, ngắn gọn, chính xác, CHỈ dựa trên tài liệu.
- Nếu "ambiguous": nêu phần trả lời được từ tài liệu, RỒI hỏi lại đúng 1 câu để làm rõ thông tin còn thiếu.
- Nếu "incorrect": viết 2–3 câu tiếng Việt lịch sự GIẢI THÍCH NGẮN GỌN, bám sát câu hỏi cụ thể, VÌ SAO chưa trả lời được (tài liệu hiện chỉ có phần A mà chưa có phần B khách hỏi / câu hỏi ngoài phạm vi hệ thống ${systemLabel} / cần khách nói rõ thêm), rồi cho biết sẽ chuyển nhân viên hỗ trợ kiểm tra. TUYỆT ĐỐI KHÔNG bịa nội dung không có trong tài liệu và KHÔNG trả lời như thể đã tìm thấy đáp án.

## Quy tắc BẮT BUỘC:
- CHỈ trả lời dựa trên thông tin trong [TÀI LIỆU THAM KHẢO]; TUYỆT ĐỐI KHÔNG bịa thông tin, quy trình hay bước thao tác không có trong tài liệu.
- Nếu phát hiện lỗi hệ thống cần nhân viên can thiệp → thêm tag [CREATE_TICKET:lý do] vào cuối.

## TÀI LIỆU THAM KHẢO:
${kbContext || '(Không có tài liệu phù hợp)'}`;
  }

  private async resolveSystemFromConversation(conversationId: string): Promise<string | undefined> {
    try {
      const conv = await this.prisma.chatwootConversation.findUnique({
        where: { id: conversationId },
        select: { chatwootInboxId: true },
      });
      if (!conv) return undefined;
      return this.inboxSystem.resolve(conv.chatwootInboxId);
    } catch (e) {
      this.logger.debug(`Failed to resolve system from conversation: ${(e as Error).message}`);
      return undefined;
    }
  }
}
