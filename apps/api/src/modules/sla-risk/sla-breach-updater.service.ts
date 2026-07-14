import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../common/services/prisma.service';
import { SlaRiskService, ResolvedSlaPolicy } from './sla-risk.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SlaState } from './alert-config.util';
import { isSlaQuietPeriod, slaAlertMinRaisedAt } from './quiet-period.util';

@Injectable()
export class SlaBreachUpdaterService {
  private readonly logger = new Logger(SlaBreachUpdaterService.name);
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly slaRiskService: SlaRiskService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'sla-breach-updater' })
  async handleCron() {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      await this.updateTicketRisks();
    } catch (error) {
      this.logger.error('SLA breach updater failed:', error);
    } finally {
      this.isRunning = false;
    }
  }

  async updateTicketRisks(): Promise<{ updated: number }> {
    const BATCH_SIZE = 200;
    let totalUpdated = 0;
    let cursor: string | undefined;

    // Resolve each org's SLA policy once per run (priority-based RT + business hours).
    const policyMap = new Map<string, ResolvedSlaPolicy>();

    while (true) {
      const tickets = await this.prisma.jiraTicket.findMany({
        where: { status: { notIn: ['done', 'closed'] } },
        take: BATCH_SIZE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: { id: 'asc' },
      });

      if (tickets.length === 0) break;
      cursor = tickets[tickets.length - 1].id;

      // Resolve policy for any new orgs in this batch (cached in SlaRiskService too).
      for (const ticket of tickets) {
        if (!policyMap.has(ticket.organizationId)) {
          policyMap.set(
            ticket.organizationId,
            await this.slaRiskService.loadPolicy(ticket.organizationId),
          );
        }
      }

      const updates: Array<{ id: string; data: Record<string, any> }> = [];
      // Tickets currently in a notifiable state → candidates for an in-app notification.
      // kind 'rt' = resolution clock (legacy sla_*), 'frt' = response clock (frt_*).
      const alerts: Array<{
        ticket: (typeof tickets)[number];
        risk: SlaState;
        kind: 'rt' | 'frt';
      }> = [];

      for (const ticket of tickets) {
        if (ticket.isPaused) continue;

        const policy = policyMap.get(ticket.organizationId)!;
        const { risk, breachAt } = this.slaRiskService.computeRisk(ticket, policy);

        if (risk === 'resolved') continue;

        const data: Record<string, any> = {};
        const riskChanged = (ticket.slaRisk ?? null) !== risk;
        const breachAtChanged =
          (ticket.slaBreachAt?.getTime() ?? null) !== (breachAt?.getTime() ?? null);
        if (riskChanged || breachAtChanged) {
          data.slaRisk = risk;
          data.slaBreachAt = breachAt;
        }

        // Notify for any ticket currently in a notifiable state (not just on transition):
        // emitMany dedupes within a 24h window, so this is spam-safe AND back-fills tickets
        // that were already at_risk/breached when alerts were off and later re-enabled
        // (P-review #7). channels.inApp gates the in-app channel (P-review #5).
        const notifiable = (state: SlaState) =>
          policy.alertsEnabled && policy.channels.inApp && policy.notifyOn.includes(state);
        if ((risk === 'at_risk' || risk === 'breached') && notifiable(risk)) {
          alerts.push({ ticket, risk, kind: 'rt' });
        }

        // FRT (response) clock — live only while no response milestone exists and the FRT
        // outcome is unscored (frtMet is stamped at response/close, so this stops itself).
        if (!ticket.timeResponse && ticket.frtMet == null) {
          const frt = this.slaRiskService.computeFrtRisk(ticket, policy);
          if ((ticket.frtRisk ?? null) !== frt.frtRisk) data.frtRisk = frt.frtRisk;
          // Persist the deadline once so the dashboard/backfill see the same instant the
          // alerts were judged against (older tickets predate creation-time stamping).
          if (!ticket.frtDeadline && frt.frtDeadline) data.frtDeadline = frt.frtDeadline;
          if ((frt.frtRisk === 'at_risk' || frt.frtRisk === 'breached') && notifiable(frt.frtRisk)) {
            alerts.push({ ticket, risk: frt.frtRisk, kind: 'frt' });
          }
        } else if (ticket.timeResponse && ticket.frtMet == null) {
          // Self-healing scorer: a response stamped OUTSIDE the webhook (AI auto-reply via
          // markAiReceived, dashboard edits) or a transient failure on the stamping event
          // leaves frtMet null forever otherwise — score it here so the outcome always lands.
          try {
            data.frtMet = this.slaRiskService.wasFrtMet(ticket, ticket.timeResponse, policy);
            if ((ticket.frtRisk ?? null) !== 'responded') data.frtRisk = 'responded';
          } catch (e) {
            this.logger.warn(`FRT self-heal failed for ${ticket.jiraIssueKey ?? ticket.id}: ${e}`);
          }
        }

        if (Object.keys(data).length > 0) {
          updates.push({ id: ticket.id, data });
        }
      }

      // Write updates in smaller parallel batches to avoid connection exhaustion
      for (let i = 0; i < updates.length; i += 50) {
        const chunk = updates.slice(i, i + 50);
        await Promise.all(
          chunk.map((u) =>
            this.prisma.jiraTicket.update({
              where: { id: u.id },
              data: u.data,
            }),
          ),
        );
      }

      // Emit notifications after the risk fields are persisted (deduped inside the service).
      // SLA_QUIET_UNTIL (deploy transition): risk fields still update, alerts stay silent.
      if (isSlaQuietPeriod()) {
        if (alerts.length > 0) {
          this.logger.log(`SLA quiet period active — suppressed ${alerts.length} alert(s)`);
        }
      } else {
        // Grandfather the pre-migration backlog: only alert on tickets raised at/after the
        // cutoff (risk fields above were still persisted for ALL tickets → dashboards truthful).
        const minRaised = slaAlertMinRaisedAt();
        const toEmit = minRaised
          ? alerts.filter((a) => a.ticket.timeRaised >= minRaised)
          : alerts;
        const grandfathered = alerts.length - toEmit.length;
        if (grandfathered > 0) {
          this.logger.log(`SLA alert cutoff — grandfathered ${grandfathered} pre-migration alert(s)`);
        }
        await this.emitAlerts(toEmit);
      }

      totalUpdated += updates.length;

      if (tickets.length < BATCH_SIZE) break;
    }

    if (totalUpdated > 0) {
      this.logger.log(`Updated ${totalUpdated} tickets with new SLA risk levels`);
    }

    return { updated: totalUpdated };
  }

  /** Fan out in-app notifications (batched + deduped) for at-risk/breached tickets. */
  private async emitAlerts(
    alerts: Array<{ ticket: { id: string; organizationId: string; jiraIssueKey: string | null; summary: string | null; asmId: string | null }; risk: SlaState; kind: 'rt' | 'frt' }>,
  ): Promise<void> {
    if (alerts.length === 0) return;
    try {
      await this.notifications.emitMany(
        alerts.map(({ ticket, risk, kind }) => {
          const key = ticket.jiraIssueKey ?? ticket.id.slice(0, 8);
          const breached = risk === 'breached';
          // Distinct types per clock so the 24h dedupe treats an FRT alert and an RT alert
          // on the same ticket as different notifications.
          const type = kind === 'frt'
            ? breached ? 'frt_breached' : 'frt_at_risk'
            : breached ? 'sla_breached' : 'sla_at_risk';
          const title = kind === 'frt'
            ? breached
              ? `Ticket ${key} đã trễ hạn phản hồi`
              : `Ticket ${key} sắp trễ hạn phản hồi`
            : breached
              ? `Ticket ${key} đã vi phạm SLA`
              : `Ticket ${key} sắp vi phạm SLA`;
          return {
            organizationId: ticket.organizationId,
            userId: ticket.asmId ?? undefined,
            type,
            severity: breached ? ('critical' as const) : ('warning' as const),
            title,
            body: ticket.summary ?? undefined,
            entityType: 'ticket',
            entityId: ticket.id,
          };
        }),
      );
    } catch (e) {
      this.logger.error('Failed to emit SLA notifications:', e);
    }
  }
}
