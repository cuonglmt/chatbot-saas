import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AnalyticsQueryDto } from './dto';

@Injectable()
export class AnalyticsExportService {
  constructor(private prisma: PrismaService) {}

  private getSince(days: number): Date {
    return new Date(Date.now() - days * 86400000);
  }

  async exportTicketsCsv(orgId: string, query: AnalyticsQueryDto): Promise<string> {
    const since = this.getSince(query.days ?? 30);
    const tickets = await this.prisma.jiraTicket.findMany({
      where: { organizationId: orgId, timeRaised: { gte: since } },
      select: {
        jiraIssueKey: true,
        summary: true,
        status: true,
        priority: true,
        module: true,
        issueCategory: true,
        customerName: true,
        timeRaised: true,
        slaRisk: true,
        slaBreachAt: true,
        frtMet: true,
        frtDeadline: true,
      },
      orderBy: { timeRaised: 'desc' },
      take: 5000,
    });

    const headers = [
      'Jira Key',
      'Summary',
      'Status',
      'Priority',
      'Module',
      'Category',
      'Customer',
      'Time Raised',
      'SLA Risk',
      'SLA Breach At',
      'FRT Met',
      'FRT Deadline',
    ];
    const escape = (v: unknown) => {
      let s = String(v ?? '');
      // Prevent CSV formula injection
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };
    const rows = tickets.map((t) =>
      [
        t.jiraIssueKey,
        t.summary,
        t.status,
        t.priority,
        t.module ?? '',
        t.issueCategory ?? '',
        t.customerName,
        t.timeRaised?.toISOString() ?? '',
        t.slaRisk ?? '',
        t.slaBreachAt?.toISOString() ?? '',
        t.frtMet === null ? '' : String(t.frtMet),
        t.frtDeadline?.toISOString() ?? '',
      ]
        .map(escape)
        .join(','),
    );

    return [headers.join(','), ...rows].join('\n');
  }

  async exportSlaCsv(orgId: string, query: AnalyticsQueryDto): Promise<string> {
    const since = this.getSince(query.days ?? 30);
    const rows = await this.prisma.$queryRaw<
      Array<{ date: string; total: bigint; breached: bigint; compliance_pct: number }>
    >`
      SELECT
        TO_CHAR(time_raised AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS date,
        COUNT(*) AS total,
        SUM(CASE WHEN sla_risk = 'breached' THEN 1 ELSE 0 END) AS breached,
        CASE WHEN COUNT(*) > 0
          THEN ROUND((1 - SUM(CASE WHEN sla_risk = 'breached' THEN 1 ELSE 0 END)::numeric / COUNT(*)::numeric) * 100, 1)
          ELSE 100
        END AS compliance_pct
      FROM jira_tickets
      WHERE organization_id = ${orgId}::uuid
        AND time_raised >= ${since}
      GROUP BY date
      ORDER BY date
    `;

    const headers = ['Date', 'Total Tickets', 'Breached', 'Compliance %'];
    const csvRows = rows.map((r) =>
      [r.date, Number(r.total), Number(r.breached), r.compliance_pct].join(','),
    );
    return [headers.join(','), ...csvRows].join('\n');
  }
}
