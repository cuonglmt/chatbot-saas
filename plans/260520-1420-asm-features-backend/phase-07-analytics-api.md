# Phase 07 - Analytics & Aggregation API

**Priority:** P1
**Effort:** 3h
**Status:** pending
**Depends on:** Phase 01-05

## Context Links

- JiraTicket model: `apps/api/prisma/schema.prisma`
- SLA policies: `apps/api/src/modules/sla-policies/sla-policies.service.ts`
- SLA Risk: Phase 04 `apps/api/src/modules/sla-risk/`
- Plan overview: `./plan.md`

## Overview

New module `apps/api/src/modules/analytics/` providing aggregated data endpoints for all charts and KPI cards shown in UI mockups.

## Directory Structure

```
apps/api/src/modules/analytics/
├── analytics.module.ts
├── analytics.controller.ts          (~120 lines)
├── analytics-tickets.service.ts     (~150 lines)  ticket KPI + distribution
├── analytics-sla.service.ts         (~180 lines)  SLA trends, heatmap, compliance
└── dto/
    ├── analytics-query.dto.ts
    ├── analytics-response.dto.ts
    └── index.ts
```

## API Endpoints

Base path: `/analytics`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/analytics/tickets/kpi` | admin, agent, viewer | 6 KPI cards for tickets page |
| GET | `/analytics/tickets/distribution` | admin, agent, viewer | Issue category donut chart data |
| GET | `/analytics/tickets/ai-overview` | admin, agent, viewer | AI handling stats |
| GET | `/analytics/sla/kpi` | admin, agent, viewer | 6 KPI cards for SLA page |
| GET | `/analytics/sla/compliance-trend` | admin, agent, viewer | Daily compliance % over N days |
| GET | `/analytics/sla/by-customer-group` | admin, agent, viewer | SLA stats grouped by tier |
| GET | `/analytics/sla/by-asm` | admin, agent, viewer | SLA stats grouped by ASM |
| GET | `/analytics/sla/top-worst-customers` | admin, agent, viewer | Top 5 worst SLA customers |
| GET | `/analytics/sla/heatmap` | admin, agent, viewer | Hourly compliance heatmap (7x24) |
| GET | `/analytics/sla/frt-by-module` | admin, agent, viewer | Median FRT by module |

## Shared Query DTO

```typescript
export class AnalyticsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) days?: number;  // default 7
  @IsOptional() @IsUUID() asmId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsString() module?: string;
  @IsOptional() @IsIn(['strategic','key','medium','small']) tier?: string;
  @IsOptional() @IsIn(['critical','high','medium','low']) priority?: string;
}
```

## AnalyticsTicketsService

### `getTicketKpi(orgId, query)`

Returns 6 KPI cards:

```typescript
async getTicketKpi(orgId: string, query: AnalyticsQueryDto) {
  const where = this.buildBaseWhere(orgId, query);

  const [total, open, inProgress, waitingCustomer, slaRisk, done] = await Promise.all([
    this.prisma.jiraTicket.count({ where }),
    this.prisma.jiraTicket.count({ where: { ...where, status: 'open' } }),
    this.prisma.jiraTicket.count({ where: { ...where, status: 'in_progress' } }),
    this.prisma.jiraTicket.count({ where: { ...where, status: 'waiting_customer' } }),
    this.prisma.jiraTicket.count({ where: { ...where, slaRisk: { in: ['at_risk','breached'] } } }),
    this.prisma.jiraTicket.count({ where: { ...where, status: { in: ['done','closed'] } } }),
  ]);

  return {
    total,
    open: { count: open, pct: this.pct(open, total) },
    inProgress: { count: inProgress, pct: this.pct(inProgress, total) },
    waitingCustomer: { count: waitingCustomer, pct: this.pct(waitingCustomer, total) },
    slaRisk: { count: slaRisk, pct: this.pct(slaRisk, total) },
    done: { count: done, pct: this.pct(done, total) },
  };
}
```

### `getIssueDistribution(orgId, query)`

Groups by `issueCategory`:

```typescript
async getIssueDistribution(orgId: string, query: AnalyticsQueryDto) {
  const groups = await this.prisma.jiraTicket.groupBy({
    by: ['issueCategory'],
    where: this.buildBaseWhere(orgId, query),
    _count: { id: true },
    orderBy: { _count: { id: 'desc' } },
  });

  return groups.map(g => ({
    category: g.issueCategory || 'Khác',
    count: g._count.id,
  }));
}
```

### `getAiOverview(orgId, query)`

Aggregate from `ChatwootConversation` + `JiraTicket`:

```typescript
async getAiOverview(orgId: string, query: AnalyticsQueryDto) {
  const since = this.getSince(query.days || 7);

  const [aiHandled, conversations, escalated] = await Promise.all([
    this.prisma.chatwootConversation.count({
      where: { organizationId: orgId, aiHandledCount: { gt: 0 }, createdAt: { gte: since } },
    }),
    this.prisma.chatwootConversation.count({
      where: { organizationId: orgId, createdAt: { gte: since } },
    }),
    this.prisma.escalation.count({
      where: { organizationId: orgId, reason: 'ai_low_confidence', createdAt: { gte: since } },
    }),
  ]);

  const aiConfidenceAvg = await this.prisma.chatwootConversation.aggregate({
    where: { organizationId: orgId, aiConfidenceAvg: { not: null }, createdAt: { gte: since } },
    _avg: { aiConfidenceAvg: true },
  });

  return {
    aiHandled,
    aiSuggested: Math.round(conversations * 0.3), // estimate: flagged by AI but handled by agent
    escalated,
    aiConfidenceAvg: Math.round((aiConfidenceAvg._avg.aiConfidenceAvg || 0) * 100),
  };
}
```

## AnalyticsSlaService

### `getSlaKpi(orgId, query)`

Pulls from `SlaTracking` + compares to previous period:

```typescript
async getSlaKpi(orgId: string, query: AnalyticsQueryDto) {
  const days = query.days || 7;
  const since = this.getSince(days);
  const prevSince = this.getSince(days * 2);

  const [current, previous] = await Promise.all([
    this.getSlaMetrics(orgId, since, new Date()),
    this.getSlaMetrics(orgId, prevSince, since),
  ]);

  return {
    totalConversations: { count: current.total, changePct: this.changePct(current.total, previous.total) },
    slaComplianceRate: { pct: current.compliancePct, changePct: this.changePct(current.compliancePct, previous.compliancePct) },
    slaBreached: { count: current.breached, changePct: this.changePct(current.breached, previous.breached) },
    avgFrt: { seconds: current.avgFrt, changePct: this.changePct(current.avgFrt, previous.avgFrt) },
    avgRt: { seconds: current.avgRt, changePct: this.changePct(current.avgRt, previous.avgRt) },
    escalated: { count: current.escalated, changePct: this.changePct(current.escalated, previous.escalated) },
  };
}

private async getSlaMetrics(orgId: string, from: Date, to: Date) {
  const tracking = await this.prisma.slaTracking.findMany({
    where: { organizationId: orgId, createdAt: { gte: from, lt: to } },
    select: { frtStatus: true, rtStatus: true, frtDuration: true, rtDuration: true, escalated: true },
  });

  const total = tracking.length;
  const breached = tracking.filter(t => t.rtStatus === 'breached').length;
  const met = tracking.filter(t => t.rtStatus === 'met').length;
  const compliancePct = total > 0 ? Math.round((met / total) * 100 * 10) / 10 : 0;
  const escalated = tracking.filter(t => t.escalated).length;
  const avgFrt = this.median(tracking.map(t => t.frtDuration).filter(Boolean) as number[]);
  const avgRt = this.median(tracking.map(t => t.rtDuration).filter(Boolean) as number[]);

  return { total, breached, compliancePct, escalated, avgFrt, avgRt };
}
```

### `getComplianceTrend(orgId, query)`

Daily aggregation over N days:

```typescript
async getComplianceTrend(orgId: string, query: AnalyticsQueryDto) {
  const days = query.days || 7;
  const results: Array<{ date: string; compliancePct: number; breachedCount: number }> = [];

  for (let i = days - 1; i >= 0; i--) {
    const dayStart = new Date();
    dayStart.setDate(dayStart.getDate() - i);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setHours(23, 59, 59, 999);

    const metrics = await this.getSlaMetrics(orgId, dayStart, dayEnd);
    results.push({
      date: dayStart.toISOString().split('T')[0],
      compliancePct: metrics.compliancePct,
      breachedCount: metrics.breached,
    });
  }

  return results;
}
```

Note: For performance with many days, use `$queryRaw` with date_trunc grouping. Keep Prisma ORM approach for <30 days.

### `getBySlaCustomerGroup(orgId, query)`

Group by customer tier using JiraTicket + Customer:

```typescript
async getByCustomerGroup(orgId: string, query: AnalyticsQueryDto) {
  // Use groupBy on JiraTicket joined with Customer tier
  const tiers = ['strategic', 'key', 'medium', 'small'];
  const results = await Promise.all(tiers.map(async tier => {
    const since = this.getSince(query.days || 7);

    const [total, breached, escalatedCount] = await Promise.all([
      this.prisma.jiraTicket.count({
        where: { organizationId: orgId, timeRaised: { gte: since },
          customer: { tier } },
      }),
      this.prisma.jiraTicket.count({
        where: { organizationId: orgId, timeRaised: { gte: since },
          customer: { tier }, slaRisk: 'breached' },
      }),
      this.prisma.escalation.count({
        where: { organizationId: orgId, createdAt: { gte: since },
          ticket: { customer: { tier } } },
      }),
    ]);

    const compliancePct = total > 0 ? Math.round(((total - breached) / total) * 1000) / 10 : 100;
    return { tier, total, breached, escalated: escalatedCount, compliancePct };
  }));

  return results;
}
```

### `getSlaHeatmap(orgId, query)`

Hour × DayOfWeek grid (24×7):

```typescript
async getSlaHeatmap(orgId: string, query: AnalyticsQueryDto) {
  // Use $queryRaw for efficiency
  const since = new Date(Date.now() - 28 * 86400000); // last 28 days for meaningful data

  const rows = await this.prisma.$queryRaw<Array<{
    hour: number; dow: number; total: bigint; met: bigint;
  }>>`
    SELECT
      EXTRACT(HOUR FROM created_at)::int AS hour,
      EXTRACT(DOW FROM created_at)::int AS dow,
      COUNT(*) AS total,
      SUM(CASE WHEN rt_status = 'met' THEN 1 ELSE 0 END) AS met
    FROM sla_tracking
    WHERE organization_id = ${orgId}::uuid
      AND created_at >= ${since}
    GROUP BY hour, dow
    ORDER BY dow, hour
  `;

  // Build 7x24 grid
  const grid: number[][] = Array.from({ length: 7 }, () => Array(24).fill(null));
  for (const row of rows) {
    const total = Number(row.total);
    if (total > 0) {
      grid[row.dow][row.hour] = Math.round((Number(row.met) / total) * 100);
    }
  }

  return { grid, days: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], hours: Array.from({length:24},(_,i)=>i) };
}
```

### `getTopWorstCustomers(orgId, query)`

```typescript
async getTopWorstCustomers(orgId: string, query: AnalyticsQueryDto) {
  const since = this.getSince(query.days || 30);

  const customers = await this.prisma.customer.findMany({
    where: { organizationId: orgId, isActive: true },
    include: {
      jiraTickets: {
        where: { timeRaised: { gte: since } },
        select: { status: true, slaRisk: true },
      },
    },
    take: 20,
  });

  return customers
    .map(c => {
      const total = c.jiraTickets.length;
      const breached = c.jiraTickets.filter(t => t.slaRisk === 'breached').length;
      const compliancePct = total > 0 ? Math.round(((total - breached) / total) * 1000) / 10 : 100;
      return { customerId: c.id, customerName: c.name, tier: c.tier, total, breached, compliancePct };
    })
    .filter(c => c.total > 0)
    .sort((a, b) => a.compliancePct - b.compliancePct)
    .slice(0, 5);
}
```

## Module Registration

```typescript
@Module({
  imports: [PrismaModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsTicketsService, AnalyticsSlaService],
  exports: [AnalyticsTicketsService, AnalyticsSlaService],
})
export class AnalyticsModule {}
```

Add `AnalyticsModule` to `app.module.ts`.

## Implementation Steps

1. Create `apps/api/src/modules/analytics/` directory
2. Create `analytics-query.dto.ts` and `analytics-response.dto.ts`
3. Implement `AnalyticsTicketsService` (3 methods, ~150 lines)
4. Implement `AnalyticsSlaService` (5 methods, ~180 lines)
5. Implement `AnalyticsController` (10 endpoints, ~120 lines)
6. Create `analytics.module.ts`
7. Register in `app.module.ts`
8. Run `npx tsc --noEmit`

## Todo

- [ ] Create DTO files
- [ ] Implement `AnalyticsTicketsService`
- [ ] Implement `AnalyticsSlaService` (including `$queryRaw` heatmap)
- [ ] Implement `AnalyticsController`
- [ ] Create `analytics.module.ts`
- [ ] Register in `app.module.ts`
- [ ] TypeScript compiles

## Success Criteria

- All 10 endpoints respond with correct structure
- `GET /analytics/sla/heatmap` returns a 7×24 grid with compliance %
- `GET /analytics/sla/compliance-trend?days=7` returns 7 data points
- `GET /analytics/sla/by-customer-group` returns 4 tier rows
- `GET /analytics/tickets/kpi` returns 6 card values summing correctly

## Performance Notes

- Heatmap uses `$queryRaw` — one query for 28 days of data
- Compliance trend loops N times — acceptable for N≤30, add caching or `$queryRaw` if N>30
- `by-customer-group` uses 3 parallel Prisma count queries per tier — 12 parallel queries total (fast)
- All queries include `organizationId` filter — indexed
