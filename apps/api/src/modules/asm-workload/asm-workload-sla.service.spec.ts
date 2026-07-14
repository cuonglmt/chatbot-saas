import { AsmWorkloadSlaService } from './asm-workload-sla.service';

/**
 * Covers per-ASM SLA after compliance was re-sourced from slaMet (historical outcome):
 *  - compliance = met/(met+breached); null when no completed ticket (sorted to bottom)
 *  - breachedCount from slaMet=false; avgFrt from real timestamps
 *  - escalation count windowed; pending-too-long bucket
 */
function makePrisma() {
  return {
    user: { findMany: jest.fn() },
    jiraTicket: { findMany: jest.fn() },
    $queryRaw: jest.fn().mockResolvedValue([]),
  } as any;
}

const orgId = 'org-1';
const t0 = new Date('2026-07-06T00:00:00Z');

describe('AsmWorkloadSlaService.getSlaPerformance', () => {
  it('compliance = met/scored, breachedCount from slaMet=false, FRT from timestamps', async () => {
    const prisma = makePrisma();
    prisma.user.findMany.mockResolvedValue([{ id: 'u1', fullName: 'Alice', email: 'a@x' }]);
    prisma.jiraTicket.findMany.mockResolvedValue([
      { asmId: 'u1', status: 'done', slaMet: true, pendingAt: null, timeRaised: t0, timeResponse: new Date(t0.getTime() + 60000) },
      { asmId: 'u1', status: 'closed', slaMet: false, pendingAt: null, timeRaised: t0, timeResponse: new Date(t0.getTime() + 180000) },
      { asmId: 'u1', status: 'in_progress', slaMet: null, pendingAt: null, timeRaised: t0, timeResponse: null },
    ]);
    prisma.$queryRaw.mockResolvedValue([{ asm_id: 'u1', count: 2n }]);

    const svc = new AsmWorkloadSlaService(prisma);
    const r = await svc.getSlaPerformance(orgId, {} as any);

    expect(r[0].totalTickets).toBe(3);
    expect(r[0].breachedCount).toBe(1);
    expect(r[0].slaComplianceRate).toBe(50); // 1 met / 2 scored
    expect(r[0].avgFrtSeconds).toBe(120); // avg([60,180])
    expect(r[0].escalatedCount).toBe(2);
  });

  it('compliance null when no completed ticket; null sorts to the bottom', async () => {
    const prisma = makePrisma();
    prisma.user.findMany.mockResolvedValue([
      { id: 'u1', fullName: 'Alice', email: 'a@x' },
      { id: 'u2', fullName: 'Bob', email: 'b@x' },
    ]);
    prisma.jiraTicket.findMany.mockResolvedValue([
      { asmId: 'u1', status: 'in_progress', slaMet: null, pendingAt: null, timeRaised: t0, timeResponse: null },
      { asmId: 'u2', status: 'done', slaMet: true, pendingAt: null, timeRaised: t0, timeResponse: null },
    ]);

    const svc = new AsmWorkloadSlaService(prisma);
    const r = await svc.getSlaPerformance(orgId, {} as any);

    expect(r[0].asmId).toBe('u2'); // 100% first
    expect(r[0].slaComplianceRate).toBe(100);
    expect(r[1].asmId).toBe('u1'); // null last
    expect(r[1].slaComplianceRate).toBeNull();
    expect(r[1].avgFrtSeconds).toBeNull();
  });

  it('pendingTooLong = pendingAt older than 3 days AND not done/closed', async () => {
    const prisma = makePrisma();
    prisma.user.findMany.mockResolvedValue([{ id: 'u1', fullName: 'A', email: 'a@x' }]);
    prisma.jiraTicket.findMany.mockResolvedValue([
      { asmId: 'u1', status: 'in_progress', slaMet: null, pendingAt: new Date(Date.now() - 4 * 86400000), timeRaised: t0, timeResponse: null },
      { asmId: 'u1', status: 'done', slaMet: true, pendingAt: new Date(Date.now() - 4 * 86400000), timeRaised: t0, timeResponse: null },
    ]);

    const svc = new AsmWorkloadSlaService(prisma);
    const r = await svc.getSlaPerformance(orgId, {} as any);
    expect(r[0].pendingTooLong).toBe(1);
  });

  it('date filter propagates into the ticket where-clause', async () => {
    const prisma = makePrisma();
    prisma.user.findMany.mockResolvedValue([]);
    prisma.jiraTicket.findMany.mockResolvedValue([]);
    const svc = new AsmWorkloadSlaService(prisma);
    await svc.getSlaPerformance(orgId, { from: '2026-07-01', to: '2026-07-08' } as any);
    const where = prisma.jiraTicket.findMany.mock.calls[0][0].where;
    expect(where.timeRaised.gte).toBeInstanceOf(Date);
    expect(where.timeRaised.lte).toBeInstanceOf(Date);
  });
});
