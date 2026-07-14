import { DraftJudgeService } from './draft-judge.service';
import { normalizedTitleKey } from './utils/low-value.util';

function make(opts: { enabled?: boolean; providers?: number; text?: string } = {}) {
  const config = {
    get: (k: string, d?: any) =>
      k === 'KB_DRAFT_JUDGE_ENABLED' ? (opts.enabled ? 'true' : 'false') : d,
  };
  const prisma = { knowledgeBase: { findMany: jest.fn().mockResolvedValue([]) } };
  const chain = {
    providerCount: jest.fn().mockReturnValue(opts.providers ?? 1),
    completeMessages: jest.fn().mockResolvedValue({ text: opts.text ?? '', provider: 'nine' }),
  };
  const svc = new DraftJudgeService(config as any, prisma as any, chain as any);
  return { svc, chain, prisma };
}

const base = { organizationId: 'org1', question: 'Cách tạo đơn?', answer: 'Vào module đơn hàng...', system: 'STM', title: 'Cách tạo đơn?' };

describe('DraftJudgeService', () => {
  it('isEnabled reflects flag AND provider availability', () => {
    expect(make({ enabled: true, providers: 1 }).svc.isEnabled()).toBe(true);
    expect(make({ enabled: false, providers: 1 }).svc.isEnabled()).toBe(false);
    expect(make({ enabled: true, providers: 0 }).svc.isEnabled()).toBe(false);
  });

  it('duplicate of an indexed title → deterministic drop, NO LLM call', async () => {
    const { svc, chain } = make({ text: '{"score":0.9,"verdict":"keep","reasons":[]}' });
    const dupKeys = new Set([normalizedTitleKey(base.title)]);
    const r = await svc.judge(base, dupKeys);
    expect(r?.verdict).toBe('drop');
    expect(r?.model).toBe('rule');
    expect(chain.completeMessages).not.toHaveBeenCalled();
  });

  it('parses a clean JSON verdict', async () => {
    const { svc } = make({ text: '{"score":0.85,"verdict":"keep","reasons":["đủ 4 tiêu chí"]}' });
    const r = await svc.judge(base, new Set());
    expect(r).toMatchObject({ verdict: 'keep', score: 0.85, model: 'nine' });
    expect(r?.reasons[0]).toContain('tiêu chí');
  });

  it('extracts JSON embedded in prose', async () => {
    const { svc } = make({ text: 'Kết quả: {"score":0.2,"verdict":"drop","reasons":["chỉ chào hỏi"]} .' });
    const r = await svc.judge(base, new Set());
    expect(r?.verdict).toBe('drop');
    expect(r?.score).toBe(0.2);
  });

  it('clamps out-of-range score', async () => {
    const { svc } = make({ text: '{"score":1.5,"verdict":"keep"}' });
    const r = await svc.judge(base, new Set());
    expect(r?.score).toBe(1);
  });

  it('returns null on unparseable / invalid verdict (fail-safe)', async () => {
    expect(await make({ text: 'không có json ở đây' }).svc.judge(base, new Set())).toBeNull();
    expect(await make({ text: '{"verdict":"maybe"}' }).svc.judge(base, new Set())).toBeNull();
  });

  it('returns null when no LLM provider (and not a duplicate)', async () => {
    const { svc, chain } = make({ providers: 0, text: '{"score":0.9,"verdict":"keep"}' });
    const r = await svc.judge(base, new Set());
    expect(r).toBeNull();
    expect(chain.completeMessages).not.toHaveBeenCalled();
  });

  it('loadIndexedTitleKeys normalizes indexed titles', async () => {
    const { svc, prisma } = make();
    prisma.knowledgeBase.findMany.mockResolvedValueOnce([{ title: 'Cách Tạo Đơn?' }, { title: '' }]);
    const keys = await svc.loadIndexedTitleKeys('org1');
    expect(keys.has(normalizedTitleKey('Cách Tạo Đơn?'))).toBe(true);
    expect(keys.size).toBe(1); // empty title dropped
  });
});
