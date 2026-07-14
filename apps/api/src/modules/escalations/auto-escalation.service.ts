import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../common/services/prisma.service';
import { EscalationsService } from './escalations.service';
import { EscalationReason } from './escalation-reason.enum';
import { isSlaQuietPeriod, slaAlertMinRaisedAt } from '../sla-risk/quiet-period.util';

@Injectable()
export class AutoEscalationService {
  private readonly logger = new Logger(AutoEscalationService.name);

  constructor(
    private prisma: PrismaService,
    private escalationsService: EscalationsService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'auto-escalation' })
  async runAutoEscalation() {
    // Deploy-transition guard: a semantics change re-scores open tickets in bulk; escalating
    // them during the quiet window would mass-flip statuses (see quiet-period.util.ts).
    if (isSlaQuietPeriod()) {
      this.logger.log('SLA quiet period active — skipping auto-escalation run');
      return;
    }
    this.logger.log('Running auto-escalation check');
    await Promise.allSettled([this.escalateBreachedTickets(), this.escalatePendingTooLong()]);
  }

  private async escalateBreachedTickets() {
    // Grandfather the pre-migration backlog (see slaAlertMinRaisedAt): only escalate tickets
    // raised at/after the cutoff so the calendar-clock switch doesn't mass-escalate old tickets.
    const minRaised = slaAlertMinRaisedAt();
    const tickets = await this.prisma.jiraTicket.findMany({
      where: {
        slaRisk: 'breached',
        status: { notIn: ['done', 'closed', 'escalated'] },
        escalations: { none: { reason: EscalationReason.SLA_BREACH, resolvedAt: null } },
        ...(minRaised ? { timeRaised: { gte: minRaised } } : {}),
      },
      select: { id: true, organizationId: true },
    });

    this.logger.log(`Auto-escalating ${tickets.length} SLA-breached tickets`);

    for (const ticket of tickets) {
      try {
        await this.escalationsService.autoEscalate(
          ticket.id,
          ticket.organizationId,
          EscalationReason.SLA_BREACH,
          'Auto-escalated: SLA breached',
        );
      } catch (err) {
        this.logger.error(`Failed to escalate ticket ${ticket.id}: ${err}`);
      }
    }
  }

  private async escalatePendingTooLong() {
    const cutoff = new Date(Date.now() - 72 * 3600000);
    const minRaised = slaAlertMinRaisedAt();

    const tickets = await this.prisma.jiraTicket.findMany({
      where: {
        // Canonical status vocab (jira-status.util): anything not yet finished/escalated.
        // The legacy set ['open','in_progress','waiting_customer'] never matched real rows.
        status: { notIn: ['done', 'closed', 'escalated'] },
        pendingAt: { lte: cutoff },
        escalations: { none: { reason: EscalationReason.PENDING_TOO_LONG, resolvedAt: null } },
        // Same backlog grandfathering as SLA-breach escalation during the transition.
        ...(minRaised ? { timeRaised: { gte: minRaised } } : {}),
      },
      select: { id: true, organizationId: true },
    });

    this.logger.log(`Auto-escalating ${tickets.length} pending-too-long tickets`);

    for (const ticket of tickets) {
      try {
        await this.escalationsService.autoEscalate(
          ticket.id,
          ticket.organizationId,
          EscalationReason.PENDING_TOO_LONG,
          'Auto-escalated: pending >72h',
        );
      } catch (err) {
        this.logger.error(`Failed to escalate ticket ${ticket.id}: ${err}`);
      }
    }
  }
}
