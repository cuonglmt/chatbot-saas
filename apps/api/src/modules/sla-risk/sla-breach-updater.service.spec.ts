import { SlaBreachUpdaterService } from './sla-breach-updater.service';
import { SlaRiskService, ResolvedSlaPolicy } from './sla-risk.service';
import { SlaState } from './alert-config.util';

/**
 * Unit tests for SlaBreachUpdaterService (the every-10-min SLA recompute cron).
 *
 * Manual mocks only (no TestingModule). We instantiate a real SlaRiskService but stub
 * its `loadPolicy` / `computeRisk` so risk states are deterministic and independent of
 * wall-clock/business-hours math — the updater's own branching is what we exercise here.
 */
describe('SlaBreachUpdaterService', () => {
  let service: SlaBreachUpdaterService;
  let prisma: any;
  let slaRisk: SlaRiskService;
  let notifications: { emitMany: jest.Mock };

  const orgId = 'org-1';

  const makePolicy = (overrides: Partial<ResolvedSlaPolicy> = {}): ResolvedSlaPolicy =>
    ({
      businessHours: null,
      rt: {} as any,
      frt: {} as any,
      thresholds: {} as any,
      alertsEnabled: true,
      notifyOn: ['at_risk', 'breached'] as SlaState[],
      channels: { inApp: true, email: false, slack: false },
      states: {} as any,
      count247: [],
      ...overrides,
    }) as ResolvedSlaPolicy;

  const makeTicket = (overrides: Record<string, any> = {}) => ({
    id: 'ticket-1',
    organizationId: orgId,
    isPaused: false,
    slaRisk: null,
    slaBreachAt: null,
    jiraIssueKey: 'K-1',
    summary: 'Something broke',
    asmId: 'asm-1',
    // FRT clock: default fixture is a live-but-quiet response clock (no milestone yet,
    // frtRisk already on_track) so the FRT branch is a no-op unless a test overrides it.
    timeResponse: null as Date | null,
    frtMet: null as boolean | null,
    frtRisk: 'on_track' as string | null,
    frtDeadline: null as Date | null,
    // test-only fields consumed by the mocked computeRisk / computeFrtRisk:
    _risk: 'on_track' as string,
    _breachAt: null as Date | null,
    _frtRisk: 'on_track' as string,
    _frtDeadline: null as Date | null,
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      jiraTicket: {
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
      },
    };

    slaRisk = new SlaRiskService(prisma);
    jest.spyOn(slaRisk, 'loadPolicy').mockResolvedValue(makePolicy());
    jest
      .spyOn(slaRisk, 'computeRisk')
      .mockImplementation((ticket: any) => ({
        risk: ticket._risk,
        minutesRemaining: 0,
        breachAt: ticket._breachAt ?? null,
      }));
    jest
      .spyOn(slaRisk, 'computeFrtRisk')
      .mockImplementation((ticket: any) => ({
        frtRisk: ticket._frtRisk ?? 'on_track',
        frtMinutesRemaining: 0,
        frtDeadline: ticket._frtDeadline ?? null,
      }));
    jest.spyOn(slaRisk, 'wasFrtMet').mockReturnValue(true);

    notifications = { emitMany: jest.fn().mockResolvedValue({ created: 0 }) };

    service = new SlaBreachUpdaterService(prisma, slaRisk, notifications as any);
  });

  it('does nothing when there are no open tickets', async () => {
    prisma.jiraTicket.findMany.mockResolvedValue([]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 0 });
    expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('queries only non-done/closed tickets', async () => {
    await service.updateTicketRisks();

    expect(prisma.jiraTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: { notIn: ['done', 'closed'] } } }),
    );
  });

  it('skips paused tickets entirely (no risk recompute, no update, no notify)', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ isPaused: true, _risk: 'breached' }),
    ]);

    const result = await service.updateTicketRisks();

    expect(slaRisk.computeRisk).not.toHaveBeenCalled();
    expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
    expect(notifications.emitMany).not.toHaveBeenCalled();
    expect(result).toEqual({ updated: 0 });
  });

  it('swallows a notification-emit failure (run still completes)', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-breach', _risk: 'breached', slaRisk: 'on_track' }),
    ]);
    notifications.emitMany.mockRejectedValue(new Error('notify down'));

    const result = await service.updateTicketRisks();
    expect(result).toEqual({ updated: 1 }); // the DB update still happened
    expect(notifications.emitMany).toHaveBeenCalled();
  });

  it('marks a breached ticket and emits a critical breached notification', async () => {
    const breachAt = new Date('2026-07-09T00:00:00Z');
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-breach', _risk: 'breached', _breachAt: breachAt, slaRisk: 'on_track' }),
    ]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 1 });
    expect(prisma.jiraTicket.update).toHaveBeenCalledWith({
      where: { id: 't-breach' },
      data: { slaRisk: 'breached', slaBreachAt: breachAt },
    });
    expect(notifications.emitMany).toHaveBeenCalledTimes(1);
    const [items] = notifications.emitMany.mock.calls[0];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      organizationId: orgId,
      userId: 'asm-1',
      type: 'sla_breached',
      severity: 'critical',
      entityType: 'ticket',
      entityId: 't-breach',
    });
  });

  it('marks an at-risk ticket and emits a warning at-risk notification', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-risk', _risk: 'at_risk', slaRisk: 'on_track' }),
    ]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 1 });
    expect(prisma.jiraTicket.update).toHaveBeenCalledWith({
      where: { id: 't-risk' },
      data: { slaRisk: 'at_risk', slaBreachAt: null },
    });
    const [items] = notifications.emitMany.mock.calls[0];
    expect(items[0]).toMatchObject({ type: 'sla_at_risk', severity: 'warning', entityId: 't-risk' });
  });

  it('updates an on_track ticket but does not notify', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-ok', _risk: 'on_track', slaRisk: 'at_risk' }),
    ]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 1 });
    expect(prisma.jiraTicket.update).toHaveBeenCalledWith({
      where: { id: 't-ok' },
      data: { slaRisk: 'on_track', slaBreachAt: null },
    });
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('skips resolved tickets (no update, no notify)', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-done', _risk: 'resolved', slaRisk: 'on_track' }),
    ]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 0 });
    expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('does not update when neither risk nor breachAt changed', async () => {
    const breachAt = new Date('2026-07-09T00:00:00Z');
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({
        id: 't-same',
        _risk: 'on_track',
        _breachAt: new Date(breachAt.getTime()),
        slaRisk: 'on_track',
        slaBreachAt: breachAt,
      }),
    ]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 0 });
    expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('updates breachAt even when the risk level is unchanged', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({
        id: 't-drift',
        _risk: 'on_track',
        _breachAt: new Date('2026-07-09T05:00:00Z'),
        slaRisk: 'on_track',
        slaBreachAt: new Date('2026-07-09T04:00:00Z'),
      }),
    ]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 1 });
    expect(prisma.jiraTicket.update).toHaveBeenCalledTimes(1);
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('does not notify when the org has alerts disabled (but still updates)', async () => {
    (slaRisk.loadPolicy as jest.Mock).mockResolvedValue(makePolicy({ alertsEnabled: false }));
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-noalert', _risk: 'breached', slaRisk: 'on_track' }),
    ]);

    const result = await service.updateTicketRisks();

    expect(result).toEqual({ updated: 1 });
    expect(prisma.jiraTicket.update).toHaveBeenCalledTimes(1);
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('does not notify when the in-app channel is off', async () => {
    (slaRisk.loadPolicy as jest.Mock).mockResolvedValue(
      makePolicy({ channels: { inApp: false, email: false, slack: false } }),
    );
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-nochan', _risk: 'at_risk', slaRisk: 'on_track' }),
    ]);

    await service.updateTicketRisks();

    expect(prisma.jiraTicket.update).toHaveBeenCalledTimes(1);
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('respects policy.notifyOn (breached excluded → update but no notify)', async () => {
    (slaRisk.loadPolicy as jest.Mock).mockResolvedValue(
      makePolicy({ notifyOn: ['at_risk'] as SlaState[] }),
    );
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 't-notify', _risk: 'breached', slaRisk: 'on_track' }),
    ]);

    await service.updateTicketRisks();

    expect(prisma.jiraTicket.update).toHaveBeenCalledTimes(1);
    expect(notifications.emitMany).not.toHaveBeenCalled();
  });

  it('resolves each org policy only once per run', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 'a', _risk: 'on_track', slaRisk: 'on_track' }),
      makeTicket({ id: 'b', organizationId: orgId, _risk: 'at_risk', slaRisk: 'on_track' }),
    ]);

    await service.updateTicketRisks();

    expect(slaRisk.loadPolicy).toHaveBeenCalledTimes(1);
    expect(slaRisk.loadPolicy).toHaveBeenCalledWith(orgId);
  });

  it('falls back to the ticket id prefix for the notification key when jiraIssueKey is null', async () => {
    prisma.jiraTicket.findMany.mockResolvedValueOnce([
      makeTicket({ id: 'abcdef1234', jiraIssueKey: null, _risk: 'breached', slaRisk: 'on_track' }),
    ]);

    await service.updateTicketRisks();

    const [items] = notifications.emitMany.mock.calls[0];
    expect(items[0].title).toContain('abcdef12'); // id.slice(0, 8)
  });

  describe('FRT (response-clock) branch', () => {
    it('marks an FRT-breached ticket and emits a critical frt_breached notification', async () => {
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ id: 't-frt', _frtRisk: 'breached' }), // RT stays on_track/unchanged
      ]);

      const result = await service.updateTicketRisks();

      expect(result).toEqual({ updated: 1 });
      expect(prisma.jiraTicket.update).toHaveBeenCalledWith({
        where: { id: 't-frt' },
        data: expect.objectContaining({ frtRisk: 'breached' }),
      });
      const [items] = notifications.emitMany.mock.calls[0];
      expect(items[0]).toMatchObject({
        type: 'frt_breached',
        severity: 'critical',
        userId: 'asm-1',
        entityId: 't-frt',
      });
      expect(items[0].title).toContain('trễ hạn phản hồi');
    });

    it('emits a warning frt_at_risk notification', async () => {
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ id: 't-frt-risk', frtRisk: 'on_track', _frtRisk: 'at_risk' }),
      ]);

      await service.updateTicketRisks();

      const [items] = notifications.emitMany.mock.calls[0];
      expect(items[0]).toMatchObject({ type: 'frt_at_risk', severity: 'warning' });
    });

    it('responded-but-unscored ticket: self-heals frtMet instead of tracking the live clock', async () => {
      // A response stamped outside the webhook (AI markAiReceived / dashboard edit) leaves
      // frtMet null — the cron scores it; no live FRT risk, no notification.
      const respondedAt = new Date('2026-07-09T08:00:00Z');
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ id: 't-heal', timeResponse: respondedAt, frtRisk: 'at_risk' }),
      ]);

      await service.updateTicketRisks();

      expect(slaRisk.computeFrtRisk).not.toHaveBeenCalled();
      expect(slaRisk.wasFrtMet).toHaveBeenCalledWith(
        expect.objectContaining({ id: 't-heal' }),
        respondedAt,
        expect.anything(),
      );
      expect(prisma.jiraTicket.update).toHaveBeenCalledWith({
        where: { id: 't-heal' },
        data: expect.objectContaining({ frtMet: true, frtRisk: 'responded' }),
      });
      expect(notifications.emitMany).not.toHaveBeenCalled();
    });

    it('responded ticket already scored: fully skipped', async () => {
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({
          timeResponse: new Date(),
          frtMet: true,
          frtRisk: 'responded',
          slaRisk: 'on_track', // RT side unchanged too — no write at all
        }),
      ]);

      await service.updateTicketRisks();

      expect(slaRisk.computeFrtRisk).not.toHaveBeenCalled();
      expect(slaRisk.wasFrtMet).not.toHaveBeenCalled();
      expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
    });

    it('skips the FRT clock once the outcome is scored (frtMet stamped)', async () => {
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ frtMet: false, _frtRisk: 'breached' }),
      ]);

      await service.updateTicketRisks();

      expect(slaRisk.computeFrtRisk).not.toHaveBeenCalled();
    });

    it('persists the computed frtDeadline once for tickets that predate creation-stamping', async () => {
      const deadline = new Date('2026-07-09T10:00:00Z');
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ id: 't-old', frtDeadline: null, _frtDeadline: deadline }),
      ]);

      await service.updateTicketRisks();

      expect(prisma.jiraTicket.update).toHaveBeenCalledWith({
        where: { id: 't-old' },
        data: expect.objectContaining({ frtDeadline: deadline }),
      });
    });

    it('respects policy.notifyOn for FRT states too', async () => {
      (slaRisk.loadPolicy as jest.Mock).mockResolvedValue(
        makePolicy({ notifyOn: ['breached'] as SlaState[] }),
      );
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ id: 't-frt-gate', _frtRisk: 'at_risk' }),
      ]);

      await service.updateTicketRisks();

      expect(prisma.jiraTicket.update).toHaveBeenCalledTimes(1); // frtRisk still persisted
      expect(notifications.emitMany).not.toHaveBeenCalled();
    });
  });

  describe('SLA quiet period (SLA_QUIET_UNTIL deploy-transition guard)', () => {
    afterEach(() => {
      delete process.env.SLA_QUIET_UNTIL;
    });

    it('suppresses notifications but still persists risk updates', async () => {
      process.env.SLA_QUIET_UNTIL = new Date(Date.now() + 3600_000).toISOString();
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ id: 't-quiet', _risk: 'breached', slaRisk: 'on_track' }),
      ]);

      const result = await service.updateTicketRisks();

      expect(result).toEqual({ updated: 1 }); // dashboards stay truthful
      expect(prisma.jiraTicket.update).toHaveBeenCalledTimes(1);
      expect(notifications.emitMany).not.toHaveBeenCalled();
    });

    it('an expired/invalid quiet period lets alerts flow again', async () => {
      process.env.SLA_QUIET_UNTIL = new Date(Date.now() - 1000).toISOString();
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({ id: 't-loud', _risk: 'breached', slaRisk: 'on_track' }),
      ]);

      await service.updateTicketRisks();

      expect(notifications.emitMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('SLA alert cutoff (SLA_ALERT_MIN_RAISED_AT — grandfather pre-migration backlog)', () => {
    afterEach(() => {
      delete process.env.SLA_ALERT_MIN_RAISED_AT;
    });

    it('persists risk but suppresses alerts for tickets raised before the cutoff', async () => {
      process.env.SLA_ALERT_MIN_RAISED_AT = '2026-07-11T10:30:00+0700';
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({
          id: 't-old',
          _risk: 'breached',
          slaRisk: 'on_track',
          timeRaised: new Date('2026-07-01T00:00:00+0700'),
        }),
      ]);

      const result = await service.updateTicketRisks();

      expect(result).toEqual({ updated: 1 }); // dashboards stay truthful
      expect(prisma.jiraTicket.update).toHaveBeenCalledTimes(1);
      expect(notifications.emitMany).not.toHaveBeenCalled(); // grandfathered
    });

    it('still alerts tickets raised at/after the cutoff', async () => {
      process.env.SLA_ALERT_MIN_RAISED_AT = '2026-07-11T10:30:00+0700';
      prisma.jiraTicket.findMany.mockResolvedValueOnce([
        makeTicket({
          id: 't-new',
          _risk: 'breached',
          slaRisk: 'on_track',
          timeRaised: new Date('2026-07-11T12:00:00+0700'),
        }),
      ]);

      await service.updateTicketRisks();

      expect(notifications.emitMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('handleCron', () => {
    it('runs the updater', async () => {
      const spy = jest.spyOn(service, 'updateTicketRisks').mockResolvedValue({ updated: 0 });

      await service.handleCron();

      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('swallows errors thrown by the updater', async () => {
      jest.spyOn(service, 'updateTicketRisks').mockRejectedValue(new Error('boom'));

      await expect(service.handleCron()).resolves.toBeUndefined();
    });

    it('is re-entrancy safe (skips while a previous run is in flight)', async () => {
      let release: () => void = () => {};
      const gate = new Promise<{ updated: number }>((resolve) => {
        release = () => resolve({ updated: 0 });
      });
      const spy = jest.spyOn(service, 'updateTicketRisks').mockReturnValue(gate as any);

      const first = service.handleCron();
      await service.handleCron(); // should early-return, not call updateTicketRisks again
      release();
      await first;

      expect(spy).toHaveBeenCalledTimes(1);
    });
  });
});
