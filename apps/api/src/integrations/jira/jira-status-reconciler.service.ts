import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraApiService } from './jira-api.service';
import { SlaRiskService, ResolvedSlaPolicy } from '../../modules/sla-risk/sla-risk.service';
import { normalizeStatus, isCompletedStatus, isInitialStatus } from './jira-status.util';

type History = { created: string; items: Array<{ field: string; toString: string | null }> };

/**
 * Nightly safety-net: reconcile every non-terminal DB ticket against its LIVE Jira status, in
 * case a webhook transition was missed (DB stuck at to_do/escalated while Jira is Done/Close).
 * For a ticket Jira has completed: set status done/closed, backfill timeResponse/timeCompleted
 * from the changelog (never overwriting), and stamp slaMet. Open tickets are left untouched
 * (preserves the internal 'escalated' overlay). Env-gated by SLA_RECONCILE_ENABLED (default off).
 */
@Injectable()
export class JiraStatusReconcilerService {
  private readonly logger = new Logger(JiraStatusReconcilerService.name);
  private readonly enabled = process.env.SLA_RECONCILE_ENABLED === 'true';
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraApi: JiraApiService,
    private readonly slaRisk: SlaRiskService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_2AM, { name: 'jira-status-reconciler' })
  async handleCron(): Promise<void> {
    if (!this.enabled || this.running) return;
    this.running = true;
    try {
      const r = await this.reconcile();
      if (r.closed > 0 || r.errors > 0) {
        this.logger.log(`Reconcile: closed=${r.closed}, still-open=${r.open}, errors=${r.errors}`);
      }
    } catch (e: any) {
      this.logger.error(`Reconcile failed: ${e?.message}`);
    } finally {
      this.running = false;
    }
  }

  /** Reconcile non-terminal tickets vs Jira. Returns counts. `limit` caps the batch (tests/manual). */
  async reconcile(limit?: number): Promise<{ closed: number; open: number; errors: number }> {
    const tickets = await this.prisma.jiraTicket.findMany({
      where: { status: { notIn: ['done', 'closed'] } },
      select: {
        id: true, jiraIssueKey: true, organizationId: true, status: true, priority: true,
        timeRaised: true, timeResponse: true, timeCompleted: true, slaMet: true, totalPausedMinutes: true,
        frtMet: true, frtDeadline: true,
      },
      orderBy: { timeRaised: 'asc' },
      ...(limit ? { take: limit } : {}),
    });

    const policyByOrg = new Map<string, ResolvedSlaPolicy>();
    let closed = 0;
    let open = 0;
    let errors = 0;

    for (const t of tickets) {
      try {
        const { statusName, histories } = await this.jiraApi.getStatusWithChangelog(t.jiraIssueKey);
        if (!isCompletedStatus(statusName ?? '')) {
          open++;
          continue;
        }
        const { respAt, compAt } = this.deriveMilestones(histories);
        const completedAt = t.timeCompleted ?? compAt ?? new Date();
        const data: any = { status: normalizeStatus(statusName) };
        if (!t.timeResponse && respAt) data.timeResponse = respAt;
        if (!t.timeCompleted) data.timeCompleted = completedAt;
        const getPolicy = async (): Promise<ResolvedSlaPolicy> => {
          let policy = policyByOrg.get(t.organizationId);
          if (!policy) {
            policy = await this.slaRisk.loadPolicy(t.organizationId);
            policyByOrg.set(t.organizationId, policy);
          }
          return policy;
        };
        if (t.slaMet === null) {
          data.slaMet = this.slaRisk.wasSlaMet(
            { ...t, timeCompleted: completedAt } as any,
            completedAt,
            await getPolicy(),
          );
        }
        // FRT outcome (never overwriting): responded (possibly backfilled from the changelog)
        // → scored against the deadline; completed without any response → missed. A changelog
        // "response" that IS the closing transition (first move off To Do lands directly on
        // Done/Close) is a close-without-response — score missed, mirroring the webhook rule.
        if (t.frtMet === null) {
          const answeredAt =
            t.timeResponse ??
            (respAt && (!compAt || respAt.getTime() < compAt.getTime()) ? respAt : null);
          data.frtMet = answeredAt
            ? this.slaRisk.wasFrtMet(t, answeredAt, await getPolicy())
            : false;
          data.frtRisk = answeredAt ? 'responded' : 'breached';
        }
        await this.prisma.jiraTicket.update({ where: { id: t.id }, data });
        closed++;
      } catch (e: any) {
        errors++;
        this.logger.warn(`Reconcile ${t.jiraIssueKey} failed: ${e?.response?.status ?? e?.message}`);
      }
    }
    return { closed, open, errors };
  }

  /** First move off To Do (response) + first move into Done/Close (completed), from changelog. */
  private deriveMilestones(histories: History[]): { respAt: Date | null; compAt: Date | null } {
    const sorted = [...histories].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
    let respAt: Date | null = null;
    let compAt: Date | null = null;
    for (const h of sorted) {
      const st = h.items.find((i) => i.field === 'status');
      const to = (st?.toString ?? '').trim();
      if (!to) continue;
      if (!respAt && !isInitialStatus(to)) respAt = new Date(h.created);
      if (!compAt && isCompletedStatus(to)) compAt = new Date(h.created);
    }
    return { respAt, compAt };
  }
}
