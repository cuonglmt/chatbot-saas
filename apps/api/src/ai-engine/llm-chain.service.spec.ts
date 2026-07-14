import { LlmChainService, AllLlmProvidersFailedError } from './llm-chain.service';

function makeChain(cfg: Record<string, string>) {
  const config = { get: (k: string, d?: any) => cfg[k] ?? d };
  const prisma = { aiRequestLog: { create: jest.fn().mockResolvedValue({}) } };
  const svc = new LlmChainService(config as any, prisma as any);
  return { svc, prisma };
}

/** Replace a built provider's OpenAI client with a fake. */
function fakeClient(svc: LlmChainService, chainName: 'defaultChain' | 'routerChain', idx: number, create: jest.Mock) {
  (svc as any)[chainName][idx].client = { chat: { completions: { create } } };
}

const FULL_CFG = {
  LLM_PRIMARY: 'groq',
  LLM_FALLBACK: 'zai',
  LLM_GROQ_API_KEY: 'k1',
  LLM_GROQ_MODEL: 'llama',
  LLM_ZAI_API_KEY: 'k2',
  LLM_ZAI_MODEL: 'glm-4.5',
};

const ok = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

describe('LlmChainService', () => {
  it('builds the default chain from LLM_PRIMARY → LLM_FALLBACK', () => {
    const { svc } = makeChain(FULL_CFG);
    expect(svc.providerCount()).toBe(2);
    expect(svc.providerCount(true)).toBe(2); // router chain falls back to the same pair
  });

  it('skips providers with an empty API key', () => {
    const { svc } = makeChain({ ...FULL_CFG, LLM_ZAI_API_KEY: '' });
    expect(svc.providerCount()).toBe(1);
  });

  it('router chain puts LLM_ROUTER first and dedups by provider name', () => {
    const { svc } = makeChain({
      ...FULL_CFG,
      LLM_ROUTER: 'zai',
    });
    const names = (svc as any).routerChain.map((c: any) => c.name);
    expect(names).toEqual(['zai', 'groq']);
    // default chain keeps its own order
    expect((svc as any).defaultChain.map((c: any) => c.name)).toEqual(['groq', 'zai']);
  });

  it('first provider success wins and is logged', async () => {
    const { svc, prisma } = makeChain(FULL_CFG);
    fakeClient(svc, 'defaultChain', 0, jest.fn().mockResolvedValue(ok('hello')));
    const res = await svc.completeMessages([{ role: 'user', content: 'hi' }], { label: 'chat-', orgId: 'org' });
    expect(res.text).toBe('hello');
    expect(res.provider).toBe('groq');
    expect(prisma.aiRequestLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ provider: 'chat-groq', success: true }) }),
    );
  });

  it('fails over to the next provider on error and logs the failure', async () => {
    const { svc, prisma } = makeChain(FULL_CFG);
    fakeClient(svc, 'defaultChain', 0, jest.fn().mockRejectedValue(new Error('429 rate limit')));
    fakeClient(svc, 'defaultChain', 1, jest.fn().mockResolvedValue(ok('from zai')));
    const res = await svc.completeMessages([{ role: 'user', content: 'hi' }]);
    expect(res.provider).toBe('zai');
    expect(res.text).toBe('from zai');
    const rows = prisma.aiRequestLog.create.mock.calls.map((c: any) => c[0].data);
    expect(rows[0]).toMatchObject({ provider: 'groq', success: false });
    expect(rows[1]).toMatchObject({ provider: 'zai', success: true });
  });

  it('throws AllLlmProvidersFailedError with per-provider failures when the whole chain dies', async () => {
    const { svc } = makeChain(FULL_CFG);
    fakeClient(svc, 'defaultChain', 0, jest.fn().mockRejectedValue(new Error('429')));
    fakeClient(svc, 'defaultChain', 1, jest.fn().mockRejectedValue(new Error('insufficient balance')));
    await expect(svc.completeMessages([{ role: 'user', content: 'hi' }])).rejects.toThrow(
      AllLlmProvidersFailedError,
    );
    try {
      await svc.completeMessages([{ role: 'user', content: 'hi' }]);
    } catch (e: any) {
      expect(e.failures).toEqual([
        expect.objectContaining({ provider: 'groq' }),
        expect.objectContaining({ provider: 'zai' }),
      ]);
    }
  });

  it('extracts reasoning_content when content is empty (Kimi/Z.AI reasoning models)', async () => {
    const { svc } = makeChain(FULL_CFG);
    fakeClient(
      svc,
      'defaultChain',
      0,
      jest.fn().mockResolvedValue({ choices: [{ message: { role: 'assistant', reasoning_content: 'reasoned' } }] }),
    );
    const res = await svc.completeMessages([{ role: 'user', content: 'hi' }]);
    expect(res.text).toBe('reasoned');
  });

  it('passes tools/tool_choice/temperature/max_tokens through to the provider', async () => {
    const { svc } = makeChain(FULL_CFG);
    const create = jest.fn().mockResolvedValue(ok('x'));
    fakeClient(svc, 'routerChain', 0, create);
    const tools = [{ type: 'function', function: { name: 't' } }];
    await svc.completeMessages([{ role: 'user', content: 'hi' }], {
      useRouterChain: true,
      tools,
      toolChoice: 'auto',
      temperature: 0.3,
      maxTokens: 512,
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ tools, tool_choice: 'auto', temperature: 0.3, max_tokens: 512 }),
    );
  });

  it('times out a hung provider and fails over', async () => {
    const { svc } = makeChain(FULL_CFG);
    fakeClient(svc, 'defaultChain', 0, jest.fn().mockImplementation(() => new Promise(() => undefined)));
    fakeClient(svc, 'defaultChain', 1, jest.fn().mockResolvedValue(ok('rescued')));
    const res = await svc.completeMessages([{ role: 'user', content: 'hi' }], { timeoutMsOverride: 50 });
    expect(res.text).toBe('rescued');
  }, 10000);

  describe('completeText gemini leg', () => {
    it('without geminiFallback, a dead chain rethrows', async () => {
      const { svc } = makeChain(FULL_CFG);
      fakeClient(svc, 'defaultChain', 0, jest.fn().mockRejectedValue(new Error('dead')));
      fakeClient(svc, 'defaultChain', 1, jest.fn().mockRejectedValue(new Error('dead')));
      await expect(svc.completeText('p')).rejects.toThrow(AllLlmProvidersFailedError);
    });

    it('with geminiFallback, a dead chain falls through to Gemini', async () => {
      const { svc } = makeChain({ ...FULL_CFG, GEMINI_API_KEY: 'gk' });
      fakeClient(svc, 'defaultChain', 0, jest.fn().mockRejectedValue(new Error('dead')));
      fakeClient(svc, 'defaultChain', 1, jest.fn().mockRejectedValue(new Error('dead')));
      (svc as any).geminiModel = {
        generateContent: jest.fn().mockResolvedValue({ response: { text: () => 'gemini says' } }),
      };
      await expect(svc.completeText('p', { geminiFallback: true })).resolves.toBe('gemini says');
    });

    it('with geminiFallback and Gemini also dead, throws with gemini in the failure list', async () => {
      const { svc } = makeChain({ ...FULL_CFG, GEMINI_API_KEY: 'gk' });
      fakeClient(svc, 'defaultChain', 0, jest.fn().mockRejectedValue(new Error('dead')));
      fakeClient(svc, 'defaultChain', 1, jest.fn().mockRejectedValue(new Error('dead')));
      (svc as any).geminiModel = {
        generateContent: jest.fn().mockRejectedValue(new Error('quota')),
      };
      try {
        await svc.completeText('p', { geminiFallback: true });
        fail('should throw');
      } catch (e: any) {
        expect(e).toBeInstanceOf(AllLlmProvidersFailedError);
        expect(e.failures.map((f: any) => f.provider)).toEqual(['groq', 'zai', 'gemini']);
      }
    });
  });
});
