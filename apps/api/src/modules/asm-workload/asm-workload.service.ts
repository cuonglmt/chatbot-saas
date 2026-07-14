import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { WorkloadQueryDto } from './dto';

export interface AsmWorkloadItem {
  asmId: string;
  asmName: string | null;
  asmEmail: string;
  totalTickets: number;
  openTickets: number;
  inProgressTickets: number;
  waitingCustomer: number;
  done: number;
  managedCustomers: number;
}

@Injectable()
export class AsmWorkloadService {
  constructor(private readonly prisma: PrismaService) {}

  buildDateFilter(query: WorkloadQueryDto) {
    if (!query.from && !query.to) return undefined;
    const filter: Record<string, Date> = {};
    if (query.from) filter['gte'] = new Date(query.from);
    if (query.to) filter['lte'] = new Date(query.to);
    return filter;
  }

  async getWorkloadBalance(orgId: string, query: WorkloadQueryDto): Promise<AsmWorkloadItem[]> {
    const dateFilter = this.buildDateFilter(query);
    const ticketWhere: Record<string, any> = { organizationId: orgId, asmId: { not: null } };
    if (dateFilter) ticketWhere['timeRaised'] = dateFilter;
    if (query.asmId) ticketWhere['asmId'] = query.asmId;

    const [asms, tickets, customers] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          organizationId: orgId,
          role: { in: ['admin', 'agent'] },
          ...(query.asmId ? { id: query.asmId } : {}),
        },
        select: { id: true, fullName: true, email: true },
      }),
      this.prisma.jiraTicket.findMany({
        where: ticketWhere,
        select: { asmId: true, status: true },
      }),
      this.prisma.customer.findMany({
        where: { organizationId: orgId, asmId: { not: null } },
        select: { asmId: true },
      }),
    ]);

    const customerCountByAsm = customers.reduce<Record<string, number>>((acc, c) => {
      if (c.asmId) acc[c.asmId] = (acc[c.asmId] ?? 0) + 1;
      return acc;
    }, {});

    return asms.map((asm) => {
      const asmTickets = tickets.filter((t) => t.asmId === asm.id);
      return {
        asmId: asm.id,
        asmName: asm.fullName,
        asmEmail: asm.email,
        totalTickets: asmTickets.length,
        openTickets: asmTickets.filter((t) => t.status === 'to_do').length,
        inProgressTickets: asmTickets.filter((t) => t.status === 'in_progress').length,
        waitingCustomer: asmTickets.filter((t) => t.status === 'on_hold').length,
        done: asmTickets.filter((t) => ['done', 'closed'].includes(t.status)).length,
        managedCustomers: customerCountByAsm[asm.id] ?? 0,
      };
    });
  }

  async getAsmDetail(asmId: string, orgId: string, query: WorkloadQueryDto) {
    const asm = await this.prisma.user.findFirst({
      where: { id: asmId, organizationId: orgId },
      select: { id: true, fullName: true, email: true },
    });
    if (!asm) throw new NotFoundException('ASM not found');

    const dateFilter = this.buildDateFilter(query);
    const ticketWhere: Record<string, any> = { organizationId: orgId, asmId };
    if (dateFilter) ticketWhere['timeRaised'] = dateFilter;

    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

    const [tickets, customers, escalationCount, pendingTooLong] = await Promise.all([
      this.prisma.jiraTicket.findMany({
        where: ticketWhere,
        select: {
          id: true,
          status: true,
          slaRisk: true,
          pendingAt: true,
          timeRaised: true,
          timeResponse: true,
          timeCompleted: true,
        },
      }),
      this.prisma.customer.findMany({
        where: { organizationId: orgId, asmId },
        select: {
          id: true,
          name: true,
          tier: true,
          jiraTickets: {
            where: dateFilter ? { timeRaised: dateFilter } : {},
            select: { status: true, slaRisk: true },
          },
        },
      }),
      this.prisma.escalation.count({ where: { organizationId: orgId, ticket: { asmId } } }),
      this.prisma.jiraTicket.count({
        where: {
          ...ticketWhere,
          pendingAt: { lt: threeDaysAgo },
          status: { notIn: ['done', 'closed'] },
        },
      }),
    ]);

    const total = tickets.length;
    const breachedCount = tickets.filter((t) => t.slaRisk === 'breached').length;
    const slaComplianceRate = total > 0 ? ((total - breachedCount) / total) * 100 : 100;

    const completedWithFrt = tickets.filter((t) => t.timeResponse);
    const avgFrtSeconds =
      completedWithFrt.length > 0
        ? completedWithFrt.reduce(
            (s, t) => s + (t.timeResponse!.getTime() - t.timeRaised.getTime()) / 1000,
            0,
          ) / completedWithFrt.length
        : null;

    const completedWithRt = tickets.filter((t) => t.timeCompleted);
    const avgRtSeconds =
      completedWithRt.length > 0
        ? completedWithRt.reduce(
            (s, t) => s + (t.timeCompleted!.getTime() - t.timeRaised.getTime()) / 1000,
            0,
          ) / completedWithRt.length
        : null;

    return {
      asm: { id: asm.id, name: asm.fullName, email: asm.email },
      tickets: {
        total,
        open: tickets.filter((t) => t.status === 'to_do').length,
        inProgress: tickets.filter((t) => t.status === 'in_progress').length,
        waitingCustomer: tickets.filter((t) => t.status === 'on_hold').length,
        done: tickets.filter((t) => ['done', 'closed'].includes(t.status)).length,
      },
      slaComplianceRate: Math.round(slaComplianceRate * 10) / 10,
      breachedCount,
      avgFrtSeconds: avgFrtSeconds ? Math.round(avgFrtSeconds) : null,
      avgRtSeconds: avgRtSeconds ? Math.round(avgRtSeconds) : null,
      pendingBuckets: this.computePendingBuckets(tickets),
      pendingTooLong,
      escalationCount,
      managedCustomers: customers.map((c) => ({
        id: c.id,
        name: c.name,
        tier: c.tier,
        totalTickets: c.jiraTickets.length,
        breachedTickets: c.jiraTickets.filter((t) => t.slaRisk === 'breached').length,
      })),
    };
  }

  private computePendingBuckets(tickets: { pendingAt: Date | null; status: string }[]) {
    const buckets: Record<string, number> = {
      '>3d': 0,
      '2-3d': 0,
      '1-2d': 0,
      '12-24h': 0,
      fresh: 0,
    };
    for (const t of tickets) {
      if (!t.pendingAt || ['done', 'closed'].includes(t.status)) continue;
      const h = (Date.now() - t.pendingAt.getTime()) / 3600000;
      if (h >= 72) buckets['>3d']++;
      else if (h >= 48) buckets['2-3d']++;
      else if (h >= 24) buckets['1-2d']++;
      else if (h >= 12) buckets['12-24h']++;
      else buckets['fresh']++;
    }
    return buckets;
  }

  async getAsmTickets(asmId: string, orgId: string, query: WorkloadQueryDto) {
    const asm = await this.prisma.user.findFirst({ where: { id: asmId, organizationId: orgId } });
    if (!asm) throw new NotFoundException('ASM not found');

    const dateFilter = this.buildDateFilter(query);
    const ticketWhere: Record<string, any> = { organizationId: orgId, asmId };
    if (dateFilter) ticketWhere['timeRaised'] = dateFilter;

    const tickets = await this.prisma.jiraTicket.findMany({
      where: ticketWhere,
      include: { customer: { select: { name: true, tier: true } } },
      orderBy: [{ slaBreachAt: 'asc' }, { timeRaised: 'asc' }],
    });

    return tickets.map((t) => ({
      id: t.id,
      jiraIssueKey: t.jiraIssueKey,
      summary: t.summary,
      status: t.status,
      slaRisk: t.slaRisk,
      slaBreachAt: t.slaBreachAt,
      timeRaised: t.timeRaised,
      customerName: t.customerName,
      customerTier: t.customer?.tier ?? null,
    }));
  }
}
