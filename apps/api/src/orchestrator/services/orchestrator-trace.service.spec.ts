import { OrchestratorTraceService, OrchestratorTrace } from './orchestrator-trace.service';

function makeService(opts: { createRejects?: boolean } = {}) {
  const prisma = {
    orchestratorTraceRecord: {
      create: opts.createRejects
        ? jest.fn().mockRejectedValue(new Error('db down'))
        : jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const config = { get: (k: string, d?: any) => (k === 'ORCH_TRACE_RETENTION_DAYS' ? '60' : d) };
  const service = new OrchestratorTraceService(prisma as any, config as any);
  return { service, prisma };
}

const trace = (over: Partial<OrchestratorTrace> = {}): OrchestratorTrace => ({
  id: 'aaaaaaaa-0000-0000-0000-000000000001',
  ts: 1770000000000,
  mode: 'live',
  organizationId: 'org-1',
  conversation: {
    dbId: 'conv-db',
    chatwootConversationId: 42,
    inboxId: 10,
    customerName: 'Cust',
    customerId: null,
  },
  inputMessages: [{ senderType: 'contact', content: 'hỏi' }],
  segmentation: { issueCount: 0, issues: [] },
  steps: [],
  aggregatedReply: 'trả lời',
  delivery: { action: 'escalated', autoReply: false, confidence: 0.4, reason: 'low_confidence' },
  durationMs: 1234,
  ...over,
});

describe('OrchestratorTraceService', () => {
  it('record() keeps the ring buffer AND persists the run with promoted columns', async () => {
    const { service, prisma } = makeService();
    service.record(trace());
    expect(service.list(10)).toHaveLength(1);

    await new Promise((r) => setImmediate(r)); // let the fire-and-forget settle
    expect(prisma.orchestratorTraceRecord.create).toHaveBeenCalledTimes(1);
    const data = prisma.orchestratorTraceRecord.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizationId: 'org-1',
      mode: 'live',
      inboxId: 10,
      deliveryAction: 'escalated',
      deliveryReason: 'low_confidence',
      autoReply: false,
      confidence: 0.4,
      durationMs: 1234,
    });
    expect(data.ts).toEqual(new Date(1770000000000));
  });

  it('record() survives a rejected persist (buffer still updated, nothing thrown)', async () => {
    const { service } = makeService({ createRejects: true });
    expect(() => service.record(trace())).not.toThrow();
    await new Promise((r) => setImmediate(r));
    expect(service.list(10)).toHaveLength(1);
  });

  it('truncates oversized aggregatedReply to 8k chars on persist', async () => {
    const { service, prisma } = makeService();
    service.record(trace({ aggregatedReply: 'x'.repeat(20000) }));
    await new Promise((r) => setImmediate(r));
    const data = prisma.orchestratorTraceRecord.create.mock.calls[0][0].data;
    expect(data.aggregatedReply).toHaveLength(8000);
  });

  it('listFromDb() is org-scoped, newest first, capped at 200', async () => {
    const { service, prisma } = makeService();
    await service.listFromDb('org-1', { limit: 500 });
    expect(prisma.orchestratorTraceRecord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1' },
        orderBy: { ts: 'desc' },
        take: 200,
      }),
    );
  });

  it('pruneOldTraces() deletes rows older than the retention window', async () => {
    const { service, prisma } = makeService();
    await service.pruneOldTraces();
    const where = prisma.orchestratorTraceRecord.deleteMany.mock.calls[0][0].where;
    const cutoff = where.ts.lt as Date;
    const ageDays = (Date.now() - cutoff.getTime()) / 86400000;
    expect(ageDays).toBeGreaterThan(59.9);
    expect(ageDays).toBeLessThan(60.1);
  });

  it('pruneOldTraces() never throws on DB failure', async () => {
    const { service, prisma } = makeService();
    prisma.orchestratorTraceRecord.deleteMany.mockRejectedValue(new Error('db down'));
    await expect(service.pruneOldTraces()).resolves.toBeUndefined();
  });
});
