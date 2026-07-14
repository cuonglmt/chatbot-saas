import { AutoEscalationService } from './auto-escalation.service';
import { EscalationReason } from './escalation-reason.enum';

describe('AutoEscalationService', () => {
  let service: AutoEscalationService;
  let prisma: { jiraTicket: { findMany: jest.Mock } };
  let escalationsService: { autoEscalate: jest.Mock };

  beforeEach(() => {
    prisma = { jiraTicket: { findMany: jest.fn() } };
    escalationsService = { autoEscalate: jest.fn().mockResolvedValue(undefined) };

    service = new AutoEscalationService(prisma as any, escalationsService as any);

    // Silence logger noise during tests.
    jest.spyOn((service as any).logger, 'log').mockImplementation(() => undefined);
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('escalateBreachedTickets (via runAutoEscalation)', () => {
    it('escalates every breached ticket with reason SLA_BREACH', async () => {
      const breached = [
        { id: 't1', organizationId: 'org1' },
        { id: 't2', organizationId: 'org2' },
      ];
      // First findMany call is for breached, second is for pending-too-long.
      prisma.jiraTicket.findMany
        .mockResolvedValueOnce(breached)
        .mockResolvedValueOnce([]);

      await (service as any).escalateBreachedTickets();

      // Verify the where clause used the correct filters.
      const whereArg = prisma.jiraTicket.findMany.mock.calls[0][0];
      expect(whereArg).toEqual({
        where: {
          slaRisk: 'breached',
          status: { notIn: ['done', 'closed', 'escalated'] },
          escalations: { none: { reason: EscalationReason.SLA_BREACH, resolvedAt: null } },
        },
        select: { id: true, organizationId: true },
      });

      expect(escalationsService.autoEscalate).toHaveBeenCalledTimes(2);
      expect(escalationsService.autoEscalate).toHaveBeenNthCalledWith(
        1,
        't1',
        'org1',
        EscalationReason.SLA_BREACH,
        'Auto-escalated: SLA breached',
      );
      expect(escalationsService.autoEscalate).toHaveBeenNthCalledWith(
        2,
        't2',
        'org2',
        EscalationReason.SLA_BREACH,
        'Auto-escalated: SLA breached',
      );
    });

    it('does not call autoEscalate when no breached tickets found', async () => {
      prisma.jiraTicket.findMany.mockResolvedValueOnce([]);

      await (service as any).escalateBreachedTickets();

      expect(escalationsService.autoEscalate).not.toHaveBeenCalled();
    });

    it('continues the loop when autoEscalate throws for one ticket', async () => {
      const breached = [
        { id: 't1', organizationId: 'org1' },
        { id: 't2', organizationId: 'org2' },
      ];
      prisma.jiraTicket.findMany.mockResolvedValueOnce(breached);
      escalationsService.autoEscalate
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce(undefined);

      await expect((service as any).escalateBreachedTickets()).resolves.toBeUndefined();

      // Both tickets attempted despite the first throwing.
      expect(escalationsService.autoEscalate).toHaveBeenCalledTimes(2);
      expect((service as any).logger.error).toHaveBeenCalled();
    });
  });

  describe('escalatePendingTooLong', () => {
    it('escalates pending tickets with canonical status vocab and 72h cutoff', async () => {
      const before = Date.now();
      const pending = [{ id: 'p1', organizationId: 'orgP' }];
      prisma.jiraTicket.findMany.mockResolvedValueOnce(pending);

      await (service as any).escalatePendingTooLong();
      const after = Date.now();

      const arg = prisma.jiraTicket.findMany.mock.calls[0][0];
      expect(arg.select).toEqual({ id: true, organizationId: true });
      expect(arg.where.status).toEqual({ notIn: ['done', 'closed', 'escalated'] });
      expect(arg.where.escalations).toEqual({
        none: { reason: EscalationReason.PENDING_TOO_LONG, resolvedAt: null },
      });

      // pendingAt must be an lte cutoff ~72h in the past.
      const cutoff: Date = arg.where.pendingAt.lte;
      expect(cutoff).toBeInstanceOf(Date);
      const expectedMin = before - 72 * 3600000;
      const expectedMax = after - 72 * 3600000;
      expect(cutoff.getTime()).toBeGreaterThanOrEqual(expectedMin);
      expect(cutoff.getTime()).toBeLessThanOrEqual(expectedMax);

      expect(escalationsService.autoEscalate).toHaveBeenCalledTimes(1);
      expect(escalationsService.autoEscalate).toHaveBeenCalledWith(
        'p1',
        'orgP',
        EscalationReason.PENDING_TOO_LONG,
        'Auto-escalated: pending >72h',
      );
    });

    it('does not call autoEscalate when no pending tickets found', async () => {
      prisma.jiraTicket.findMany.mockResolvedValueOnce([]);

      await (service as any).escalatePendingTooLong();

      expect(escalationsService.autoEscalate).not.toHaveBeenCalled();
    });

    it('continues the loop when autoEscalate throws', async () => {
      const pending = [
        { id: 'p1', organizationId: 'orgP' },
        { id: 'p2', organizationId: 'orgP' },
      ];
      prisma.jiraTicket.findMany.mockResolvedValueOnce(pending);
      escalationsService.autoEscalate
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce(undefined);

      await expect((service as any).escalatePendingTooLong()).resolves.toBeUndefined();

      expect(escalationsService.autoEscalate).toHaveBeenCalledTimes(2);
      expect((service as any).logger.error).toHaveBeenCalled();
    });
  });

  describe('SLA alert cutoff (SLA_ALERT_MIN_RAISED_AT — grandfather pre-migration backlog)', () => {
    afterEach(() => {
      delete process.env.SLA_ALERT_MIN_RAISED_AT;
    });

    it('adds timeRaised>=cutoff to the breached query when set', async () => {
      process.env.SLA_ALERT_MIN_RAISED_AT = '2026-07-11T10:30:00+0700';
      prisma.jiraTicket.findMany.mockResolvedValueOnce([]);
      await (service as any).escalateBreachedTickets();
      const where = prisma.jiraTicket.findMany.mock.calls[0][0].where;
      expect(where.timeRaised).toEqual({ gte: new Date('2026-07-11T10:30:00+0700') });
    });

    it('adds timeRaised>=cutoff to the pending-too-long query when set', async () => {
      process.env.SLA_ALERT_MIN_RAISED_AT = '2026-07-11T10:30:00+0700';
      prisma.jiraTicket.findMany.mockResolvedValueOnce([]);
      await (service as any).escalatePendingTooLong();
      const where = prisma.jiraTicket.findMany.mock.calls[0][0].where;
      expect(where.timeRaised).toEqual({ gte: new Date('2026-07-11T10:30:00+0700') });
    });

    it('omits timeRaised when unset (legacy behaviour)', async () => {
      prisma.jiraTicket.findMany.mockResolvedValueOnce([]);
      await (service as any).escalateBreachedTickets();
      const where = prisma.jiraTicket.findMany.mock.calls[0][0].where;
      expect('timeRaised' in where).toBe(false);
    });
  });

  describe('runAutoEscalation', () => {
    it('invokes both breached and pending-too-long queries', async () => {
      prisma.jiraTicket.findMany.mockResolvedValue([]);

      await service.runAutoEscalation();

      expect(prisma.jiraTicket.findMany).toHaveBeenCalledTimes(2);

      const calls = prisma.jiraTicket.findMany.mock.calls.map((c) => c[0].where);
      // One call filters on slaRisk='breached'; the other on pendingAt lte.
      expect(calls.some((w) => w.slaRisk === 'breached')).toBe(true);
      expect(calls.some((w) => w.pendingAt && w.pendingAt.lte instanceof Date)).toBe(true);
    });

    it('completes even when one branch rejects (Promise.allSettled)', async () => {
      prisma.jiraTicket.findMany
        .mockRejectedValueOnce(new Error('breached query failed'))
        .mockResolvedValueOnce([]);

      await expect(service.runAutoEscalation()).resolves.toBeUndefined();

      expect(prisma.jiraTicket.findMany).toHaveBeenCalledTimes(2);
    });

    it('skips the entire run during the SLA quiet period (deploy transition)', async () => {
      process.env.SLA_QUIET_UNTIL = new Date(Date.now() + 3600_000).toISOString();
      try {
        await service.runAutoEscalation();
        expect(prisma.jiraTicket.findMany).not.toHaveBeenCalled();
        expect(escalationsService.autoEscalate).not.toHaveBeenCalled();
      } finally {
        delete process.env.SLA_QUIET_UNTIL;
      }
    });
  });
});
