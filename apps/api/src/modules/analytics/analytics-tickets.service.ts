import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AnalyticsQueryDto } from './dto';

@Injectable()
export class AnalyticsTicketsService {
  constructor(private prisma: PrismaService) {}

  private getSince(days: number): Date {
    return new Date(Date.now() - days * 86400000);
  }

  private pct(part: number, total: number): number {
    return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
  }

  private buildBaseWhere(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);
    const where: Record<string, unknown> = {
      organizationId: orgId,
      timeRaised: { gte: since },
    };
    if (query.asmId) where['asmId'] = query.asmId;
    if (query.customerId) where['customerId'] = query.customerId;
    if (query.module) where['module'] = query.module;
    if (query.priority) where['priority'] = query.priority;
    return where;
  }

  async getTicketKpi(orgId: string, query: AnalyticsQueryDto) {
    const where = this.buildBaseWhere(orgId, query);

    const [total, open, inProgress, waitingCustomer, escalated, slaRisk, done] = await Promise.all([
      this.prisma.jiraTicket.count({ where }),
      this.prisma.jiraTicket.count({ where: { ...where, status: 'to_do' } }),
      this.prisma.jiraTicket.count({ where: { ...where, status: 'in_progress' } }),
      this.prisma.jiraTicket.count({ where: { ...where, status: 'on_hold' } }),
      this.prisma.jiraTicket.count({ where: { ...where, status: 'escalated' } }),
      this.prisma.jiraTicket.count({
        where: { ...where, slaRisk: { in: ['at_risk', 'breached'] } },
      }),
      this.prisma.jiraTicket.count({ where: { ...where, status: { in: ['done', 'closed'] } } }),
    ]);

    return {
      total,
      open: { count: open, pct: this.pct(open, total) },
      inProgress: { count: inProgress, pct: this.pct(inProgress, total) },
      waitingCustomer: { count: waitingCustomer, pct: this.pct(waitingCustomer, total) },
      escalated: { count: escalated, pct: this.pct(escalated, total) },
      slaRisk: { count: slaRisk, pct: this.pct(slaRisk, total) },
      done: { count: done, pct: this.pct(done, total) },
    };
  }

  async getIssueDistribution(orgId: string, query: AnalyticsQueryDto) {
    const where = this.buildBaseWhere(orgId, query);

    const groups = await this.prisma.jiraTicket.groupBy({
      by: ['issueCategory'],
      where,
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
    });

    const total = groups.reduce((sum, g) => sum + g._count.id, 0);
    return groups.map((g) => ({
      category: g.issueCategory ?? 'Khác',
      count: g._count.id,
      percentage: this.pct(g._count.id, total),
    }));
  }

  async getAiOverview(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);

    const [aiHandled, conversations, escalated, aiConfidenceAvg, autoResolved] = await Promise.all([
      this.prisma.chatwootConversation.count({
        where: { organizationId: orgId, aiHandledCount: { gt: 0 }, createdAt: { gte: since } },
      }),
      this.prisma.chatwootConversation.count({
        where: { organizationId: orgId, createdAt: { gte: since } },
      }),
      this.prisma.escalation.count({
        where: { organizationId: orgId, reason: 'ai_low_confidence', createdAt: { gte: since } },
      }),
      this.prisma.chatwootConversation.aggregate({
        where: { organizationId: orgId, aiConfidenceAvg: { not: null }, createdAt: { gte: since } },
        _avg: { aiConfidenceAvg: true },
      }),
      this.prisma.chatwootConversation.count({
        where: {
          organizationId: orgId,
          aiHandledCount: { gt: 0 },
          humanTakeoverCount: 0,
          status: 'resolved',
          createdAt: { gte: since },
        },
      }),
    ]);

    return {
      aiHandled,
      autoResolved,
      escalated,
      conversations,
      aiSuccessRate: this.pct(aiHandled, conversations),
      aiConfidenceAvg: Math.round((aiConfidenceAvg._avg.aiConfidenceAvg ?? 0) * 100),
    };
  }

  async getFrtByModule(orgId: string, query: AnalyticsQueryDto) {
    const where = this.buildBaseWhere(orgId, query);

    const tickets = await this.prisma.jiraTicket.findMany({
      where: { ...where, timeResponse: { not: null } },
      select: { module: true, timeRaised: true, timeResponse: true },
    });

    const grouped = new Map<string, number[]>();
    for (const t of tickets) {
      const mod = t.module ?? 'Other';
      const frt = (t.timeResponse!.getTime() - t.timeRaised.getTime()) / 1000;
      if (!grouped.has(mod)) grouped.set(mod, []);
      grouped.get(mod)!.push(frt);
    }

    return Array.from(grouped.entries())
      .map(([module, frtValues]) => ({
        module,
        count: frtValues.length,
        medianFrtSeconds: this.median(frtValues),
      }))
      .sort((a, b) => b.count - a.count);
  }

  private median(values: number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }

  async getRecurringTickets(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 30);
    const rows = await this.prisma.$queryRaw<
      Array<{
        customer_id: string;
        customer_name: string | null;
        issue_category: string | null;
        count: bigint;
      }>
    >`
      SELECT t.customer_id, t.customer_name, t.issue_category, COUNT(*) AS count
      FROM jira_tickets t
      WHERE t.organization_id = ${orgId}::uuid
        AND t.time_raised >= ${since}
        AND t.customer_id IS NOT NULL
      GROUP BY t.customer_id, t.customer_name, t.issue_category
      HAVING COUNT(*) > 1
      ORDER BY count DESC
      LIMIT 20
    `;
    return rows.map((r) => ({
      customerId: r.customer_id,
      customerName: r.customer_name ?? 'Unknown',
      issueCategory: r.issue_category ?? 'Khác',
      count: Number(r.count),
    }));
  }

  async getHourlyVolume(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);
    const [convRows, ticketRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ hour: number; count: bigint }>>`
        SELECT EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour,
               COUNT(*) AS count
        FROM chatwoot_conversations
        WHERE organization_id = ${orgId}::uuid AND created_at >= ${since}
        GROUP BY hour ORDER BY hour
      `,
      this.prisma.$queryRaw<Array<{ hour: number; count: bigint }>>`
        SELECT EXTRACT(HOUR FROM time_raised AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour,
               COUNT(*) AS count
        FROM jira_tickets
        WHERE organization_id = ${orgId}::uuid AND time_raised >= ${since}
        GROUP BY hour ORDER BY hour
      `,
    ]);
    const convMap = new Map(convRows.map((r) => [r.hour, Number(r.count)]));
    const ticketMap = new Map(ticketRows.map((r) => [r.hour, Number(r.count)]));
    return Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      conversationCount: convMap.get(h) ?? 0,
      ticketCount: ticketMap.get(h) ?? 0,
    }));
  }
}
