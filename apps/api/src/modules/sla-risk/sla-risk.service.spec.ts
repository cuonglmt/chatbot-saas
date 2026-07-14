import { Test, TestingModule } from '@nestjs/testing';
import { SlaRiskService } from './sla-risk.service';
import { PrismaService } from '../../common/services/prisma.service';

/**
 * Tests for the SLA risk engine after the P6-05/P6-03 fixes:
 *  - risk is computed from the org's SlaPolicy (FRT/RT per priority, minutes),
 *  - the resolved policy is cached per-org with a TTL and explicit invalidation.
 */
describe('SlaRiskService', () => {
  let service: SlaRiskService;
  let prisma: any;

  const orgId = 'org-1';

  // A default policy with distinct RT per priority so routing is observable.
  const policyRow = {
    id: 'pol-1',
    organizationId: orgId,
    isDefault: true,
    frtCritical: 5,
    frtHigh: 15,
    frtMedium: 60,
    frtLow: 240,
    rtCritical: 100,
    rtHigh: 200,
    rtMedium: 300,
    rtLow: 400,
    businessHours: {}, // empty -> defaults to the VN business-hours config (08:30-18:00 Mon-Sat)
    // Flag every priority count247 so computeRisk measures wall-clock 24/7 here — the RT-routing
    // and threshold specs below assert on raw elapsed-minute math and must not be perturbed by
    // business-hours folding.
    alertConfig: { count247: ['critical', 'high', 'medium', 'low'] },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SlaRiskService,
        {
          provide: PrismaService,
          useValue: {
            slaPolicy: { findFirst: jest.fn() },
            jiraTicket: { findMany: jest.fn(), count: jest.fn() },
          },
        },
      ],
    }).compile();

    service = module.get(SlaRiskService);
    prisma = module.get(PrismaService);
  });

  describe('mapPriority', () => {
    it('maps Jira/free-form priorities to SLA buckets', () => {
      expect(service.mapPriority('Highest')).toBe('critical');
      expect(service.mapPriority('critical')).toBe('critical');
      expect(service.mapPriority('High')).toBe('high');
      expect(service.mapPriority('Medium')).toBe('medium');
      expect(service.mapPriority('normal')).toBe('medium');
      expect(service.mapPriority('Low')).toBe('low');
      expect(service.mapPriority('Lowest')).toBe('low');
      expect(service.mapPriority(undefined)).toBe('medium');
      expect(service.mapPriority('weird')).toBe('medium');
      // numeric Jira priority ids (1=Highest … 5=Lowest) must not collapse to medium
      expect(service.mapPriority('1')).toBe('critical');
      expect(service.mapPriority('2')).toBe('high');
      expect(service.mapPriority('3')).toBe('medium');
      expect(service.mapPriority('4')).toBe('low');
      expect(service.mapPriority('5')).toBe('low');
    });
  });

  describe('calculateRisk (24/7 mode)', () => {
    it('returns resolved for completed/terminal tickets', () => {
      const r = service.calculateRisk(
        { timeRaised: new Date(), status: 'done' },
        300,
        null,
      );
      expect(r.risk).toBe('resolved');
      expect(r.minutesRemaining).toBeNull();
    });

    it('is on_track when plenty of budget remains', () => {
      const ticket = { timeRaised: new Date(Date.now() - 60 * 60000), status: 'open' };
      const r = service.calculateRisk(ticket, 300, null);
      expect(r.risk).toBe('on_track');
      expect(r.minutesRemaining).toBeGreaterThan(120);
    });

    it('is at_risk within the 2h warning window', () => {
      const ticket = { timeRaised: new Date(Date.now() - 200 * 60000), status: 'open' };
      const r = service.calculateRisk(ticket, 240, null);
      expect(r.risk).toBe('at_risk');
      expect(r.minutesRemaining).toBeLessThan(120);
      expect(r.minutesRemaining).toBeGreaterThanOrEqual(0);
    });

    it('is breached once elapsed exceeds the budget', () => {
      const ticket = { timeRaised: new Date(Date.now() - 500 * 60000), status: 'open' };
      const r = service.calculateRisk(ticket, 240, null);
      expect(r.risk).toBe('breached');
      expect(r.minutesRemaining).toBeLessThan(0);
    });

    it('credits paused minutes back to the budget (P6-04 unit consistency)', () => {
      const ticket = {
        timeRaised: new Date(Date.now() - 200 * 60000),
        status: 'open',
        totalPausedMinutes: 100,
      };
      // 200 elapsed - 100 paused = 100 effective; 240 - 100 = 140 remaining -> on_track
      const r = service.calculateRisk(ticket, 240, null);
      expect(r.risk).toBe('on_track');
      expect(r.minutesRemaining).toBeGreaterThan(120);
    });
  });

  describe('loadPolicy', () => {
    it('resolves RT/FRT per priority from the default SlaPolicy', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue(policyRow);
      const resolved = await service.loadPolicy(orgId);
      expect(resolved.rt).toEqual({ critical: 100, high: 200, medium: 300, low: 400 });
      expect(resolved.frt.critical).toBe(5);
      // empty {} businessHours now falls back to the documented VN default (not null/24-7).
      expect(resolved.businessHours).not.toBeNull();
      expect(resolved.businessHours?.timezone).toBe('Asia/Ho_Chi_Minh');
    });

    it('falls back to schema defaults when the org has no policy', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue(null);
      const resolved = await service.loadPolicy(orgId);
      expect(resolved.rt).toEqual({ critical: 120, high: 240, medium: 1440, low: 2880 });
    });

    it('caches per org (second call does not hit the DB)', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue(policyRow);
      await service.loadPolicy(orgId);
      await service.loadPolicy(orgId);
      expect(prisma.slaPolicy.findFirst).toHaveBeenCalledTimes(1);
    });

    it('invalidate(org) forces a fresh DB read (P6-03)', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue(policyRow);
      await service.loadPolicy(orgId);
      service.invalidate(orgId);
      await service.loadPolicy(orgId);
      expect(prisma.slaPolicy.findFirst).toHaveBeenCalledTimes(2);
    });

    it('re-reads the policy once the cache TTL has elapsed', async () => {
      const prev = process.env.SLA_POLICY_CACHE_TTL_MS;
      process.env.SLA_POLICY_CACHE_TTL_MS = '0'; // every entry is immediately stale
      const mod = await Test.createTestingModule({
        providers: [
          SlaRiskService,
          {
            provide: PrismaService,
            useValue: {
              slaPolicy: { findFirst: jest.fn().mockResolvedValue(policyRow) },
              jiraTicket: { findMany: jest.fn(), count: jest.fn() },
            },
          },
        ],
      }).compile();
      const svc = mod.get(SlaRiskService);
      const p: any = mod.get(PrismaService);

      await svc.loadPolicy(orgId);
      await svc.loadPolicy(orgId);
      expect(p.slaPolicy.findFirst).toHaveBeenCalledTimes(2); // TTL=0 ⇒ no cache hit

      process.env.SLA_POLICY_CACHE_TTL_MS = prev;
    });
  });

  describe('computeRisk', () => {
    it('routes RT by the ticket priority (P6-05)', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue(policyRow);
      const policy = await service.loadPolicy(orgId);

      // 150 min elapsed. critical RT=100 -> breached; low RT=400 -> on_track.
      const elapsed = { timeRaised: new Date(Date.now() - 150 * 60000), status: 'open' };

      const critical = service.computeRisk({ ...elapsed, priority: 'Highest' }, policy);
      const low = service.computeRisk({ ...elapsed, priority: 'Low' }, policy);

      expect(critical.risk).toBe('breached');
      expect(low.risk).toBe('on_track');
    });
  });

  describe('customizable thresholds (resolveState)', () => {
    // RT budget 240; 160 elapsed -> 80 remaining (33% of budget left, 66% consumed).
    const ticket = { timeRaised: new Date(Date.now() - 160 * 60000), status: 'open' };

    it('percent mode: at_risk once consumed % crosses warnAt', () => {
      // warnAt 50% -> warn when ≤120 remaining; 80 remaining -> at_risk
      const r = service.calculateRisk(ticket, 240, null, { mode: 'percent', warnAt: 50 });
      expect(r.risk).toBe('at_risk');
    });

    it('percent mode: still on_track when warnAt threshold not reached', () => {
      // warnAt 90% -> warn when ≤24 remaining; 80 remaining -> on_track
      const r = service.calculateRisk(ticket, 240, null, { mode: 'percent', warnAt: 90 });
      expect(r.risk).toBe('on_track');
    });

    it('minutes mode: at_risk when remaining ≤ warnAt minutes', () => {
      const r = service.calculateRisk(ticket, 240, null, { mode: 'minutes', warnAt: 90 });
      expect(r.risk).toBe('at_risk'); // 80 ≤ 90
    });

    it('default threshold reproduces legacy <120min behaviour', () => {
      const r = service.calculateRisk(ticket, 240, null); // no threshold arg
      expect(r.risk).toBe('at_risk'); // 80 < 120
    });

    it('count247 priorities ignore business hours', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        // business hours that would otherwise pause the clock outside 09-18
        businessHours: {
          timezone: 'Asia/Ho_Chi_Minh',
          schedule: { monday: { enabled: true, start: '09:00', end: '18:00' } },
        },
        alertConfig: { count247: ['critical'] },
      });
      const policy = await service.loadPolicy(orgId);
      expect(policy.count247).toContain('critical');
      // critical computed wall-clock: 150 min elapsed vs RT 100 -> breached regardless of BH
      const r = service.computeRisk(
        { timeRaised: new Date(Date.now() - 150 * 60000), status: 'open', priority: 'critical' },
        policy,
      );
      expect(r.risk).toBe('breached');
    });
  });

  describe('wasSlaMet (historical outcome stamped at completion)', () => {
    const raised = new Date('2026-07-06T00:00:00Z');
    async function policy247() {
      prisma.slaPolicy.findFirst.mockResolvedValue(policyRow); // count247=all -> wall-clock
      return service.loadPolicy(orgId);
    }

    it('met when elapsed is within the RT budget', async () => {
      const p = await policy247();
      const completed = new Date(raised.getTime() + 50 * 60000); // 50 <= medium RT 300
      expect(service.wasSlaMet({ timeRaised: raised, priority: 'Medium' }, completed, p)).toBe(true);
    });

    it('breached when elapsed exceeds the RT budget', async () => {
      const p = await policy247();
      const completed = new Date(raised.getTime() + 400 * 60000); // 400 > 300
      expect(service.wasSlaMet({ timeRaised: raised, priority: 'Medium' }, completed, p)).toBe(false);
    });

    it('credits paused minutes toward the budget', async () => {
      const p = await policy247();
      const completed = new Date(raised.getTime() + 350 * 60000); // 350 - 100 paused = 250 <= 300
      expect(
        service.wasSlaMet({ timeRaised: raised, priority: 'Medium', totalPausedMinutes: 100 }, completed, p),
      ).toBe(true);
    });

    it('uses the priority-specific RT (critical is stricter)', async () => {
      const p = await policy247();
      const completed = new Date(raised.getTime() + 150 * 60000); // 150 > critical RT 100
      expect(service.wasSlaMet({ timeRaised: raised, priority: 'Highest' }, completed, p)).toBe(false);
    });

    it('measures business minutes when priority is NOT count247', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        businessHours: {
          timezone: 'Asia/Ho_Chi_Minh',
          schedule: { monday: { enabled: true, start: '09:00', end: '18:00' } },
        },
        alertConfig: { count247: [] },
      });
      const p = await service.loadPolicy(orgId);
      // raised Mon 09:00 VN, completed Mon 09:40 VN -> 40 business min <= 300 -> met
      const r0 = new Date('2026-07-06T02:00:00Z');
      const c0 = new Date('2026-07-06T02:40:00Z');
      expect(service.wasSlaMet({ timeRaised: r0, priority: 'Medium' }, c0, p)).toBe(true);
    });
  });

  describe('calculateRisk edge states', () => {
    it('resolved when timeCompleted is set', () => {
      const r = service.calculateRisk(
        { timeRaised: new Date(), status: 'open', timeCompleted: new Date() },
        300,
        null,
      );
      expect(r.risk).toBe('resolved');
      expect(r.minutesRemaining).toBeNull();
      expect(r.breachAt).toBeNull();
    });

    it('resolved when status is terminal', () => {
      const r = service.calculateRisk({ timeRaised: new Date(), status: 'closed' }, 300, null);
      expect(r.risk).toBe('resolved');
    });

    it('breached (negative remaining) once elapsed exceeds budget', () => {
      const r = service.calculateRisk(
        { timeRaised: new Date(Date.now() - 400 * 60000), status: 'open' },
        300,
        null,
      );
      expect(r.risk).toBe('breached');
      expect(r.minutesRemaining!).toBeLessThan(0);
    });
  });

  describe('getPendingAgingBucket', () => {
    it.each([
      [80, '>3d'],
      [60, '2-3d'],
      [30, '1-2d'],
      [15, '12-24h'],
      [2, 'fresh'],
    ])('%i hours ago -> %s', (hoursAgo, bucket) => {
      expect(service.getPendingAgingBucket(new Date(Date.now() - hoursAgo * 3600000))).toBe(bucket);
    });
  });

  describe('getRiskCounts', () => {
    it('maps the four count queries to snake_case keys', async () => {
      prisma.jiraTicket.count
        .mockResolvedValueOnce(3) // on_track
        .mockResolvedValueOnce(2) // at_risk
        .mockResolvedValueOnce(5) // breached
        .mockResolvedValueOnce(1); // pending_too_long
      const r = await service.getRiskCounts(orgId);
      expect(r).toEqual({ on_track: 3, at_risk: 2, breached: 5, pending_too_long: 1 });
    });
  });

  describe('getPendingAgingSummary', () => {
    it('buckets tickets by pendingAt age and ignores null pendingAt', async () => {
      prisma.jiraTicket.findMany.mockResolvedValue([
        { id: 'a', pendingAt: new Date(Date.now() - 80 * 3600000) }, // >3d
        { id: 'b', pendingAt: new Date(Date.now() - 30 * 3600000) }, // 1-2d
        { id: 'c', pendingAt: new Date(Date.now() - 2 * 3600000) }, // fresh
      ]);
      const r = await service.getPendingAgingSummary(orgId);
      expect(r.total).toBe(3);
      expect(r.buckets['>3d']).toBe(1);
      expect(r.buckets['1-2d']).toBe(1);
      expect(r.buckets['fresh']).toBe(1);
    });
  });

  describe('getCountdowns (order-then-limit fix)', () => {
    const mk = (id: string, minsAgo: number, over: any = {}) => ({
      id,
      jiraIssueKey: id,
      summary: '',
      customerName: '',
      customer: { tier: 'medium', name: '' },
      priority: 'Medium',
      status: 'open',
      timeRaised: new Date(Date.now() - minsAgo * 60000),
      isPaused: false,
      totalPausedMinutes: 0,
      ...over,
    });

    beforeEach(() => prisma.slaPolicy.findFirst.mockResolvedValue(policyRow));

    it('returns the MOST-urgent N (sorts before slicing to limit)', async () => {
      prisma.jiraTicket.findMany.mockResolvedValue([mk('A', 10), mk('B', 290), mk('C', 150), mk('D', 260)]);
      const r = await service.getCountdowns(orgId, { limit: 2 } as any);
      expect(r).toHaveLength(2);
      expect(r.map((t: any) => t.jiraIssueKey)).toEqual(['B', 'D']); // least remaining first
    });

    it('filters to the requested riskLevel', async () => {
      prisma.jiraTicket.findMany.mockResolvedValue([mk('A', 10), mk('B', 400)]); // B breached
      const r = await service.getCountdowns(orgId, { riskLevel: 'breached' } as any);
      expect(r.every((t: any) => t.risk === 'breached')).toBe(true);
      expect(r.map((t: any) => t.jiraIssueKey)).toEqual(['B']);
    });

    it('excludes resolved tickets when no riskLevel filter is given', async () => {
      prisma.jiraTicket.findMany.mockResolvedValue([
        mk('A', 10, { status: 'done', timeCompleted: new Date() }),
      ]);
      const r = await service.getCountdowns(orgId, {} as any);
      expect(r).toHaveLength(0);
    });

    it('applies asm/customer/tier filters into the where clause', async () => {
      prisma.jiraTicket.findMany.mockResolvedValue([]);
      await service.getCountdowns(orgId, { asmId: 'u1', customerId: 'c1', tier: 'key' } as any);
      const where = prisma.jiraTicket.findMany.mock.calls[0][0].where;
      expect(where.asmId).toBe('u1');
      expect(where.customerId).toBe('c1');
      expect(where.customer).toEqual({ tier: 'key' });
    });
  });

  describe('invalidate + tier targets', () => {
    it('invalidate() with no arg clears every org', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue(policyRow);
      await service.loadPolicy(orgId);
      service.invalidate();
      await service.loadPolicy(orgId);
      expect(prisma.slaPolicy.findFirst).toHaveBeenCalledTimes(2);
    });

    it('getTierTargets returns frt + rt tier maps', () => {
      const t = service.getTierTargets();
      expect(t.frt.strategic).toBe(15);
      expect(t.rt.strategic).toBe(240);
    });
  });

  describe('computeRisk business-hours branch', () => {
    it('measures elapsed in business minutes for a non-count247 priority', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        businessHours: {
          timezone: 'Asia/Ho_Chi_Minh',
          schedule: {
            monday: { enabled: true, start: '09:00', end: '18:00' },
            tuesday: { enabled: true, start: '09:00', end: '18:00' },
          },
        },
        alertConfig: { count247: [] },
      });
      const policy = await service.loadPolicy(orgId);
      const r = service.computeRisk(
        { timeRaised: new Date('2026-07-06T02:00:00Z'), status: 'open', priority: 'medium' },
        policy,
      );
      expect(r.breachAt).toBeInstanceOf(Date); // business-hours calculateBreachAt path
      expect(['on_track', 'at_risk', 'breached']).toContain(r.risk);
    });
  });

  describe('calendar clock mode + after-hours targets (contract 2026-07-10)', () => {
    // Freeze "now" at Tue 2026-05-26 10:00 VN so in/after-hours classification of
    // timeRaised offsets is deterministic. 2026-05-25 is a Monday.
    const NOW = new Date('2026-05-26T10:00:00+07:00');
    const raisedMonEvening = new Date('2026-05-25T22:00:00+07:00'); // after hours, 720' before NOW
    const raisedTueMorning = new Date('2026-05-26T09:30:00+07:00'); // in hours, 30' before NOW

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(NOW);
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('calendar mode measures wall-clock even without count247', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow, // rtMedium=300, default VN business hours (08:30-18:00 Mon-Sat)
        clockMode: 'calendar',
        alertConfig: { count247: [] },
      });
      const policy = await service.loadPolicy(orgId);
      expect(policy.clockMode).toBe('calendar');

      // Raised Mon 22:00, now Tue 10:00 -> 720 wall-clock minutes elapsed.
      // Business accrual would only be Tue 08:30-10:00 = 90' (on_track); calendar -> breached.
      const r = service.computeRisk(
        { timeRaised: raisedMonEvening, status: 'open', priority: 'medium' },
        policy,
      );
      expect(r.risk).toBe('breached');
      expect(r.minutesRemaining).toBe(300 - 720);
      expect(r.breachAt).toEqual(new Date(raisedMonEvening.getTime() + 300 * 60000));
    });

    it('ticket raised after hours uses the after-hours RT target', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        clockMode: 'calendar',
        alertConfig: { count247: [] },
        afterHoursTargets: { medium: { frt: 60, rt: 2000 } },
      });
      const policy = await service.loadPolicy(orgId);

      const r = service.computeRisk(
        { timeRaised: raisedMonEvening, status: 'open', priority: 'medium' },
        policy,
      );
      expect(r.risk).toBe('on_track'); // 2000 - 720 = 1280 remaining
      expect(r.minutesRemaining).toBe(2000 - 720);
      expect(r.breachAt).toEqual(new Date(raisedMonEvening.getTime() + 2000 * 60000));
    });

    it('ticket raised IN hours ignores the after-hours set', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        clockMode: 'calendar',
        alertConfig: { count247: [] },
        afterHoursTargets: { medium: { frt: 60, rt: 2000 } },
      });
      const policy = await service.loadPolicy(orgId);

      const r = service.computeRisk(
        { timeRaised: raisedTueMorning, status: 'open', priority: 'medium' },
        policy,
      );
      // In-hours rtMedium=300 applies, not 2000.
      expect(r.breachAt).toEqual(new Date(raisedTueMorning.getTime() + 300 * 60000));
      expect(r.minutesRemaining).toBe(300 - 30);
    });

    it('wasSlaMet honors calendar clock + after-hours RT', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        clockMode: 'calendar',
        alertConfig: { count247: [] },
        afterHoursTargets: { medium: { frt: 60, rt: 960 } },
      });
      const policy = await service.loadPolicy(orgId);

      const completedTueAfternoon = new Date('2026-05-26T16:00:00+07:00'); // 1080' after raise
      const ticket = { timeRaised: raisedMonEvening, priority: 'medium' };
      expect(service.wasSlaMet(ticket, completedTueAfternoon, policy)).toBe(false); // 1080 > 960

      const completedTueNoon = new Date('2026-05-26T12:00:00+07:00'); // 840' after raise
      expect(service.wasSlaMet(ticket, completedTueNoon, policy)).toBe(true); // 840 <= 960
    });

    it('computeFrtDeadline: numeric FRT is wall-clock in calendar mode', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow, // frtMedium=60
        clockMode: 'calendar',
        alertConfig: { count247: [] },
      });
      const policy = await service.loadPolicy(orgId);

      const deadline = service.computeFrtDeadline(
        { timeRaised: raisedTueMorning, priority: 'medium' },
        policy,
      );
      expect(deadline).toEqual(new Date(raisedTueMorning.getTime() + 60 * 60000));
    });

    it("computeFrtDeadline: 'next_business_day' FRT → end of the next working day", async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        clockMode: 'calendar',
        alertConfig: { count247: [] },
        afterHoursTargets: { medium: { frt: 'next_business_day', rt: 2160 } },
      });
      const policy = await service.loadPolicy(orgId);

      // Raised Mon 22:00 (after hours) → deadline Tue 18:00 VN (default 08:30–18:00 Mon–Sat).
      const deadline = service.computeFrtDeadline(
        { timeRaised: raisedMonEvening, priority: 'medium' },
        policy,
      );
      expect(deadline).toEqual(new Date('2026-05-26T18:00:00+07:00'));
    });

    it('computeFrtRisk: responded ticket short-circuits', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({ ...policyRow, clockMode: 'calendar' });
      const policy = await service.loadPolicy(orgId);
      const r = service.computeFrtRisk(
        { timeRaised: raisedMonEvening, timeResponse: NOW, priority: 'medium' },
        policy,
      );
      expect(r.frtRisk).toBe('responded');
      expect(r.frtMinutesRemaining).toBeNull();
    });

    it('computeFrtRisk: warn window capped at 50% of the FRT budget', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow, // frtMedium=60; default threshold ≤120' would flag instantly
        clockMode: 'calendar',
        alertConfig: { count247: [] },
      });
      const policy = await service.loadPolicy(orgId);

      // Raised Tue 09:30 (in hours), deadline 10:30, now 10:00 → 30' remaining = 50% of 60'
      // budget → exactly at the capped warn boundary → at_risk (not instantly at creation).
      const r = service.computeFrtRisk(
        { timeRaised: raisedTueMorning, priority: 'medium' },
        policy,
      );
      expect(r.frtRisk).toBe('at_risk');
      expect(r.frtMinutesRemaining).toBe(30);
      expect(r.frtDeadline).toEqual(new Date(raisedTueMorning.getTime() + 60 * 60000));

      // A fresh ticket (raised just now) is on_track: 60' remaining > 30' warn cap.
      const fresh = service.computeFrtRisk({ timeRaised: NOW, priority: 'medium' }, policy);
      expect(fresh.frtRisk).toBe('on_track');
    });

    it('computeFrtRisk: breached once the deadline passes + wasFrtMet mirrors it', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow,
        clockMode: 'calendar',
        alertConfig: { count247: [] },
        afterHoursTargets: { medium: { frt: 60, rt: 2160 } },
      });
      const policy = await service.loadPolicy(orgId);

      // Raised Mon 22:00 after hours → FRT 60' → deadline Mon 23:00; now Tue 10:00.
      const ticket = { timeRaised: raisedMonEvening, priority: 'medium' };
      const r = service.computeFrtRisk(ticket, policy);
      expect(r.frtRisk).toBe('breached');
      expect(r.frtMinutesRemaining).toBe(-(11 * 60)); // 23:00 → 10:00 = 11h overdue

      expect(service.wasFrtMet(ticket, new Date('2026-05-25T22:30:00+07:00'), policy)).toBe(true);
      expect(service.wasFrtMet(ticket, new Date('2026-05-26T09:00:00+07:00'), policy)).toBe(false);
      // A stored frtDeadline wins over recomputation.
      expect(
        service.wasFrtMet(
          { ...ticket, frtDeadline: new Date('2026-05-26T09:30:00+07:00') },
          new Date('2026-05-26T09:00:00+07:00'),
          policy,
        ),
      ).toBe(true);
    });

    it('FRT credits paused minutes (waiting-customer before first response)', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow, // frtMedium=60
        clockMode: 'calendar',
        alertConfig: { count247: [] },
      });
      const policy = await service.loadPolicy(orgId);

      // Raised Tue 08:00 (in hours? 08:00 < 08:30 → after hours, but no afterHoursTargets →
      // in-hours targets apply anyway). Deadline 09:00; now 10:00 → 60' overdue WITHOUT
      // credit, but 90 paused minutes push the effective deadline to 10:30 → still on track.
      const raised = new Date('2026-05-26T08:00:00+07:00');
      const paused = { timeRaised: raised, priority: 'medium', totalPausedMinutes: 90 };
      const r = service.computeFrtRisk(paused, policy);
      expect(r.frtRisk).not.toBe('breached');
      expect(r.frtMinutesRemaining).toBe(30);
      expect(r.frtDeadline).toEqual(new Date(raised.getTime() + 60 * 60000)); // contract deadline, uncredited

      // Same credit in the historical outcome: responded 10:15 (75' late raw, within credit).
      expect(service.wasFrtMet(paused, new Date('2026-05-26T10:15:00+07:00'), policy)).toBe(true);
      expect(
        service.wasFrtMet({ ...paused, totalPausedMinutes: 0 }, new Date('2026-05-26T10:15:00+07:00'), policy),
      ).toBe(false);
    });

    it('after-hours targets are IGNORED in legacy business clock mode (unit mismatch guard)', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow, // rtMedium=300 business minutes
        clockMode: 'business',
        alertConfig: { count247: [] },
        afterHoursTargets: { medium: { frt: 60, rt: 960 } }, // calendar-denominated
      });
      const policy = await service.loadPolicy(orgId);

      // Raised Mon 22:00 (after hours) — but business mode must keep the in-hours 300'
      // budget on the business clock, not stretch a 960-calendar-minute target over it.
      const r = service.computeRisk(
        { timeRaised: raisedMonEvening, status: 'open', priority: 'medium' },
        policy,
      );
      expect(r.minutesRemaining).toBe(300 - 90); // 90 business minutes elapsed Tue 08:30→10:00
    });

    it('legacy business mode is untouched (default when clockMode missing)', async () => {
      prisma.slaPolicy.findFirst.mockResolvedValue({
        ...policyRow, // no clockMode column value
        alertConfig: { count247: [] },
      });
      const policy = await service.loadPolicy(orgId);
      expect(policy.clockMode).toBe('business');

      // Raised Mon 22:00, now Tue 10:00 -> only 90 business minutes elapsed (Tue 08:30-10:00).
      const r = service.computeRisk(
        { timeRaised: raisedMonEvening, status: 'open', priority: 'medium' },
        policy,
      );
      expect(r.risk).toBe('on_track');
      expect(r.minutesRemaining).toBe(300 - 90);
    });
  });
});
