import { TicketConfirmationService } from './ticket-confirmation.service';

function makeChain(text?: string, opts: { providers?: number; throws?: boolean } = {}) {
  return {
    providerCount: jest.fn().mockReturnValue(opts.providers ?? 1),
    completeMessages: opts.throws
      ? jest.fn().mockRejectedValue(new Error('boom'))
      : jest.fn().mockResolvedValue({ text: text ?? 'unclear' }),
  };
}
const svcWith = (chain: any) => new TicketConfirmationService({} as any, chain as any);

describe('TicketConfirmationService.classifyReply (LLM-based)', () => {
  it('maps the LLM yes/no/unclear verdict', async () => {
    expect(await svcWith(makeChain('yes')).classifyReply('có', 'org')).toBe('yes');
    expect(await svcWith(makeChain('no')).classifyReply('thôi', 'org')).toBe('no');
    // The exact input that broke the old heuristic (logistics "kg") — verdict comes from the LLM now.
    expect(await svcWith(makeChain('unclear')).classifyReply('Đơn hàng 500 kg bị kẹt ở kho', 'org')).toBe('unclear');
  });

  it('tolerates casing / surrounding prose in the model output', async () => {
    expect(await svcWith(makeChain('YES')).classifyReply('ừ', 'org')).toBe('yes');
    expect(await svcWith(makeChain('The answer is: no.')).classifyReply('tôi có thể tự xử lý', 'org')).toBe('no');
  });

  it('empty input → unclear without calling the LLM', async () => {
    const chain = makeChain('yes');
    expect(await svcWith(chain).classifyReply('   ', 'org')).toBe('unclear');
    expect(chain.completeMessages).not.toHaveBeenCalled();
  });

  it('fail-safe: no provider → unclear (no call)', async () => {
    const chain = makeChain('yes', { providers: 0 });
    expect(await svcWith(chain).classifyReply('có', 'org')).toBe('unclear');
    expect(chain.completeMessages).not.toHaveBeenCalled();
  });

  it('fail-safe: LLM error → unclear', async () => {
    expect(await svcWith(makeChain(undefined, { throws: true })).classifyReply('có', 'org')).toBe('unclear');
  });
});

describe('TicketConfirmationService timeout candidates', () => {
  const makePrisma = () => ({
    ticketConfirmation: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn().mockResolvedValue({}) },
  });
  const svc = (prisma: any) => new TicketConfirmationService(prisma as any, makeChain() as any);

  it('findRemindCandidates filters awaiting + not-reminded + older than remindMin', async () => {
    const prisma = makePrisma();
    await svc(prisma).findRemindCandidates(30);
    const arg = prisma.ticketConfirmation.findMany.mock.calls[0][0];
    expect(arg.where.status).toBe('awaiting');
    expect(arg.where.remindedAt).toBeNull();
    expect(arg.where.askedAt.lte).toBeInstanceOf(Date);
  });

  it('findCloseCandidates filters awaiting + reminded older than closeMin', async () => {
    const prisma = makePrisma();
    await svc(prisma).findCloseCandidates(15);
    const arg = prisma.ticketConfirmation.findMany.mock.calls[0][0];
    expect(arg.where.status).toBe('awaiting');
    expect(arg.where.remindedAt.not).toBeNull();
    expect(arg.where.remindedAt.lte).toBeInstanceOf(Date);
  });

  it('markReminded stamps remindedAt', async () => {
    const prisma = makePrisma();
    await svc(prisma).markReminded('c1');
    const arg = prisma.ticketConfirmation.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: 'c1' });
    expect(arg.data.remindedAt).toBeInstanceOf(Date);
  });
});
