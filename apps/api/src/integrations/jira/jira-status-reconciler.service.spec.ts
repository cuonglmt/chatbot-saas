import { JiraStatusReconcilerService } from './jira-status-reconciler.service';

function make() {
  const prisma = {
    jiraTicket: { findMany: jest.fn(), update: jest.fn().mockResolvedValue({}) },
  } as any;
  const jiraApi = { getStatusWithChangelog: jest.fn() } as any;
  const slaRisk = {
    loadPolicy: jest.fn().mockResolvedValue({}),
    wasSlaMet: jest.fn().mockReturnValue(true),
  } as any;
  const svc = new JiraStatusReconcilerService(prisma, jiraApi, slaRisk);
  return { svc, prisma, jiraApi, slaRisk };
}

const ticket = (over: any = {}) => ({
  id: 'i1',
  jiraIssueKey: 'AM-1',
  organizationId: 'org-1',
  status: 'escalated',
  priority: 'Medium',
  timeRaised: new Date('2026-07-01T00:00:00Z'),
  timeResponse: null,
  timeCompleted: null,
  slaMet: null,
  totalPausedMinutes: 0,
  ...over,
});

describe('JiraStatusReconcilerService.reconcile', () => {
  it('closes a ticket Jira has finished, backfilling milestones + slaMet from the changelog', async () => {
    const { svc, prisma, jiraApi, slaRisk } = make();
    prisma.jiraTicket.findMany.mockResolvedValue([ticket()]);
    jiraApi.getStatusWithChangelog.mockResolvedValue({
      statusName: 'Done',
      histories: [
        { created: '2026-07-01T03:00:00Z', items: [{ field: 'status', toString: 'In Progress' }] },
        { created: '2026-07-02T03:00:00Z', items: [{ field: 'status', toString: 'Done' }] },
      ],
    });

    const r = await svc.reconcile();

    expect(r).toEqual({ closed: 1, open: 0, errors: 0 });
    const data = prisma.jiraTicket.update.mock.calls[0][0].data;
    expect(data.status).toBe('done');
    expect(data.timeResponse.toISOString()).toBe(new Date('2026-07-01T03:00:00Z').toISOString());
    expect(data.timeCompleted.toISOString()).toBe(new Date('2026-07-02T03:00:00Z').toISOString());
    expect(data.slaMet).toBe(true);
    expect(slaRisk.wasSlaMet).toHaveBeenCalled();
  });

  it('leaves a still-open ticket untouched (preserves escalated overlay)', async () => {
    const { svc, prisma, jiraApi } = make();
    prisma.jiraTicket.findMany.mockResolvedValue([ticket()]);
    jiraApi.getStatusWithChangelog.mockResolvedValue({ statusName: 'In Progress', histories: [] });

    const r = await svc.reconcile();

    expect(r).toEqual({ closed: 0, open: 1, errors: 0 });
    expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
  });

  it('never overwrites an existing timeCompleted / slaMet', async () => {
    const { svc, prisma, jiraApi, slaRisk } = make();
    const done = new Date('2026-07-02T00:00:00Z');
    prisma.jiraTicket.findMany.mockResolvedValue([ticket({ timeCompleted: done, timeResponse: done, slaMet: false })]);
    jiraApi.getStatusWithChangelog.mockResolvedValue({ statusName: 'Close', histories: [] });

    await svc.reconcile();

    const data = prisma.jiraTicket.update.mock.calls[0][0].data;
    expect(data.status).toBe('closed');
    expect(data.timeCompleted).toBeUndefined();
    expect(data.slaMet).toBeUndefined();
    expect(slaRisk.wasSlaMet).not.toHaveBeenCalled();
  });

  it('counts a Jira fetch failure and keeps going', async () => {
    const { svc, prisma, jiraApi } = make();
    prisma.jiraTicket.findMany.mockResolvedValue([ticket(), ticket({ id: 'i2', jiraIssueKey: 'AM-2' })]);
    jiraApi.getStatusWithChangelog
      .mockRejectedValueOnce(new Error('502'))
      .mockResolvedValueOnce({ statusName: 'In Progress', histories: [] });

    const r = await svc.reconcile();

    expect(r.errors).toBe(1);
    expect(r.open).toBe(1);
  });
});

describe('JiraStatusReconcilerService.handleCron gating', () => {
  const prev = process.env.SLA_RECONCILE_ENABLED;
  afterEach(() => {
    process.env.SLA_RECONCILE_ENABLED = prev;
  });

  it('is a no-op when SLA_RECONCILE_ENABLED is not "true"', async () => {
    process.env.SLA_RECONCILE_ENABLED = 'false';
    const { svc, prisma } = make();
    await svc.handleCron();
    expect(prisma.jiraTicket.findMany).not.toHaveBeenCalled();
  });

  it('runs the reconcile when enabled', async () => {
    process.env.SLA_RECONCILE_ENABLED = 'true';
    const { svc, prisma } = make();
    prisma.jiraTicket.findMany.mockResolvedValue([]);
    await svc.handleCron();
    expect(prisma.jiraTicket.findMany).toHaveBeenCalled();
  });
});
