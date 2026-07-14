import { RouterAgentService, RouterInput } from './router-agent.service';
import { AllLlmProvidersFailedError } from '@/ai-engine/llm-chain.service';

function makeRouter(enabled = true) {
  const cfg: Record<string, string> = {
    ORCHESTRATOR_MAX_ROUNDS: '3',
    LLM_ROUTER_TIMEOUT_MS: '60000',
  };
  const config = { get: (k: string, d?: any) => cfg[k] ?? d };
  const prisma = { problem: { findMany: jest.fn().mockResolvedValue([]) } };
  const chat = { chat: jest.fn().mockResolvedValue({ reply: 'KB answer', confidence: 'high' }) };
  const chain = {
    providerCount: jest.fn().mockReturnValue(enabled ? 2 : 0),
    completeMessages: jest.fn(),
  };
  const svc = new RouterAgentService(config as any, prisma as any, chat as any, chain as any);
  return { svc, prisma, chat, chain };
}

// completeMessages resolves to { message, text, provider, model }
const toolMsg = (name: string, args: any, id = 'tc1') => ({
  message: {
    role: 'assistant',
    tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  },
  text: '',
  provider: 'groq',
  model: 'test-model',
});
const contentMsg = (content: string) => ({
  message: { role: 'assistant', content },
  text: content,
  provider: 'groq',
  model: 'test-model',
});

const INPUT: RouterInput = {
  organizationId: 'org',
  conversationId: 'conv',
  customerId: 'cust',
  customerName: 'Cust',
  userMessage: 'xin chào',
  history: [],
};

describe('RouterAgentService', () => {
  it('isEnabled() is false when the router chain has no providers', () => {
    const { svc } = makeRouter(false);
    expect(svc.isEnabled()).toBe(false);
  });

  it('isEnabled() is true once the chain has a provider', () => {
    const { svc } = makeRouter(true);
    expect(svc.isEnabled()).toBe(true);
  });

  it('smalltalk tool returns its reply, not escalated', async () => {
    const { svc, chain } = makeRouter(true);
    chain.completeMessages.mockResolvedValue(toolMsg('smalltalk', { reply: 'Chào bạn!' }));
    const r = await svc.route(INPUT);
    expect(r).toEqual({ reply: 'Chào bạn!', escalated: false, usedTool: 'smalltalk' });
  });

  it('uses the router chain with tools and the router timeout', async () => {
    const { svc, chain } = makeRouter(true);
    chain.completeMessages.mockResolvedValue(contentMsg('ok'));
    await svc.route(INPUT);
    const [, opts] = chain.completeMessages.mock.calls[0];
    expect(opts.useRouterChain).toBe(true);
    expect(opts.tools?.length).toBeGreaterThan(0);
    expect(opts.toolChoice).toBe('auto');
    expect(opts.timeoutMsOverride).toBe(60000);
    expect(opts.label).toBe('router-');
  });

  it('escalateToHuman tool sets escalated WITHOUT the failed flag (deliberate escalation)', async () => {
    const { svc, chain } = makeRouter(true);
    chain.completeMessages.mockResolvedValue(toolMsg('escalateToHuman', { reason: 'phàn nàn' }));
    const r = await svc.route(INPUT);
    expect(r.escalated).toBe(true);
    expect(r.usedTool).toBe('escalateToHuman');
    expect(r.failed).toBeUndefined();
  });

  it('answerFromKb calls ChatService then composes a final reply', async () => {
    const { svc, chat, chain } = makeRouter(true);
    chain.completeMessages
      .mockResolvedValueOnce(toolMsg('answerFromKb', { query: 'cách tạo booking?' }))
      .mockResolvedValueOnce(contentMsg('Đây là hướng dẫn cuối cùng.'));
    const r = await svc.route(INPUT);
    expect(chat.chat).toHaveBeenCalledTimes(1);
    expect(r.reply).toBe('Đây là hướng dẫn cuối cùng.');
    expect(r.escalated).toBe(false);
  });

  it('replays the accumulated messages[] (assistant tool_calls + tool results) into the next round', async () => {
    const { svc, chain } = makeRouter(true);
    chain.completeMessages
      .mockResolvedValueOnce(toolMsg('answerFromKb', { query: 'q' }))
      .mockResolvedValueOnce(contentMsg('done'));
    await svc.route(INPUT);

    const round2Messages = chain.completeMessages.mock.calls[1][0];
    // system + user + assistant(tool_calls) + tool result
    expect(round2Messages).toHaveLength(4);
    expect(round2Messages[2].tool_calls?.[0].function.name).toBe('answerFromKb');
    expect(round2Messages[3].role).toBe('tool');
    expect(round2Messages[3].tool_call_id).toBe('tc1');
  });

  it('getTicketStatus queries problems by customer + reference', async () => {
    const { svc, prisma, chain } = makeRouter(true);
    prisma.problem.findMany.mockResolvedValue([
      { title: 'Lỗi sync', status: 'open', ticket: { jiraIssueKey: 'COS-1', status: 'open' } },
    ]);
    chain.completeMessages
      .mockResolvedValueOnce(toolMsg('getTicketStatus', { reference: 'do 123' }))
      .mockResolvedValueOnce(contentMsg('Yêu cầu của bạn đang xử lý.'));
    const r = await svc.route(INPUT);
    expect(prisma.problem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org',
          customerId: 'cust',
          referenceCodes: { has: 'DO123' },
        }),
      }),
    );
    expect(r.reply).toBe('Yêu cầu của bạn đang xử lý.');
  });

  it('escalates with failed=true when the round cap is reached without a terminal reply', async () => {
    const { svc, chat, chain } = makeRouter(true);
    // Always returns a tool call → never terminal.
    chain.completeMessages.mockResolvedValue(toolMsg('answerFromKb', { query: 'q' }));
    const r = await svc.route(INPUT);
    expect(chat.chat).toHaveBeenCalledTimes(3); // ORCHESTRATOR_MAX_ROUNDS
    expect(r.escalated).toBe(true);
    expect(r.failed).toBe(true);
  });

  it('escalates with failed=true (no throw) when every provider is dead', async () => {
    const { svc, chain } = makeRouter(true);
    chain.completeMessages.mockRejectedValue(
      new AllLlmProvidersFailedError([{ provider: 'groq', model: 'm', error: '429' }]),
    );
    const r = await svc.route(INPUT);
    expect(r.escalated).toBe(true);
    expect(r.failed).toBe(true);
  });

  it('returns escalated+failed when disabled (no providers)', async () => {
    const { svc } = makeRouter(false);
    const r = await svc.route(INPUT);
    expect(r.escalated).toBe(true);
    expect(r.failed).toBe(true);
  });
});
