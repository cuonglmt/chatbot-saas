import { AnalyticsSlaService } from './analytics-sla.service';

/**
 * Covers the SLA compliance math after it was re-sourced from JiraTicket.slaMet:
 *  - compliance = met / (met + breached) over COMPLETED tickets; null when nothing scored
 *  - FRT / RT medians from the real milestone timestamps
 *  - trend + heatmap read jira_tickets (sla_met), null on empty days/buckets
 *  - changePct tolerates null ("no data")
 */
function makePrisma(over: any = {}) {
  return {
    jiraTicket: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
    chatwootConversation: { count: jest.fn().mockResolvedValue(0) },
    escalation: { count: jest.fn().mockResolvedValue(0) },
    user: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
    ...over,
  } as any;
}

const orgId = 'org-1';
const t0 = new Date('2026-07-06T00:00:00Z');

describe('AnalyticsSlaService — getSlaKpi / getSlaMetrics', () => {
  it('compliance = met/(met+breached); FRT/RT medians from timestamps', async () => {
    const prisma = makePrisma();
    const tickets = [
      { slaMet: true, conversationId: 'a', timeRaised: t0, timeResponse: new Date(t0.getTime() + 60000), timeCompleted: new Date(t0.getTime() + 120000) },
      { slaMet: false, conversationId: 'b', timeRaised: t0, timeResponse: new Date(t0.getTime() + 180000), timeCompleted: new Date(t0.getTime() + 300000) },
      { slaMet: null, conversationId: null, timeRaised: t0, timeResponse: null, timeCompleted: null },
    ];
    prisma.jiraTicket.findMany.mockResolvedValue(tickets);
    prisma.chatwootConversation.count.mockResolvedValue(10);
    prisma.escalation.count.mockResolvedValue(2);

    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getSlaKpi(orgId, { days: 7 });

    expect(r.slaComplianceRate.pct).toBe(50); // 1 met / 2 scored
    expect(r.slaBreached.count).toBe(1);
    expect(r.escalated.count).toBe(2);
    expect(r.totalConversations.count).toBe(10);
    expect(r.avgFrt.seconds).toBe(120); // median([60,180])
    expect(r.avgRt.seconds).toBe(210); // median([120,300])
    // current == previous window -> no change
    expect(r.slaComplianceRate.changePct).toBe(0);
  });

  it('compliance is null (not 0) when no ticket has completed in-window', async () => {
    const prisma = makePrisma();
    prisma.jiraTicket.findMany.mockResolvedValue([
      { slaMet: null, conversationId: 'a', timeRaised: t0, timeResponse: null, timeCompleted: null },
    ]);
    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getSlaKpi(orgId, { days: 7 });
    expect(r.slaComplianceRate.pct).toBeNull();
    expect(r.avgFrt.seconds).toBe(0); // median([]) = 0
  });

  it('scopes conversations to in-scope tickets when asmId/tier given', async () => {
    const prisma = makePrisma();
    prisma.jiraTicket.findMany.mockResolvedValue([
      { slaMet: true, conversationId: 'conv-1', timeRaised: t0, timeResponse: null, timeCompleted: new Date() },
    ]);
    const svc = new AnalyticsSlaService(prisma);
    await svc.getSlaKpi(orgId, { days: 7, asmId: 'u1' });
    // the ticket where-clause carried the asm filter
    const call = prisma.jiraTicket.findMany.mock.calls[0][0];
    expect(call.where.asmId).toBe('u1');
    // conversation count constrained to id in [conv-1]
    const convCall = prisma.chatwootConversation.count.mock.calls[0][0];
    expect(convCall.where.id).toEqual({ in: ['conv-1'] });
  });
});

describe('AnalyticsSlaService — getByCustomerGroup', () => {
  const countBySlaMet = ({ where }: any) =>
    Promise.resolve(where.slaMet === true ? 3 : where.slaMet === false ? 1 : 5);

  it('compliance = met/scored per tier over 4 tiers', async () => {
    const prisma = makePrisma();
    prisma.jiraTicket.count.mockImplementation(countBySlaMet);
    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getByCustomerGroup(orgId, { days: 7 });
    expect(r).toHaveLength(4);
    expect(r[0].total).toBe(5);
    expect(r[0].breached).toBe(1);
    expect(r[0].compliancePct).toBe(75); // 3/(3+1)
  });

  it('compliance null when no completed ticket in a tier', async () => {
    const prisma = makePrisma();
    prisma.jiraTicket.count.mockImplementation(({ where }: any) =>
      Promise.resolve(where.slaMet === undefined ? 5 : 0),
    );
    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getByCustomerGroup(orgId, { days: 7 });
    expect(r[0].compliancePct).toBeNull();
    expect(r[0].total).toBe(5);
  });
});

describe('AnalyticsSlaService — getByAsm', () => {
  it('resolves name + compliance from met/scored', async () => {
    const prisma = makePrisma();
    prisma.jiraTicket.groupBy.mockResolvedValue([{ asmId: 'u1', _count: { id: 5 } }]);
    prisma.user.findUnique.mockResolvedValue({ fullName: 'Alice' });
    prisma.jiraTicket.count.mockImplementation(({ where }: any) =>
      Promise.resolve(where.slaMet === true ? 4 : 1),
    );
    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getByAsm(orgId, { days: 7 });
    expect(r[0]!.asmName).toBe('Alice');
    expect(r[0]!.total).toBe(5);
    expect(r[0]!.compliancePct).toBe(80); // 4/(4+1)
  });

  it('drops groups with null asmId', async () => {
    const prisma = makePrisma();
    prisma.jiraTicket.groupBy.mockResolvedValue([{ asmId: null, _count: { id: 3 } }]);
    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getByAsm(orgId, { days: 7 });
    expect(r).toHaveLength(0);
  });
});

describe('AnalyticsSlaService — trend + heatmap (jira_tickets/sla_met)', () => {
  it('compliance trend: pct from met/total, null on empty days', async () => {
    const prisma = makePrisma();
    prisma.$queryRaw.mockResolvedValue([
      { day: '2026-07-06', total: 4n, met: 3n, breached: 1n },
      { day: '2026-07-07', total: 0n, met: 0n, breached: 0n },
    ]);
    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getComplianceTrend(orgId, { days: 7 });
    expect(r[0].compliancePct).toBe(75);
    expect(r[0].breachedCount).toBe(1);
    expect(r[1].compliancePct).toBeNull();
  });

  it('heatmap: grid[dow][hour] = met/total %, Sunday-first days', async () => {
    const prisma = makePrisma();
    prisma.$queryRaw.mockResolvedValue([{ hour: 9, dow: 1, total: 2n, met: 1n }]);
    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getSlaHeatmap(orgId);
    expect(r.grid[1][9]).toBe(50);
    expect(r.days[0]).toBe('Sun');
    expect(r.grid[0][0]).toBeNull(); // untouched cell
  });
});

describe('AnalyticsSlaService — getTopWorstCustomers', () => {
  it('maps rows and coerces bigints; null compliance passes through', async () => {
    const prisma = makePrisma();
    prisma.$queryRaw
      .mockResolvedValueOnce([
        { customer_id: 'c1', customer_name: 'X', tier: 'key', total: 5n, breached: 2n, compliance_pct: 60 },
      ])
      .mockResolvedValueOnce([
        { customer_id: 'c2', customer_name: 'Y', tier: 'small', total: 0n, breached: 0n, compliance_pct: null },
      ]);
    const svc = new AnalyticsSlaService(prisma);
    const r1 = await svc.getTopWorstCustomers(orgId, { days: 30 });
    expect(r1[0]).toMatchObject({ customerId: 'c1', total: 5, breached: 2, compliancePct: 60 });
    const r2 = await svc.getTopWorstCustomers(orgId, { days: 30 });
    expect(r2[0].compliancePct).toBeNull();
  });
});

describe('AnalyticsSlaService — changePct + asm/tier scoping branches', () => {
  it('changePct = +100 when the previous window is empty and current is positive; honours asm+tier filters', async () => {
    const prisma = makePrisma();
    prisma.jiraTicket.findMany
      .mockResolvedValueOnce([
        { slaMet: false, conversationId: 'a', timeRaised: t0, timeResponse: null, timeCompleted: new Date() },
      ]) // current window
      .mockResolvedValueOnce([]); // previous window
    prisma.chatwootConversation.count.mockResolvedValue(1);
    prisma.escalation.count.mockResolvedValue(0);

    const svc = new AnalyticsSlaService(prisma);
    const r = await svc.getSlaKpi(orgId, { days: 7, asmId: 'u1', tier: 'key' });

    expect(r.slaBreached.count).toBe(1);
    expect(r.slaBreached.changePct).toBe(100); // previous 0 -> +100
    // escalation query carried the asm + tier ticket filters
    const escWhere = prisma.escalation.count.mock.calls[0][0].where;
    expect(escWhere.ticket).toBeDefined();
  });
});
