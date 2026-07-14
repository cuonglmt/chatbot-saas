# Phase 3: SLA Analytics Rewrite

## Overview
- **Priority:** P1
- **Effort:** ~3h
- **Status:** pending
- **Depends on:** Phase 1

## Context Links
- Current: `apps/web/src/routes/_authenticated/sla.tsx` (619 lines - must split)
- Screenshot 1: rich SLA analytics with KPI cards, filters, heatmap, sparklines, tables
- New API: `/api/v1/analytics/sla/*` and `/api/v1/sla-risk/*`
- Old API: `/api/v1/sla-metrics` (can be removed from this page)

## Architecture

```
apps/web/src/routes/_authenticated/sla.tsx                (~150 lines, layout + filters + data)
apps/web/src/components/sla/
  sla-kpi-cards.tsx        (~80 lines)   - 6 KPI cards row
  compliance-trend-chart.tsx (~80 lines) - Line chart 7 days
  frt-module-chart.tsx     (~80 lines)   - Horizontal bar FRT by module
  customer-group-table.tsx (~100 lines)  - Tier breakdown table
  asm-table.tsx            (~100 lines)  - ASM breakdown table
  sla-risk-panel.tsx       (~80 lines)   - Breach/near-breach/pending counts
  pending-aging-donut.tsx  (~80 lines)   - Donut: >24h / >2d / >5d / >7d
  sla-heatmap.tsx          (~120 lines)  - 7x24 heatmap grid (pure CSS, no recharts)
```

## Filters Bar

State managed in `sla.tsx`:
- `days`: 7 | 14 | 30 (Select dropdown, default 7)
- `asmId`: string | undefined (Select from `usersApi.list()`)
- `customerId`: string | undefined (optional - skip if too complex)

Filter bar layout: `flex flex-wrap gap-2` with `Select` components + optional export button placeholder.

## KPI Cards (6) - `sla-kpi-cards.tsx`

Data: `analyticsApi.slaKpi({ days })`

| Label (VI) | Field | Delta direction |
|-----------|-------|----------------|
| Tong conversations | totalConversations.count | neutral |
| Ty le dung SLA | slaComplianceRate.pct% | positive-good |
| Tre SLA | slaBreached.count | negative-good (invert) |
| Avg FRT | avgFrt.seconds -> formatted | negative-good (lower=better, invert) |
| Avg RT | avgRt.seconds -> formatted | negative-good |
| Escalated | escalated.count | negative-good (invert) |

Format seconds: `< 60s`, `Xm Ys`, `Xh Ym`, `Xd Xh`

## Chart 1: SLA Compliance Trend - `compliance-trend-chart.tsx`

Data: `analyticsApi.complianceTrend({ days })`

```typescript
<LineChart data={trend}>
  <Line dataKey="compliancePct" stroke="var(--chart-1)" dot={false} />
  <Line dataKey="breachedCount" stroke="var(--destructive)" dot={false} yAxisId="right" />
  <XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} />  // MM-DD
  <YAxis domain={[0, 100]} />
  <YAxis yAxisId="right" orientation="right" />
</LineChart>
```

## Chart 2: FRT by Module - `frt-module-chart.tsx`

Data: `analyticsApi.frtByModule({ days })`

Horizontal BarChart (layout="vertical"), `dataKey="avgFrtSeconds"`, Y-axis = module name.
Color bars by threshold: green (<300s), amber (300-3600s), red (>3600s) using `<Cell>`.

## SLA Risk Panel - `sla-risk-panel.tsx`

Data: `slaRiskApi.counts()`

4 alert rows with colored indicators:
- Breached: red badge
- Near breach (<2h): orange badge
- Pending too long: amber badge
- Waiting customer: blue badge

## SLA by Customer Group Table - `customer-group-table.tsx`

Data: `analyticsApi.slaByCustomerGroup({ days })`

Columns: Tier (badge: strategic=purple, key=blue, medium=green, small=gray), Conversations, Ty le dung SLA (% with color), Tre SLA count, Escalated.

Tier order: strategic > key > medium > small (sort by this order, not alphabetical).

## SLA by ASM Table - `asm-table.tsx`

Data: `analyticsApi.slaByAsm({ days })`

Columns: ASM name (avatar initials + name), Conversations, Ty le dung SLA (% colored), Tre SLA, Escalated.

Avatar: `<div className="h-7 w-7 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center">{initials(name)}</div>`

## Pending Aging Donut - `pending-aging-donut.tsx`

Data: `slaRiskApi.pendingAging()`

PieChart with 4 segments: >24h, >2d, >5d, >7d with escalating red shades.
Center label: total count.

## SLA Heatmap - `sla-heatmap.tsx`

Data: `analyticsApi.slaHeatmap()` → raw shape from backend TBD (returns array of {hour, dayOfWeek, count}).

Render as 7 rows (Mon-Sun) x 24 cols (0-23h) CSS grid.
Each cell: `<div style={{ opacity: count/maxCount }} className="h-4 w-4 rounded-sm bg-primary" />`

If heatmap data is empty/unknown shape, render a placeholder grid with random opacity values and "No data" overlay.

## SLA Route File Structure (~150 lines)

```typescript
// sla.tsx
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { analyticsApi, slaRiskApi } from "@/lib/api";
import { SlaKpiCards } from "@/components/sla/sla-kpi-cards";
import { ComplianceTrendChart } from "@/components/sla/compliance-trend-chart";
// ...

export const Route = createFileRoute("/_authenticated/sla")({ component: SlaPage });

function SlaPage() {
  const [days, setDays] = useState(7);

  const { data: slaKpi, isLoading } = useQuery({
    queryKey: ['sla-kpi', days],
    queryFn: () => analyticsApi.slaKpi({ days }),
  });
  const { data: trend } = useQuery({
    queryKey: ['compliance-trend', days],
    queryFn: () => analyticsApi.complianceTrend({ days }),
  });
  const { data: byGroup } = useQuery({
    queryKey: ['sla-by-group', days],
    queryFn: () => analyticsApi.slaByCustomerGroup({ days }),
  });
  const { data: byAsm } = useQuery({
    queryKey: ['sla-by-asm', days],
    queryFn: () => analyticsApi.slaByAsm({ days }),
  });
  const { data: frtModules } = useQuery({
    queryKey: ['frt-module', days],
    queryFn: () => analyticsApi.frtByModule({ days }),
  });
  const { data: riskCounts } = useQuery({
    queryKey: ['sla-risk-counts'],
    queryFn: slaRiskApi.counts,
  });
  const { data: pendingAging } = useQuery({
    queryKey: ['pending-aging'],
    queryFn: slaRiskApi.pendingAging,
  });
  const { data: heatmap } = useQuery({
    queryKey: ['sla-heatmap'],
    queryFn: analyticsApi.slaHeatmap,
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <SlaPageHeader days={days} onDaysChange={setDays} isLoading={isLoading} />
      <SlaKpiCards data={slaKpi} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <ComplianceTrendChart data={trend ?? []} />
          <FrtModuleChart data={frtModules ?? []} />
        </div>
        <SlaRiskPanel data={riskCounts} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <CustomerGroupTable data={byGroup ?? []} />
        <AsmTable data={byAsm ?? []} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <PendingAgingDonut data={pendingAging} />
        <div className="lg:col-span-2">
          <SlaHeatmap data={heatmap ?? []} />
        </div>
      </div>
    </div>
  );
}
```

## Implementation Steps

1. Create `apps/web/src/components/sla/` directory
2. Implement `sla-kpi-cards.tsx` - 6 cards with delta badges
3. Implement `compliance-trend-chart.tsx` - dual-axis LineChart
4. Implement `frt-module-chart.tsx` - colored horizontal bars
5. Implement `sla-risk-panel.tsx` - 4 colored count rows
6. Implement `customer-group-table.tsx` - tier table
7. Implement `asm-table.tsx` - ASM table with avatars
8. Implement `pending-aging-donut.tsx` - PieChart 4 segments
9. Implement `sla-heatmap.tsx` - CSS grid 7x24
10. Rewrite `sla.tsx` composing all components (~150 lines)
11. Run `npx tsc --noEmit`

## Related Code Files

**Rewrite:**
- `apps/web/src/routes/_authenticated/sla.tsx`

**Create:**
- `apps/web/src/components/sla/sla-kpi-cards.tsx`
- `apps/web/src/components/sla/compliance-trend-chart.tsx`
- `apps/web/src/components/sla/frt-module-chart.tsx`
- `apps/web/src/components/sla/sla-risk-panel.tsx`
- `apps/web/src/components/sla/customer-group-table.tsx`
- `apps/web/src/components/sla/asm-table.tsx`
- `apps/web/src/components/sla/pending-aging-donut.tsx`
- `apps/web/src/components/sla/sla-heatmap.tsx`

## Todo

- [ ] Create `apps/web/src/components/sla/` directory
- [ ] `sla-kpi-cards.tsx` with seconds formatter + delta badge
- [ ] `compliance-trend-chart.tsx`
- [ ] `frt-module-chart.tsx`
- [ ] `sla-risk-panel.tsx`
- [ ] `customer-group-table.tsx`
- [ ] `asm-table.tsx`
- [ ] `pending-aging-donut.tsx`
- [ ] `sla-heatmap.tsx` (CSS grid approach, not Recharts)
- [ ] Rewrite `sla.tsx`
- [ ] TypeScript check passes

## Success Criteria
- sla.tsx under 200 lines; all component files under 200 lines
- All 6 KPI cards render with real data or 0
- Charts render without errors (empty state shown when no data)
- Old `/api/v1/sla-metrics` call removed from this page

## Risk
- Heatmap backend returns unknown shape - use defensive rendering with optional chaining
- Dual-axis LineChart in Recharts requires `yAxisId` on both `<YAxis>` and `<Line>` - easy to forget
- `analyticsApi.slaHeatmap()` has no `query` param (controller has no @Query) - ensure no params sent
