import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { calculateBusinessMinutes } from './business-hours.util';
import { SlaRiskService } from './sla-risk.service';
import { normalizeStatus } from '../../integrations/jira/jira-status.util';

@Injectable()
export class SlaPauseService {
  private readonly logger = new Logger(SlaPauseService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly slaRiskService: SlaRiskService,
  ) {}

  /**
   * Pause SLA timer for a ticket.
   * Creates a SlaPause record and sets ticket.isPaused = true.
   */
  async pause(
    ticketId: string,
    reason: string,
    pausedBy?: string,
    organizationId?: string,
  ): Promise<void> {
    const ticket = await this.prisma.jiraTicket.findFirst({
      where: { id: ticketId, ...(organizationId ? { organizationId } : {}) },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    if (ticket.isPaused) {
      this.logger.debug(`Ticket ${ticketId} already paused, skipping`);
      return;
    }

    await this.prisma.$transaction([
      this.prisma.slaPause.create({
        data: {
          ticketId,
          reason,
          pausedBy: pausedBy ?? 'system',
        },
      }),
      this.prisma.jiraTicket.update({
        where: { id: ticketId },
        data: { isPaused: true },
      }),
    ]);

    this.logger.log(`Paused SLA for ticket ${ticket.jiraIssueKey} (${reason})`);
  }

  /**
   * Resume SLA timer for a ticket.
   * Closes the active SlaPause record and updates totalPausedMinutes.
   */
  async resume(ticketId: string, organizationId?: string): Promise<void> {
    const ticket = await this.prisma.jiraTicket.findFirst({
      where: { id: ticketId, ...(organizationId ? { organizationId } : {}) },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    if (!ticket.isPaused) {
      this.logger.debug(`Ticket ${ticketId} not paused, skipping`);
      return;
    }

    // Find active (un-resumed) pause
    const activePause = await this.prisma.slaPause.findFirst({
      where: { ticketId, resumedAt: null },
      orderBy: { pausedAt: 'desc' },
    });

    if (!activePause) {
      // No active pause found, just un-flag the ticket
      await this.prisma.jiraTicket.update({
        where: { id: ticketId },
        data: { isPaused: false },
      });
      return;
    }

    const now = new Date();
    // Accumulate paused time in the SAME unit computeRisk/calculateRisk subtract it in.
    // computeRisk forces wall-clock (businessHours = null) in 'calendar' clockMode and for
    // count247 priorities in legacy 'business' mode, so the pause MUST be recorded wall-clock
    // for those too — otherwise the pause credit and the budget use different units.
    const resolved = await this.slaRiskService.loadPolicy(ticket.organizationId);
    const priority = this.slaRiskService.mapPriority(ticket.priority);
    const businessHours =
      resolved.clockMode === 'calendar' || resolved.count247.includes(priority)
        ? null
        : resolved.businessHours;
    const pausedMinutes = businessHours
      ? calculateBusinessMinutes(activePause.pausedAt, now, businessHours)
      : Math.round((now.getTime() - activePause.pausedAt.getTime()) / 60000);

    await this.prisma.$transaction([
      this.prisma.slaPause.update({
        where: { id: activePause.id },
        data: { resumedAt: now },
      }),
      this.prisma.jiraTicket.update({
        where: { id: ticketId },
        data: {
          isPaused: false,
          totalPausedMinutes: { increment: pausedMinutes },
        },
      }),
    ]);

    this.logger.log(`Resumed SLA for ticket ${ticket.jiraIssueKey} (paused ${pausedMinutes}min)`);
  }

  /**
   * Get pause history for a ticket.
   */
  async getHistory(ticketId: string, organizationId?: string) {
    return this.prisma.slaPause.findMany({
      where: {
        ticketId,
        ...(organizationId ? { ticket: { organizationId } } : {}),
      },
      orderBy: { pausedAt: 'desc' },
    });
  }

  /**
   * Handle ticket status change - auto pause/resume.
   * Called from JiraWebhookService or JiraTicketService on status update.
   */
  async handleStatusChange(ticketId: string, oldStatus: string, newStatus: string): Promise<void> {
    // Callers pass canonical statuses (normalizeStatus folds 'waiting_customer'/'ON HOLD' -> 'on_hold'),
    // but tolerate legacy spellings by normalizing here too — otherwise auto-pause never fires.
    const isWaiting = (s: string) => normalizeStatus(s) === 'on_hold';

    if (!isWaiting(oldStatus) && isWaiting(newStatus)) {
      await this.pause(ticketId, 'waiting_customer');
    } else if (isWaiting(oldStatus) && !isWaiting(newStatus)) {
      await this.resume(ticketId);
    }
  }
}
