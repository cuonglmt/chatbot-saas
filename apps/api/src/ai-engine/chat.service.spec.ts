import { ChatService } from './chat.service';
import { AllLlmProvidersFailedError } from './llm-chain.service';

function makeService(
  opts: {
    providers?: number;
    chainResult?: any;
    chainError?: Error;
    env?: Record<string, string>;
  } = {},
) {
  const env = opts.env ?? {};
  const config = { get: (k: string, d?: any) => env[k] ?? d };
  const vectorSearch = {
    searchByText: jest.fn().mockResolvedValue({
      results: [
        { knowledgeBaseId: 'kb1', content: 'Hướng dẫn tạo phiếu nhập kho...', similarity: 0.72 },
      ],
    }),
  };
  const hybridSearch = {
    search: jest.fn().mockResolvedValue({
      results: [
        {
          knowledgeBaseId: 'kb1',
          content: 'Hướng dẫn tạo phiếu nhập kho...',
          chunkIndex: 0,
          vectorSimilarity: 0.66,
          scores: { vector: 0.01, fullText: 0.01, hybrid: 0.02 },
        },
      ],
    }),
  };
  const prisma = {
    kbQueryLog: { create: jest.fn().mockResolvedValue({}) },
    chatwootConversation: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const inboxSystem = { resolve: jest.fn().mockReturnValue(undefined) };
  const defaultResult = {
    text: 'RELEVANCE: yes\nĐây là câu trả lời.',
    provider: 'groq',
    model: 'm',
    message: {},
  };
  const chain = {
    providerCount: jest.fn().mockReturnValue(opts.providers ?? 2),
    completeMessages: opts.chainError
      ? jest.fn().mockRejectedValue(opts.chainError)
      : jest.fn().mockImplementation((_msgs: any, o: any) => {
          // The query-reformulation call is a separate cheap LLM hop — give it its own text
          // so it never gets parsed as a verdict.
          if (o?.label === 'chat-requery-') {
            return Promise.resolve({ text: 'phiếu nhập kho cách tạo', provider: 'groq', model: 'm', message: {} });
          }
          return Promise.resolve(opts.chainResult ?? defaultResult);
        }),
  };
  const svc = new ChatService(
    vectorSearch as any,
    config as any,
    prisma as any,
    inboxSystem as any,
    chain as any,
    hybridSearch as any,
  );
  return { svc, chain, vectorSearch, hybridSearch };
}

describe('ChatService.chat (legacy RELEVANCE gate)', () => {
  it('returns the LLM reply with high confidence when RELEVANCE: yes', async () => {
    const { svc } = makeService();
    const res = await svc.chat('org', { message: 'cách tạo phiếu nhập kho?' });
    expect(res.reply).toBe('Đây là câu trả lời.');
    expect(res.confidence).toBe('high');
    expect(res.degraded).toBeFalsy();
  });

  it('overrides confidence to no_match when RELEVANCE: no', async () => {
    const { svc } = makeService({
      chainResult: { text: 'RELEVANCE: no\nTôi không tìm thấy thông tin.', provider: 'groq', model: 'm', message: {} },
    });
    const res = await svc.chat('org', { message: 'hỏi ngoài phạm vi' });
    expect(res.confidence).toBe('no_match');
    expect(res.degraded).toBeFalsy();
  });

  it('degrades gracefully with the quá-tải reply when every provider fails', async () => {
    const { svc } = makeService({
      chainError: new AllLlmProvidersFailedError([{ provider: 'groq', model: 'm', error: '429' }]),
    });
    const res = await svc.chat('org', { message: 'câu hỏi' });
    expect(res.reply).toContain('quá tải');
    expect(res.confidence).toBe('no_match');
    expect(res.degraded).toBe(true);
  });

  it('degrades when no provider is configured at all', async () => {
    const { svc } = makeService({ providers: 0 });
    const res = await svc.chat('org', { message: 'câu hỏi' });
    expect(res.reply).toContain('chưa được cấu hình');
    expect(res.degraded).toBe(true);
  });

  it('parses [CREATE_TICKET:...] tags out of the reply', async () => {
    const { svc } = makeService({
      chainResult: {
        text: 'RELEVANCE: yes\nĐã ghi nhận lỗi. [CREATE_TICKET:lỗi đồng bộ]',
        provider: 'groq',
        model: 'm',
        message: {},
      },
    });
    const res = await svc.chat('org', { message: 'hệ thống lỗi sync' });
    expect(res.shouldCreateTicket).toBe(true);
    expect(res.ticketReason).toBe('lỗi đồng bộ');
    expect(res.reply).toBe('Đã ghi nhận lỗi.');
  });

  it('uses vector search (not hybrid) by default', async () => {
    const { svc, vectorSearch, hybridSearch } = makeService();
    await svc.chat('org', { message: 'x' });
    expect(vectorSearch.searchByText).toHaveBeenCalled();
    expect(hybridSearch.search).not.toHaveBeenCalled();
  });
});

describe('ChatService.chat (Phase A: hybrid + CRAG gate)', () => {
  it('routes retrieval through hybrid when RAG_HYBRID_ON_ANSWER=true', async () => {
    const { svc, vectorSearch, hybridSearch } = makeService({ env: { RAG_HYBRID_ON_ANSWER: 'true' } });
    const res = await svc.chat('org', { message: 'cách tạo phiếu nhập kho?' });
    expect(hybridSearch.search).toHaveBeenCalled();
    expect(vectorSearch.searchByText).not.toHaveBeenCalled();
    expect(res.confidence).toBe('high'); // RELEVANCE: yes default
  });

  it('CRAG active: correct → high', async () => {
    const { svc } = makeService({
      env: { RAG_CRAG_GATE_ENABLED: 'true', RAG_CRAG_SHADOW: 'false' },
      chainResult: { text: 'RETRIEVAL: correct\nĐáp án đây.', provider: 'groq', model: 'm', message: {} },
    });
    const res = await svc.chat('org', { message: 'cách tạo phiếu?' });
    expect(res.confidence).toBe('high');
    expect(res.reply).toBe('Đáp án đây.');
  });

  it('CRAG active: incorrect → no_match', async () => {
    const { svc } = makeService({
      env: { RAG_CRAG_GATE_ENABLED: 'true', RAG_CRAG_SHADOW: 'false' },
      chainResult: {
        text: 'RETRIEVAL: incorrect\nTôi không tìm thấy thông tin chính xác trong tài liệu. Vui lòng liên hệ nhân viên hỗ trợ.',
        provider: 'groq',
        model: 'm',
        message: {},
      },
    });
    const res = await svc.chat('org', { message: 'chào shop' });
    expect(res.confidence).toBe('no_match');
  });

  it('CRAG active: ambiguous → medium, and re-queries once', async () => {
    const { svc, chain } = makeService({
      env: { RAG_CRAG_GATE_ENABLED: 'true', RAG_CRAG_SHADOW: 'false', RAG_CRAG_REQUERY_MAX: '1' },
      chainResult: { text: 'RETRIEVAL: ambiguous\nBạn cần cung cấp thêm.', provider: 'groq', model: 'm', message: {} },
    });
    const res = await svc.chat('org', { message: 'lỗi kìa' });
    expect(res.confidence).toBe('medium');
    expect(res.awaitingClarification).toBe(true); // #8: signals orchestrator not to create a ticket yet
    // 2 judge calls (initial + after re-query) + 1 reformulation call
    const requeryCalls = chain.completeMessages.mock.calls.filter((c: any[]) => c[1]?.label === 'chat-requery-');
    expect(requeryCalls.length).toBe(1);
  });

  it('CRAG shadow: ambiguous keeps legacy delivery (no_match) and does NOT re-query', async () => {
    const { svc, chain } = makeService({
      env: { RAG_CRAG_GATE_ENABLED: 'true', RAG_CRAG_SHADOW: 'true' },
      chainResult: { text: 'RETRIEVAL: ambiguous\nMột phần trả lời.', provider: 'groq', model: 'm', message: {} },
    });
    const res = await svc.chat('org', { message: 'câu mơ hồ' });
    expect(res.confidence).toBe('no_match'); // shadow: correct→high else no_match
    const requeryCalls = chain.completeMessages.mock.calls.filter((c: any[]) => c[1]?.label === 'chat-requery-');
    expect(requeryCalls.length).toBe(0);
  });

  it('CRAG shadow: correct → high', async () => {
    const { svc } = makeService({
      env: { RAG_CRAG_GATE_ENABLED: 'true', RAG_CRAG_SHADOW: 'true' },
      chainResult: { text: 'RETRIEVAL: correct\nĐáp án.', provider: 'groq', model: 'm', message: {} },
    });
    const res = await svc.chat('org', { message: 'ok' });
    expect(res.confidence).toBe('high');
    expect(res.reply).toBe('Đáp án.');
  });
});
