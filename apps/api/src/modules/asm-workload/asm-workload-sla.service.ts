import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/services/prisma.service';
import { WorkloadQueryDto } from './dto';

export interface SlaPerformanceItem {
  asmId: string;
  asmName: string | null;
  asmEmail: string;
  totalTickets: number;
  /** null = no tickets in window (do not render as 100% compliant). */
  slaComplianceRate: number | null;
  breachedCount: number;
  /** FRT (response-time) compliance over tickets with a stamped frtMet; null = none scored. */
  frtComplianceRate: number | null;
  frtMissedCount: number;
  avgFrtSeconds: number | null;
  pendingTooLong: number;
  escalatedCount: number;
}

@Injectable()
export class AsmWorkloadSlaService {
  constructor(private readonly prisma: PrismaService) {}

  async getSlaPerformance(orgId: string, query: WorkloadQueryDto): Promise<SlaPerformanceItem[]> {
    const dateFilter = this.buildDateFilter(query);
    const ticketWhere: Record<string, any> = { organizationId: orgId, asmId: { not: null } };
    if (dateFilter) ticketWhere['timeRaised'] = dateFilter;

    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

    const [asms, tickets, escalationCountsRaw] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId: orgId, role: { in: ['admin', 'agent'] } },
        select: { id: true, fullName: true, email: true },
      }),
      this.prisma.jiraTicket.findMany({
        where: ticketWhere,
        select: {
          asmId: true,
          status: true,
          slaMet: true,
          frtMet: true,
          pendingAt: true,
          timeRaised: true,
          timeResponse: true,
        },
      }),
      this.prisma.$queryRaw<{ asm_id: string; count: bigint }[]>(
        // Escalations must be constrained to the SAME timeRaised window as totalTickets/breached,
        // otherwise an ASM can show escalatedCount > totalTickets (all-time escalations vs windowed tickets).
        Prisma.sql`
        SELECT jt.asm_id, COUNT(e.id) as count
        FROM escalations e
        JOIN jira_tickets jt ON jt.id = e.ticket_id
        WHERE e.organization_id = ${orgId}::uuid AND jt.asm_id IS NOT NULL
          ${dateFilter?.gte ? Prisma.sql`AND jt.time_raised >= ${dateFilter.gte}` : Prisma.empty}
          ${dateFilter?.lte ? Prisma.sql`AND jt.time_raised <= ${dateFilter.lte}` : Prisma.empty}
        GROUP BY jt.asm_id
      `,
      ),
    ]);

    const escalationByAsm = escalationCountsRaw.reduce<Record<string, number>>((acc, r) => {
      acc[r.asm_id] = Number(r.count);
      return acc;
    }, {});

    const results = asms.map((asm) => {
      const asmTickets = tickets.filter((t) => t.asmId === asm.id);
      const total = asmTickets.length;
      // Historical outcome (slaMet), not the live slaRisk flag — compliance is met/(completed),
      // deterministic and independent of breach-updater cron timing. null when nothing has
      // completed in-window, so a zero-work account is not shown as a perfect performer.
      const breachedCount = asmTickets.filter((t) => t.slaMet === false).length;
      const metCount = asmTickets.filter((t) => t.slaMet === true).length;
      const scored = metCount + breachedCount;
      const complianceRate = scored > 0 ? (metCount / scored) * 100 : null;

      const frtMissedCount = asmTickets.filter((t) => t.frtMet === false).length;
      const frtMetCount = asmTickets.filter((t) => t.frtMet === true).length;
      const frtScored = frtMetCount + frtMissedCount;
      const frtComplianceRate = frtScored > 0 ? (frtMetCount / frtScored) * 100 : null;

      const withFrt = asmTickets.filter((t) => t.timeResponse);
      const avgFrtSeconds =
        withFrt.length > 0
          ? withFrt.reduce(
              (s, t) => s + (t.timeResponse!.getTime() - t.timeRaised.getTime()) / 1000,
              0,
            ) / withFrt.length
          : null;

      const pendingTooLong = asmTickets.filter(
        (t) => t.pendingAt && t.pendingAt < threeDaysAgo && !['done', 'closed'].includes(t.status),
      ).length;

      return {
        asmId: asm.id,
        asmName: asm.fullName,
        asmEmail: asm.email,
        totalTickets: total,
        slaComplianceRate: complianceRate === null ? null : Math.round(complianceRate * 10) / 10,
        breachedCount,
        frtComplianceRate:
          frtComplianceRate === null ? null : Math.round(frtComplianceRate * 10) / 10,
        frtMissedCount,
        avgFrtSeconds: avgFrtSeconds ? Math.round(avgFrtSeconds) : null,
        pendingTooLong,
        escalatedCount: escalationByAsm[asm.id] ?? 0,
      };
    });

    // Sort by compliance desc, pushing null (no-data) ASMs to the bottom instead of the top.
    return results.sort((a, b) => {
      if (a.slaComplianceRate === null) return 1;
      if (b.slaComplianceRate === null) return -1;
      return b.slaComplianceRate - a.slaComplianceRate;
    });
  }

  private buildDateFilter(query: WorkloadQueryDto) {
    if (!query.from && !query.to) return undefined;
    const filter: Record<string, Date> = {};
    if (query.from) filter['gte'] = new Date(query.from);
    if (query.to) filter['lte'] = new Date(query.to);
    return filter;
  }
}
