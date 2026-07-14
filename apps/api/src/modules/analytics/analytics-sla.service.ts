import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/services/prisma.service';
import { AnalyticsQueryDto } from './dto';

@Injectable()
export class AnalyticsSlaService {
  constructor(private prisma: PrismaService) {}

  private getSince(days: number): Date {
    return new Date(Date.now() - days * 86400000);
  }

  private changePct(current: number | null, previous: number | null): number {
    // "No data" on either side has no meaningful delta.
    if (current == null || previous == null) return 0;
    if (previous === 0) return current > 0 ? 100 : 0;
    return Math.round(((current - previous) / previous) * 1000) / 10;
  }

  private median(values: number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }

  private async getSlaMetrics(orgId: string, from: Date, to: Date, asmId?: string, tier?: string) {
    const ticketWhere: Prisma.JiraTicketWhereInput = {
      organizationId: orgId,
      timeRaised: { gte: from, lt: to },
    };
    if (asmId) ticketWhere.asmId = asmId;
    if (tier) ticketWhere.customer = { tier };

    // SLA outcome + durations from JiraTicket — the single source of truth. slaMet is stamped
    // once at completion (deterministic), so compliance no longer depends on the empty
    // sla_tracking table or the timing-dependent live slaRisk flag.
    const tickets = await this.prisma.jiraTicket.findMany({
      where: ticketWhere,
      select: {
        slaMet: true,
        frtMet: true,
        conversationId: true,
        timeRaised: true,
        timeResponse: true,
        timeCompleted: true,
      },
    });

    // Count conversations from chatwoot_conversations (actual source of truth). When scoped by
    // asm/tier, restrict to the conversations behind the in-scope tickets.
    const conversationFilter =
      asmId || tier
        ? tickets.map((t) => t.conversationId).filter((id): id is string => id !== null)
        : undefined;
    const convWhere: Prisma.ChatwootConversationWhereInput = {
      organizationId: orgId,
      createdAt: { gte: from, lt: to },
      ...(conversationFilter ? { id: { in: conversationFilter } } : {}),
    };
    const totalConversations = await this.prisma.chatwootConversation.count({ where: convWhere });

    // Compliance is measured over COMPLETED tickets (those with a stamped outcome). Open tickets
    // are "in progress", not yet a historical met/breached result.
    const scored = tickets.filter((t) => t.slaMet !== null);
    const slaTotal = scored.length;
    const met = scored.filter((t) => t.slaMet === true).length;
    const breached = scored.filter((t) => t.slaMet === false).length;
    const compliancePct = slaTotal > 0 ? Math.round((met / slaTotal) * 1000) / 10 : null;

    // FRT (response-time) compliance — same shape as RT: scored once frtMet is stamped
    // (at response or at close-without-response), null when nothing is scored yet.
    const frtScored = tickets.filter((t) => t.frtMet !== null);
    const frtMetCount = frtScored.filter((t) => t.frtMet === true).length;
    const frtMissed = frtScored.filter((t) => t.frtMet === false).length;
    const frtCompliancePct =
      frtScored.length > 0 ? Math.round((frtMetCount / frtScored.length) * 1000) / 10 : null;

    // FRT / RT (seconds) from the real milestone timestamps.
    const frtSecs = tickets
      .filter((t) => t.timeResponse)
      .map((t) => (t.timeResponse!.getTime() - t.timeRaised.getTime()) / 1000);
    const rtSecs = tickets
      .filter((t) => t.timeCompleted)
      .map((t) => (t.timeCompleted!.getTime() - t.timeRaised.getTime()) / 1000);
    const avgFrt = this.median(frtSecs);
    const avgRt = this.median(rtSecs);

    const escalated = await this.prisma.escalation.count({
      where: {
        organizationId: orgId,
        createdAt: { gte: from, lt: to },
        ...(asmId ? { ticket: { asmId } } : {}),
        ...(tier ? { ticket: { customer: { tier } } } : {}),
      },
    });

    return {
      totalConversations,
      slaTotal,
      breached,
      compliancePct,
      frtCompliancePct,
      frtMissed,
      escalated,
      avgFrt,
      avgRt,
    };
  }

  async getSlaKpi(orgId: string, query: AnalyticsQueryDto) {
    const days = query.days ?? 7;
    const now = new Date();
    const since = this.getSince(days);
    const prevSince = this.getSince(days * 2);

    const [current, previous] = await Promise.all([
      this.getSlaMetrics(orgId, since, now, query.asmId, query.tier),
      this.getSlaMetrics(orgId, prevSince, since, query.asmId, query.tier),
    ]);

    return {
      totalConversations: {
        count: current.totalConversations,
        changePct: this.changePct(current.totalConversations, previous.totalConversations),
      },
      slaComplianceRate: {
        pct: current.compliancePct,
        changePct: this.changePct(current.compliancePct, previous.compliancePct),
      },
      frtComplianceRate: {
        pct: current.frtCompliancePct,
        changePct: this.changePct(current.frtCompliancePct, previous.frtCompliancePct),
      },
      frtMissed: {
        count: current.frtMissed,
        changePct: this.changePct(current.frtMissed, previous.frtMissed),
      },
      slaBreached: {
        count: current.breached,
        changePct: this.changePct(current.breached, previous.breached),
      },
      avgFrt: {
        seconds: current.avgFrt,
        changePct: this.changePct(current.avgFrt, previous.avgFrt),
      },
      avgRt: { seconds: current.avgRt, changePct: this.changePct(current.avgRt, previous.avgRt) },
      escalated: {
        count: current.escalated,
        changePct: this.changePct(current.escalated, previous.escalated),
      },
    };
  }

  async getComplianceTrend(orgId: string, query: AnalyticsQueryDto) {
    const days = query.days ?? 7;
    const since = this.getSince(days);

    const rows = await this.prisma.$queryRaw<
      Array<{
        day: string;
        total: bigint;
        met: bigint;
        breached: bigint;
      }>
    >`
      SELECT
        DATE(time_raised) AS day,
        COUNT(*) FILTER (WHERE sla_met IS NOT NULL) AS total,
        COUNT(*) FILTER (WHERE sla_met = true) AS met,
        COUNT(*) FILTER (WHERE sla_met = false) AS breached
      FROM jira_tickets
      WHERE organization_id = ${orgId}::uuid
        AND time_raised >= ${since}
      GROUP BY DATE(time_raised)
      ORDER BY day
    `;

    return rows.map((r) => ({
      date: String(r.day).split('T')[0],
      // null (not 0) on days with no completed tickets — 0% would read as "all breached".
      compliancePct:
        Number(r.total) > 0 ? Math.round((Number(r.met) / Number(r.total)) * 1000) / 10 : null,
      breachedCount: Number(r.breached),
    }));
  }

  async getByCustomerGroup(orgId: string, query: AnalyticsQueryDto) {
    const tiers = ['strategic', 'key', 'medium', 'small'];
    const since = this.getSince(query.days ?? 7);

    const results = await Promise.all(
      tiers.map(async (tier) => {
        const tierFilter = {
          organizationId: orgId,
          timeRaised: { gte: since },
          customer: { tier },
        };

        const [total, met, breached, escalatedCount] = await Promise.all([
          this.prisma.jiraTicket.count({ where: tierFilter }),
          this.prisma.jiraTicket.count({ where: { ...tierFilter, slaMet: true } }),
          this.prisma.jiraTicket.count({ where: { ...tierFilter, slaMet: false } }),
          this.prisma.escalation.count({
            where: {
              organizationId: orgId,
              createdAt: { gte: since },
              ticket: { customer: { tier } },
            },
          }),
        ]);

        // Compliance over COMPLETED tickets (met/(met+breached)); null when nothing has completed
        // in-window, so "no data" is not painted as perfect compliance.
        const scored = met + breached;
        const compliancePct = scored > 0 ? Math.round((met / scored) * 1000) / 10 : null;
        return { tier, total, breached, escalated: escalatedCount, compliancePct };
      }),
    );

    return results;
  }

  async getByAsm(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);

    const asmGroups = await this.prisma.jiraTicket.groupBy({
      by: ['asmId'],
      where: { organizationId: orgId, timeRaised: { gte: since }, asmId: { not: null } },
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
    });

    const results = await Promise.all(
      asmGroups.map(async (g) => {
        if (!g.asmId) return null;

        const ticketScope = { organizationId: orgId, asmId: g.asmId, timeRaised: { gte: since } };
        const [user, met, breached, frtMetCount, frtMissed, escalated] = await Promise.all([
          this.prisma.user.findUnique({ where: { id: g.asmId }, select: { fullName: true } }),
          this.prisma.jiraTicket.count({ where: { ...ticketScope, slaMet: true } }),
          this.prisma.jiraTicket.count({ where: { ...ticketScope, slaMet: false } }),
          this.prisma.jiraTicket.count({ where: { ...ticketScope, frtMet: true } }),
          this.prisma.jiraTicket.count({ where: { ...ticketScope, frtMet: false } }),
          this.prisma.escalation.count({
            where: { organizationId: orgId, createdAt: { gte: since }, ticket: { asmId: g.asmId } },
          }),
        ]);

        const total = g._count.id;
        // Compliance over COMPLETED tickets; null when nothing completed in-window.
        const scored = met + breached;
        const compliancePct = scored > 0 ? Math.round((met / scored) * 1000) / 10 : null;
        const frtScored = frtMetCount + frtMissed;
        const frtCompliancePct =
          frtScored > 0 ? Math.round((frtMetCount / frtScored) * 1000) / 10 : null;

        return {
          asmId: g.asmId,
          asmName: user?.fullName ?? 'Unknown',
          total,
          breached,
          frtMissed,
          escalated,
          compliancePct,
          frtCompliancePct,
        };
      }),
    );

    return results.filter(Boolean);
  }

  async getTopWorstCustomers(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 30);

    const rows = await this.prisma.$queryRaw<
      Array<{
        customer_id: string;
        customer_name: string;
        tier: string;
        total: bigint;
        breached: bigint;
        compliance_pct: number | null;
      }>
    >`
      SELECT c.id AS customer_id, c.name AS customer_name, c.tier,
        COUNT(t.id) AS total,
        COUNT(*) FILTER (WHERE t.sla_met = false) AS breached,
        CASE WHEN COUNT(*) FILTER (WHERE t.sla_met IS NOT NULL) > 0
          THEN ROUND(COUNT(*) FILTER (WHERE t.sla_met = true)::numeric
               / COUNT(*) FILTER (WHERE t.sla_met IS NOT NULL)::numeric * 100, 1)
          ELSE NULL END AS compliance_pct
      FROM customers c
      JOIN jira_tickets t ON t.customer_id = c.id
      WHERE c.organization_id = ${orgId}::uuid
        AND c.is_active = true
        AND t.time_raised >= ${since}
      GROUP BY c.id, c.name, c.tier
      HAVING COUNT(t.id) > 0
      ORDER BY compliance_pct ASC NULLS LAST
      LIMIT 5
    `;

    return rows.map((r) => ({
      customerId: r.customer_id,
      customerName: r.customer_name,
      tier: r.tier,
      total: Number(r.total),
      breached: Number(r.breached),
      compliancePct: r.compliance_pct == null ? null : Number(r.compliance_pct),
    }));
  }

  async getSlaHeatmap(orgId: string) {
    const since = new Date(Date.now() - 28 * 86400000);

    const rows = await this.prisma.$queryRaw<
      Array<{
        hour: number;
        dow: number;
        total: bigint;
        met: bigint;
      }>
    >`
      SELECT
        EXTRACT(HOUR FROM time_raised)::int AS hour,
        EXTRACT(DOW FROM time_raised)::int AS dow,
        COUNT(*) FILTER (WHERE sla_met IS NOT NULL) AS total,
        COUNT(*) FILTER (WHERE sla_met = true) AS met
      FROM jira_tickets
      WHERE organization_id = ${orgId}::uuid
        AND time_raised >= ${since}
      GROUP BY hour, dow
      ORDER BY dow, hour
    `;

    const grid: (number | null)[][] = Array.from({ length: 7 }, () => Array(24).fill(null));
    for (const row of rows) {
      const total = Number(row.total);
      if (total > 0) {
        grid[row.dow][row.hour] = Math.round((Number(row.met) / total) * 100);
      }
    }

    return {
      grid,
      days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      hours: Array.from({ length: 24 }, (_, i) => i),
    };
  }
}
