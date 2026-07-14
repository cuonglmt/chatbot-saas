# Phase 2: Backend — New Analytics Endpoints

## Context Links
- Research: [Backend Gap Analysis](./research/researcher-01-backend-gaps.md)
- Phase 1: [DB Schema](./phase-01-backend-db-schema.md)
- Existing controller: `apps/api/src/modules/analytics/analytics.controller.ts`
- Existing services: `apps/api/src/modules/analytics/analytics-tickets.service.ts`, `analytics-sla.service.ts`
- Existing DTO: `apps/api/src/modules/analytics/dto/analytics-query.dto.ts`
- Existing module: `apps/api/src/modules/analytics/analytics.module.ts`
- Scheduler: `apps/api/src/scheduler/ticket-scheduler.service.ts`

## Overview

**Priority:** P1 — blocks Phase 5 and 6
**Effort:** 2h
**Status:** completed

Add missing analytics endpoints grouped into:
1. AI monitoring metrics (provider stats, confidence distribution, takeover trend)
2. Recurring ticket analysis
3. Hourly volume distribution
4. KB usage analytics
5. System health detail
6. CSV export (tickets + SLA)
7. Extend scheduler status

## Key Insights

- All AI stats (takeover, confidence) derivable from `ChatwootConversation` existing fields without `AiRequestLog`. Provider-level stats DO need `AiRequestLog` — but we seed it from `conversation-analyzer.service.ts` going forward. Dashboard shows aggregate counts from conversations for now.
- Hourly volume: use `$queryRaw` with `EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')` for Vietnamese timezone.
- Recurring tickets: `GROUP BY (customer_id, issue_category)` on `jira_tickets` with `HAVING COUNT(*) > 1`.
- KB usage: query `KbQueryLog` + join `knowledge_base` for per-article stats.
- Export: use `fast-csv` (already available or add as dep) — stream response with `Content-Disposition: attachment`. Keep it simple — CSV only.
- System health: ping DB via `$queryRaw SELECT 1`, ioredis `ping`, Bull queue `getJobCounts()`.
- Scheduler status extension: add `lastRunAt`, `lastRunTicketsCreated`, `lastRunErrorCount` to the existing status response — no new endpoint.
- Keep all new ticket/AI endpoints under `analytics.controller.ts`. Add `AnalyticsAiService` as a new file. Add `AnalyticsExportService` as a new file. Add `health/detail` to a new or existing health controller.

## Requirements

### New Endpoints
```
GET /analytics/ai/provider-stats        → { providers: [{name, calls, successRate, avgLatencyMs}] }
GET /analytics/ai/confidence-distribution → { buckets: [{range, count}] }  (0-20,20-40,...,80-100)
GET /analytics/ai/takeover-trend        → [{ date, aiHandled, humanTakeover }]
GET /analytics/tickets/recurring        → [{ customerId, customerName, issueCategory, count, avgIntervalDays }]
GET /analytics/tickets/hourly-volume    → [{ hour, conversationCount, ticketCount }]  (0..23)
GET /analytics/kb/usage                 → { totalQueries, hitRate, topArticles: [{kbId, title, queries, avgScore}] }
GET /health/detail                      → { db, redis, queue, scheduler, uptime }
GET /analytics/export/tickets           → CSV file download
GET /analytics/export/sla               → CSV file download
```

### Extend Existing
```
GET /scheduler/status → add lastRunAt, lastRunTicketsCreated, lastRunErrors
```

## Architecture

```
apps/api/src/modules/analytics/
  analytics-ai.service.ts       ← new, queries AiRequestLog + ChatwootConversation
  analytics-export.service.ts   ← new, CSV generation
  analytics.controller.ts       ← extend: add AI + recurring + hourly + KB + export routes
  analytics.module.ts           ← extend: add new services

apps/api/src/modules/health/    ← new directory (or add to AppController if simpler)
  health.controller.ts          ← new, GET /health/detail

apps/api/src/scheduler/
  ticket-scheduler.service.ts   ← extend: track lastRunAt etc. in memory/DB
```

Keep `AnalyticsAiService` under 200 lines. If close to limit, split confidence-distribution logic to a private helper method.

## Related Code Files

**Modify:**
- `apps/api/src/modules/analytics/analytics.controller.ts`
- `apps/api/src/modules/analytics/analytics.module.ts`
- `apps/api/src/scheduler/ticket-scheduler.service.ts`
- `apps/api/src/app.module.ts` (register HealthModule if new)

**Create:**
- `apps/api/src/modules/analytics/analytics-ai.service.ts`
- `apps/api/src/modules/analytics/analytics-export.service.ts`
- `apps/api/src/modules/health/health.controller.ts`
- `apps/api/src/modules/health/health.module.ts`

**Frontend — extend after:**
- `apps/web/src/lib/api.ts` (add new analyticsApi methods)

## Implementation Steps

### Step 1 — `analytics-ai.service.ts`

Create `apps/api/src/modules/analytics/analytics-ai.service.ts`:

```typescript
@Injectable()
export class AnalyticsAiService {
  constructor(private prisma: PrismaService) {}

  private getSince(days: number) {
    return new Date(Date.now() - days * 86400000);
  }

  async getProviderStats(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);
    const rows = await this.prisma.aiRequestLog.groupBy({
      by: ['provider'],
      where: { organizationId: orgId, createdAt: { gte: since } },
      _count: { id: true },
      _avg: { latencyMs: true },
    });
    // compute successRate per provider via separate count query
    // return array of { provider, calls, avgLatencyMs, successRate }
  }

  async getConfidenceDistribution(orgId: string, query: AnalyticsQueryDto) {
    // buckets: 0-20, 20-40, 40-60, 60-80, 80-100
    // query ChatwootConversation.aiConfidenceAvg grouped into buckets via CASE WHEN in $queryRaw
  }

  async getTakeoverTrend(orgId: string, query: AnalyticsQueryDto) {
    // daily GROUP BY DATE(created_at) on ChatwootConversation
    // fields: aiHandledCount > 0 → aiHandled, humanTakeoverCount > 0 → humanTakeover
  }
}
```

Use `$queryRaw` for confidence distribution bucketing (cleaner than multiple count queries).

### Step 2 — `analytics-export.service.ts`

```typescript
@Injectable()
export class AnalyticsExportService {
  constructor(private prisma: PrismaService) {}

  async exportTicketsCsv(orgId: string, query: AnalyticsQueryDto): Promise<string> {
    // fetch jira_tickets with customer relation
    // return CSV string using manual join or fast-csv
    // columns: id, jiraIssueKey, summary, status, priority, module, issueCategory,
    //          customerName, asmId, timeRaised, slaBreachAt, slaRisk
  }

  async exportSlaCsv(orgId: string, query: AnalyticsQueryDto): Promise<string> {
    // fetch SLA KPI + compliance trend data
    // simple flat CSV: date, compliancePct, breachedCount, avgFrt
  }
}
```

Use Node's built-in array-to-CSV string (no heavy dependency needed):
```typescript
const csv = [headers, ...rows.map(r => Object.values(r))].map(r => r.join(',')).join('\n');
```

### Step 3 — Extend `analytics.controller.ts`

Add routes in three blocks (keep file under 200 lines — split to a second controller file `analytics-extended.controller.ts` if needed):

```typescript
// AI routes
@Get('ai/provider-stats')
async getAiProviderStats(@CurrentOrganization() orgId, @Query() q: AnalyticsQueryDto) {
  return this.aiService.getProviderStats(orgId, q);
}

@Get('ai/confidence-distribution')
async getAiConfidenceDist(@CurrentOrganization() orgId, @Query() q: AnalyticsQueryDto) {
  return this.aiService.getConfidenceDistribution(orgId, q);
}

@Get('ai/takeover-trend')
async getAiTakeoverTrend(@CurrentOrganization() orgId, @Query() q: AnalyticsQueryDto) {
  return this.aiService.getTakeoverTrend(orgId, q);
}

// Ticket extended routes
@Get('tickets/recurring')
async getRecurringTickets(@CurrentOrganization() orgId, @Query() q: AnalyticsQueryDto) {
  return this.ticketsService.getRecurringTickets(orgId, q);
}

@Get('tickets/hourly-volume')
async getHourlyVolume(@CurrentOrganization() orgId, @Query() q: AnalyticsQueryDto) {
  return this.ticketsService.getHourlyVolume(orgId, q);
}

// KB usage
@Get('kb/usage')
async getKbUsage(@CurrentOrganization() orgId, @Query() q: AnalyticsQueryDto) {
  return this.aiService.getKbUsage(orgId, q); // or separate KbAnalyticsService
}

// Export — stream CSV
@Get('export/tickets')
async exportTickets(@CurrentOrganization() orgId, @Query() q, @Res() res: Response) {
  const csv = await this.exportService.exportTicketsCsv(orgId, q);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="tickets.csv"');
  res.send(csv);
}

@Get('export/sla')
async exportSla(@CurrentOrganization() orgId, @Query() q, @Res() res: Response) {
  const csv = await this.exportService.exportSlaCsv(orgId, q);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="sla-report.csv"');
  res.send(csv);
}
```

If `analytics.controller.ts` exceeds 200 lines, split AI + export routes into `analytics-extended.controller.ts` in the same module.

### Step 4 — Add `getRecurringTickets` + `getHourlyVolume` to `AnalyticsTicketsService`

```typescript
// In analytics-tickets.service.ts
async getRecurringTickets(orgId: string, query: AnalyticsQueryDto) {
  const since = this.getSince(query.days ?? 30);
  const rows = await this.prisma.$queryRaw<Array<{
    customer_id: string; customer_name: string | null;
    issue_category: string | null; count: bigint;
  }>>`
    SELECT t.customer_id, c.name AS customer_name, t.issue_category, COUNT(*) AS count
    FROM jira_tickets t
    LEFT JOIN customers c ON c.id = t.customer_id
    WHERE t.organization_id = ${orgId}::uuid
      AND t.time_raised >= ${since}
      AND t.customer_id IS NOT NULL
    GROUP BY t.customer_id, c.name, t.issue_category
    HAVING COUNT(*) > 1
    ORDER BY count DESC
    LIMIT 20
  `;
  return rows.map(r => ({
    customerId: r.customer_id,
    customerName: r.customer_name ?? 'Unknown',
    issueCategory: r.issue_category ?? 'Khác',
    count: Number(r.count),
  }));
}

async getHourlyVolume(orgId: string, query: AnalyticsQueryDto) {
  const since = this.getSince(query.days ?? 7);
  // two separate $queryRaw for conversations and tickets, merge by hour
}
```

### Step 5 — `health.controller.ts`

Create `apps/api/src/modules/health/` with a minimal controller:

```typescript
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService) {}

  @Get('detail')
  async getDetail() {
    const [dbOk, dbLatency] = await this.pingDb();
    return {
      uptime: process.uptime(),
      db: { ok: dbOk, latencyMs: dbLatency },
      // redis and queue stats added if RedisModule is available
    };
  }

  private async pingDb(): Promise<[boolean, number]> {
    const start = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return [true, Date.now() - start];
    } catch {
      return [false, -1];
    }
  }
}
```

Keep simple — no Redis import if it requires a new module dep. Check `apps/api/src/app.module.ts` for existing Redis/Bull imports before adding.

### Step 6 — Extend Scheduler Status

In `apps/api/src/scheduler/ticket-scheduler.service.ts`, add private instance variables:
```typescript
private lastRunAt: Date | null = null;
private lastRunTicketsCreated = 0;
private lastRunErrors = 0;
```

Update `getStatus()` to include them in the response. Update the cron method to set these after each run.

### Step 7 — Update `analytics.module.ts`

```typescript
@Module({
  imports: [PrismaModule],
  controllers: [AnalyticsController],  // add AnalyticsExtendedController if split
  providers: [AnalyticsTicketsService, AnalyticsSlaService, AnalyticsAiService, AnalyticsExportService],
  exports: [AnalyticsTicketsService, AnalyticsSlaService, AnalyticsAiService],
})
export class AnalyticsModule {}
```

### Step 8 — Extend `apps/web/src/lib/api.ts`

Add to `analyticsApi`:
```typescript
aiProviderStats: (q: AnalyticsQuery = {}) =>
  apiRequest<Array<Record<string, unknown>>>("/api/v1/analytics/ai/provider-stats", { query: q }),
aiConfidenceDist: (q: AnalyticsQuery = {}) =>
  apiRequest<Array<{ range: string; count: number }>>("/api/v1/analytics/ai/confidence-distribution", { query: q }),
aiTakeoverTrend: (q: AnalyticsQuery = {}) =>
  apiRequest<Array<{ date: string; aiHandled: number; humanTakeover: number }>>("/api/v1/analytics/ai/takeover-trend", { query: q }),
recurringTickets: (q: AnalyticsQuery = {}) =>
  apiRequest<Array<Record<string, unknown>>>("/api/v1/analytics/tickets/recurring", { query: q }),
hourlyVolume: (q: AnalyticsQuery = {}) =>
  apiRequest<Array<{ hour: number; conversationCount: number; ticketCount: number }>>("/api/v1/analytics/tickets/hourly-volume", { query: q }),
kbUsage: (q: AnalyticsQuery = {}) =>
  apiRequest<Record<string, unknown>>("/api/v1/analytics/kb/usage", { query: q }),
```

Add separate `exportApi`:
```typescript
export const exportApi = {
  ticketsCsvUrl: (q: AnalyticsQuery = {}) => {
    const params = new URLSearchParams(q as Record<string, string>);
    return `/api/v1/analytics/export/tickets?${params}`;
  },
  slaCsvUrl: (q: AnalyticsQuery = {}) => {
    const params = new URLSearchParams(q as Record<string, string>);
    return `/api/v1/analytics/export/sla?${params}`;
  },
};
```

## Todo List

- [ ] Create `analytics-ai.service.ts` (provider stats, confidence dist, takeover trend, kb usage)
- [ ] Create `analytics-export.service.ts` (CSV tickets + SLA)
- [ ] Add `getRecurringTickets` + `getHourlyVolume` to `analytics-tickets.service.ts`
- [ ] Extend `analytics.controller.ts` with AI, recurring, hourly, KB, export routes
- [ ] Split to `analytics-extended.controller.ts` if controller exceeds 200 lines
- [ ] Update `analytics.module.ts` to register new services
- [ ] Create `health.controller.ts` + `health.module.ts`
- [ ] Register `HealthModule` in `app.module.ts` (if new)
- [ ] Extend `ticket-scheduler.service.ts` status response
- [ ] Extend `apps/web/src/lib/api.ts` with new analyticsApi methods + exportApi
- [ ] Run `npx tsc --noEmit` from `apps/api/` — 0 errors

## Success Criteria

- All 9 new GET endpoints return 200 with valid JSON for a logged-in user
- Export endpoints return `Content-Type: text/csv` with non-empty body
- `npx tsc --noEmit` passes in `apps/api/`
- No existing endpoints broken (run existing test suite)

## Risk Assessment

- `$queryRaw` with typed generics can cause TypeScript errors if BigInt not handled — convert all BigInt via `Number()`
- If `fast-csv` not installed, use manual CSV string join (simpler, no dep)
- `analytics.controller.ts` will exceed 200 lines — plan for split from the start

## Security Considerations

- Export endpoints: verify `@CurrentOrganization()` decorator filters data to org scope (already pattern-standard)
- CSV export — no PII beyond what existing ticket list exposes
- `@Res()` on export routes bypasses NestJS response interceptors — `@Roles` guard still applies via `@UseGuards`

## Next Steps

- Phase 5 frontend sections consume: `aiTakeoverTrend`, `recurringTickets`, `hourlyVolume`, `kbUsage`
- Phase 6 AI Monitoring page consumes: `aiProviderStats`, `aiConfidenceDist`, `aiTakeoverTrend`
- Phase 6 Reports/Export page consumes: `exportApi`
