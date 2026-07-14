import { Test, TestingModule } from '@nestjs/testing';
import { SlaPauseService } from './sla-pause.service';
import { SlaRiskService } from './sla-risk.service';
import { PrismaService } from '../../common/services/prisma.service';

/**
 * Tests for SlaPauseService after the P6-01 (tenant scoping) and P6-04
 * (pause accounted in business-minutes) fixes.
 */
describe('SlaPauseService', () => {
  let service: SlaPauseService;
  let prisma: any;

  const orgId = 'org-1';
  const ticketId = 't-1';

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SlaPauseService,
        SlaRiskService, // real instance; resume() resolves the policy via loadPolicy()
        {
          provide: PrismaService,
          useValue: {
            jiraTicket: { findFirst: jest.fn(), update: jest.fn() },
            slaPause: {
              findFirst: jest.fn(),
              findMany: jest.fn(),
              create: jest.fn(),
              update: jest.fn(),
            },
            slaPolicy: { findFirst: jest.fn() },
            $transaction: jest.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    service = module.get(SlaPauseService);
    prisma = module.get(PrismaService);
  });

  describe('tenant scoping (P6-01)', () => {
    it('pause() looks the ticket up scoped by organizationId', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({
        id: ticketId,
        organizationId: orgId,
        isPaused: false,
        jiraIssueKey: 'K-1',
      });

      await service.pause(ticketId, 'manual', 'user-1', orgId);

      expect(prisma.jiraTicket.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: ticketId, organizationId: orgId } }),
      );
    });

    it('getHistory() filters by the owning org', async () => {
      prisma.slaPause.findMany.mockResolvedValue([]);

      await service.getHistory(ticketId, orgId);

      expect(prisma.slaPause.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { ticketId, ticket: { organizationId: orgId } },
        }),
      );
    });
  });

  describe('resume() pause accounting (P6-04)', () => {
    it('loads the org policy and increments by wall-clock minutes when 24/7', async () => {
      const pausedAt = new Date(Date.now() - 30 * 60000); // 30 minutes ago

      prisma.jiraTicket.findFirst.mockResolvedValue({
        id: ticketId,
        organizationId: orgId,
        isPaused: true,
        jiraIssueKey: 'K-1',
      });
      prisma.slaPause.findFirst.mockResolvedValue({ id: 'p-1', pausedAt, resumedAt: null });
      // count247 for 'medium' (the ticket's default bucket) forces wall-clock accounting, which
      // is what this test asserts. (businessHours {} now defaults to VN hours, not 24/7.)
      prisma.slaPolicy.findFirst.mockResolvedValue({
        businessHours: {},
        alertConfig: { count247: ['medium'] },
      });

      await service.resume(ticketId, orgId);

      // resume must consult the org's policy (to decide business-minutes vs wall-clock)
      expect(prisma.slaPolicy.findFirst).toHaveBeenCalled();

      // the jiraTicket update inside the transaction carries the increment
      const updateCall = prisma.jiraTicket.update.mock.calls.find(
        (c: any[]) => c[0]?.data?.totalPausedMinutes?.increment !== undefined,
      );
      expect(updateCall).toBeDefined();
      const increment = updateCall[0].data.totalPausedMinutes.increment;
      expect(increment).toBeGreaterThanOrEqual(29);
      expect(increment).toBeLessThanOrEqual(31);
    });

    it("increments by wall-clock minutes in 'calendar' clock mode (no count247 needed)", async () => {
      const pausedAt = new Date(Date.now() - 45 * 60000); // 45 minutes ago

      prisma.jiraTicket.findFirst.mockResolvedValue({
        id: ticketId,
        organizationId: orgId,
        isPaused: true,
        jiraIssueKey: 'K-1',
        priority: 'medium',
      });
      prisma.slaPause.findFirst.mockResolvedValue({ id: 'p-1', pausedAt, resumedAt: null });
      // calendar clockMode forces wall-clock accounting even though the priority is not
      // count247 and businessHours defaults to VN hours — must match computeRisk's unit.
      prisma.slaPolicy.findFirst.mockResolvedValue({
        businessHours: {},
        clockMode: 'calendar',
        alertConfig: { count247: [] },
      });

      await service.resume(ticketId, orgId);

      const updateCall = prisma.jiraTicket.update.mock.calls.find(
        (c: any[]) => c[0]?.data?.totalPausedMinutes?.increment !== undefined,
      );
      expect(updateCall).toBeDefined();
      const increment = updateCall[0].data.totalPausedMinutes.increment;
      expect(increment).toBeGreaterThanOrEqual(44);
      expect(increment).toBeLessThanOrEqual(46);
    });

    it('is a no-op flag flip when the ticket is not paused', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({
        id: ticketId,
        organizationId: orgId,
        isPaused: false,
        jiraIssueKey: 'K-1',
      });

      await service.resume(ticketId, orgId);

      expect(prisma.slaPause.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('handleStatusChange (auto pause/resume)', () => {
    it('pauses when entering on_hold', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({ id: ticketId, organizationId: orgId, isPaused: false, jiraIssueKey: 'K' });
      await service.handleStatusChange(ticketId, 'in_progress', 'on_hold');
      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('pauses when entering legacy waiting_customer (normalized to on_hold)', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({ id: ticketId, organizationId: orgId, isPaused: false, jiraIssueKey: 'K' });
      await service.handleStatusChange(ticketId, 'in_progress', 'waiting_customer');
      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('resumes when leaving on_hold', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({ id: ticketId, organizationId: orgId, isPaused: true, jiraIssueKey: 'K' });
      prisma.slaPause.findFirst.mockResolvedValue({ id: 'p', pausedAt: new Date(Date.now() - 10 * 60000), resumedAt: null });
      prisma.slaPolicy.findFirst.mockResolvedValue({ businessHours: {}, alertConfig: { count247: ['medium'] } });
      await service.handleStatusChange(ticketId, 'on_hold', 'in_progress');
      expect(prisma.slaPause.findFirst).toHaveBeenCalled();
    });

    it('does nothing on a non-waiting transition', async () => {
      await service.handleStatusChange(ticketId, 'to_do', 'in_progress');
      expect(prisma.jiraTicket.findFirst).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('pause/resume guards', () => {
    it('pause() skips when the ticket is already paused', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({ id: ticketId, organizationId: orgId, isPaused: true, jiraIssueKey: 'K' });
      await service.pause(ticketId, 'manual', 'u', orgId);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('pause() throws NotFound when the ticket does not exist', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue(null);
      await expect(service.pause(ticketId, 'manual', 'u', orgId)).rejects.toThrow();
    });

    it('resume() un-flags isPaused when there is no active pause record', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({ id: ticketId, organizationId: orgId, isPaused: true, jiraIssueKey: 'K' });
      prisma.slaPause.findFirst.mockResolvedValue(null);
      await service.resume(ticketId, orgId);
      expect(prisma.jiraTicket.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { isPaused: false } }),
      );
    });

    it('accounts paused time in BUSINESS minutes for a non-count247 priority', async () => {
      prisma.jiraTicket.findFirst.mockResolvedValue({
        id: ticketId,
        organizationId: orgId,
        isPaused: true,
        jiraIssueKey: 'K',
        priority: 'medium',
      });
      prisma.slaPause.findFirst.mockResolvedValue({ id: 'p', pausedAt: new Date('2026-07-06T02:00:00Z'), resumedAt: null });
      prisma.slaPolicy.findFirst.mockResolvedValue({
        businessHours: { timezone: 'Asia/Ho_Chi_Minh', schedule: { monday: { enabled: true, start: '09:00', end: '18:00' } } },
        alertConfig: { count247: [] }, // medium NOT 24/7 -> business-minutes branch
      });
      await service.resume(ticketId, orgId);
      const updateCall = prisma.jiraTicket.update.mock.calls.find(
        (c: any[]) => c[0]?.data?.totalPausedMinutes?.increment !== undefined,
      );
      expect(updateCall).toBeDefined();
    });
  });
});
