# Phase 2: Dashboard Rewrite

## Overview
- **Priority:** P1
- **Effort:** ~3h
- **Status:** completed
- **Depends on:** Phase 1

## Context Links
- Current: `apps/web/src/routes/_authenticated/dashboard.tsx` (468 lines - must split)
- Screenshot 2 & 3: "Tong quan van hanh" - 6-section 3-column grid
- API: `/api/v1/analytics/sla/*`, `/api/v1/analytics/tickets/*`, `/api/v1/sla-risk/*`, `/api/v1/asm-workload/*`

## Architecture

Route file stays under 200 lines by delegating to section components.

```
apps/web/src/routes/_authenticated/dashboard.tsx       (~120 lines, layout + data fetching)
apps/web/src/components/dashboard/
  sla-section.tsx          (~150 lines)  - SLA dashboard section
  ticket-section.tsx       (~150 lines)  - Ticket management section
  workload-section.tsx     (~150 lines)  - Workload monitoring section
  ai-section.tsx           (~130 lines)  - AI monitoring section
  kb-section.tsx           (~100 lines)  - Knowledge base section
  executive-section.tsx    (~130 lines)  - Executive overview section
  kpi-card.tsx             (~50 lines)   - Shared KPI card with delta badge
```

## KPI Cards (6) - top row

Data source: parallel calls to `analyticsApi.slaKpi()` and `analyticsApi.ticketKpi()`

| Label | Value | Source |
|-------|-------|--------|
| Tong cuoc hoi thoai | slaKpi.totalConversations.count | +changePct% |
| Tong ticket | ticketKpi.total | static (no prev period) |
| SLA dat | slaKpi.slaComplianceRate.pct% | +changePct% |
| Ticket tre SLA | slaKpi.slaBreached.count | +changePct% |
| Ticket pending qua lau | slaRiskCounts.pendingTooLong | from slaRiskApi.counts() |
| AI response rate | aiOverview.aiResponseRate% | from analyticsApi.aiOverview() |

KPI card shape: icon + label + big number + colored delta badge (green=positive, red=negative).
Note: "Ticket tre SLA" and "Ticket pending qua lau" are negative metrics - invert delta color logic.

## Section 1: SLA Dashboard (`sla-section.tsx`)

```
Card: "SLA DASHBOARD"
Row 1: 4 mini-stats (FRT Avg, Avg Response Time, Resolution Time Avg, SLA Breach Rate)
Row 2 (grid 2-col):
  - Left: LineChart - SLA compliance % trend (7 days) - data from analyticsApi.complianceTrend({days:7})
  - Right: Horizontal BarChart - SLA by top 5 customers - data from analyticsApi.topWorstCustomers({days:7})
```

Recharts for LineChart: `<Line type="monotone" dataKey="compliancePct" stroke="var(--chart-1)"/>`

## Section 2: Ticket Management (`ticket-section.tsx`)

```
Card: "TICKET MANAGEMENT"
Row 1 (grid 2-col):
  - Donut: ticket by status (open/inProgress/waitingCustomer/done) - ticketKpi
  - Donut: ticket by priority (from ticketDistribution - use category as proxy)
Row 2: "Ticket pending qua lau" table
  - data from slaRiskApi.pendingAging()
  - 4 rows: >24h, >2 days, >5 days, >7 days with counts and color-coded badges
```

## Section 3: Workload Monitoring (`workload-section.tsx`)

```
Card: "WORKLOAD MONITORING"
Row 1: ASM workload table
  - Columns: ASM name, Open, In Progress, Total, Workload bar (% of max)
  - data from asmWorkloadApi.balance({days:7})
  - Progress bar width = (total / max_total) * 100
Row 2: (2-col grid)
  - Top customers by ticket volume (horizontal bar) - from analyticsApi.topWorstCustomers
  - FRT by module horizontal bar - from analyticsApi.frtByModule
```

## Section 4: AI Monitoring (`ai-section.tsx`)

```
Card: "AI MONITORING"
Row 1: 5 mini-KPI stats from aiOverview: aiResponseRate, aiConfidence, escalationRate, autoResolvedRate, (ASM override = 100-aiResponseRate)
Row 2 placeholder AreaChart (AI vs ASM response over time - no backend endpoint yet, show empty state)
Row 3: AI Escalation Reasons placeholder (show escalationRate value prominently)
```

Note: backend `/analytics/tickets/ai-overview` returns aiResponseRate, aiConfidence, escalationRate, autoResolvedRate. Show these 4 as metric cards. Skip time-series area chart (no endpoint).

## Section 5: Knowledge Base (`kb-section.tsx`)

```
Card: "KNOWLEDGE BASE"
Row 1: 3 KPI stats from kbApi.list() count queries:
  - Total docs: list({pageSize:1}).pagination.total
  - Published: list({status:'published', pageSize:1}).pagination.total
  - Draft/Review: list({status:'draft', pageSize:1}).pagination.total
Row 2: most recent 5 KB docs (from kbApi.list({pageSize:5, orderBy:'usageCount'}))
  - simple list: title + updatedAt + status badge
```

## Section 6: Executive Overview (`executive-section.tsx`)

```
Card: "EXECUTIVE OVERVIEW"
Row 1: SLA Risk alert list - from slaRiskApi.counts()
  - Breached: {count} tickets
  - Near breach (<2h): {count} tickets
  - Pending too long: {count} tickets
  - Waiting customer: {count} tickets
Row 2: System health indicators (reuse existing health check from old dashboard)
  - API server: /api/v1/health
  - Scheduler status
  - Chatwoot sync status
```

## Dashboard Route File Structure (~120 lines)

```typescript
// dashboard.tsx
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { analyticsApi, slaRiskApi, asmWorkloadApi, kbApi, schedulerApi, syncApi } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";
// ... import section components
import { KpiCard } from "@/components/dashboard/kpi-card";
import { SlaSection } from "@/components/dashboard/sla-section";
// ...

export const Route = createFileRoute("/_authenticated/dashboard")({ component: DashboardPage });

function DashboardPage() {
  const [days] = useState(7);

  // Parallel data fetching - all non-blocking
  const { data: slaKpi } = useQuery({ queryKey: ['analytics-sla-kpi', days], queryFn: () => analyticsApi.slaKpi({ days }) });
  const { data: ticketKpi } = useQuery({ queryKey: ['analytics-ticket-kpi', days], queryFn: () => analyticsApi.ticketKpi({ days }) });
  const { data: aiOverview } = useQuery({ queryKey: ['analytics-ai', days], queryFn: () => analyticsApi.aiOverview({ days }) });
  const { data: riskCounts } = useQuery({ queryKey: ['sla-risk-counts'], queryFn: slaRiskApi.counts });

  // KPI cards data
  const kpis = buildKpis(slaKpi, ticketKpi, aiOverview, riskCounts);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      {/* Header */}
      <DashboardHeader days={days} />

      {/* 6 KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map(k => <KpiCard key={k.label} {...k} />)}
      </div>

      {/* 6 sections in 3-column grid */}
      <div className="grid gap-4 lg:grid-cols-3">
        <SlaSection days={days} />
        <TicketSection days={days} />
        <WorkloadSection days={days} />
        <AiSection days={days} />
        <KbSection />
        <ExecutiveSection />
      </div>
    </div>
  );
}
```

## KpiCard Component (`kpi-card.tsx`)

Props: `{ label, value, changePct?, icon, invertDelta? }`
- `changePct` positive + `invertDelta=false` → green badge
- `changePct` positive + `invertDelta=true` → red badge (for "breached" metrics)
- Badge format: `+12.4%` or `-8.0%`

## Implementation Steps

1. Create `apps/web/src/components/dashboard/` directory
2. Create `kpi-card.tsx` shared component
3. Create `sla-section.tsx` - LineChart + horizontal BarChart
4. Create `ticket-section.tsx` - two PieCharts + pending aging table
5. Create `workload-section.tsx` - workload table + FRT bar chart
6. Create `ai-section.tsx` - 4 metric cards + escalation rate
7. Create `kb-section.tsx` - 3 counts + recent docs list
8. Create `executive-section.tsx` - risk counts + system health
9. Rewrite `dashboard.tsx` to compose all sections (~120 lines)
10. Run `npx tsc --noEmit`

## Related Code Files

**Rewrite:**
- `apps/web/src/routes/_authenticated/dashboard.tsx`

**Create:**
- `apps/web/src/components/dashboard/kpi-card.tsx`
- `apps/web/src/components/dashboard/sla-section.tsx`
- `apps/web/src/components/dashboard/ticket-section.tsx`
- `apps/web/src/components/dashboard/workload-section.tsx`
- `apps/web/src/components/dashboard/ai-section.tsx`
- `apps/web/src/components/dashboard/kb-section.tsx`
- `apps/web/src/components/dashboard/executive-section.tsx`

## Todo

- [x] Create `apps/web/src/components/dashboard/` directory
- [x] Implement `kpi-card.tsx` with delta badge
- [x] Implement `sla-section.tsx`
- [x] Implement `ticket-section.tsx`
- [x] Implement `workload-section.tsx`
- [x] Implement `ai-section.tsx`
- [x] Implement `kb-section.tsx`
- [x] Implement `executive-section.tsx`
- [x] Rewrite `dashboard.tsx` (keep under 200 lines)
- [x] Verify no TypeScript errors

## Success Criteria
- Dashboard renders 6 KPI cards and 6 sections
- All data loads from real API (shows 0 / empty state if no data, not errors)
- dashboard.tsx under 200 lines; each section component under 200 lines
- Recharts renders without console errors

## Risk
- `kbApi.list()` used for KB section counts - may need `status` filter that backend supports (check kb controller accepts `status` query param)
- AI section time-series chart has no backend endpoint - skip the chart, show metric cards only
- `analyticsApi.topWorstCustomers` shape unknown until runtime - use `unknown[]` type with safe rendering
