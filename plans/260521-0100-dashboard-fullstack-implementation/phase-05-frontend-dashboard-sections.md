# Phase 5: Frontend — Dashboard Sections Enhancement

## Context Links
- Research: [Frontend Gap Analysis](./research/researcher-02-frontend-gaps.md)
- Phase 4: filter state from header passed as props to all sections
- Phase 2: new API endpoints (`aiTakeoverTrend`, `recurringTickets`, `hourlyVolume`, `kbUsage`)
- Existing sections: `apps/web/src/components/dashboard/{sla,ticket,workload,ai,kb,executive}-section.tsx`
- API: `apps/web/src/lib/api.ts`

## Overview

**Priority:** P1
**Effort:** 3h
**Status:** completed

Enhance all 6 dashboard sections to match the design mockup. Each section gets new sub-KPI cards, charts, or tables per the spec. Work section-by-section.

## Key Insights

- All sections already use Recharts — no new charting library needed
- Each section file must stay under 200 lines — extract sub-components to separate files if needed (e.g., `sla-sub-kpis.tsx`)
- Use `isAnimationActive={false}` on all Recharts elements (already present — maintain this)
- `trend` data already fetched in `sla-section.tsx` — extend, don't refetch
- `recurringTickets` and `hourlyVolume` are new Phase 2 endpoints — graceful fallback to empty state if backend not yet deployed
- KB section "most-used" and "outdated" come from `kbUsage` endpoint (Phase 2)
- Executive section: existing SLA risk panel is good — add ASM daily risk table and richer system health using `GET /health/detail`
- All text labels in Vietnamese with diacritics

## Requirements by Section

### Section 1: SLA Dashboard (`sla-section.tsx`)
**Add:** 4 sub-KPI cards (already has 2 — extend grid to 4)
- SLA Compliance Rate %, Breached count, FRT avg, Resolution avg
- Already rendered as `StatItem` 2x2 grid — keep, already correct
- SLA Trend chart: already present — keep
- Top 5 SLA customers bar chart: already present — keep
**Change:** Accept `asmId` + `tier` props, pass to all queries

### Section 2: Ticket Management (`ticket-section.tsx`)
**Add:**
- Recurring tickets table (top 5) — uses `analyticsApi.recurringTickets({ days })`
  - Columns: Khách hàng, Danh mục, Số lần
- Replace pending aging badge list with a more visual format (keep same data, improve layout)
**Keep:** Status donut + priority donut already present — good as-is

### Section 3: Workload Monitoring (`workload-section.tsx`)
**Add:**
- Hourly volume chart — uses `analyticsApi.hourlyVolume({ days })`, BarChart 0..23 x-axis
- Customer volume bar chart: already present — keep
**Keep:** ASM workload table already present — keep

### Section 4: AI Monitoring (`ai-section.tsx`)
**Add:**
- 5th sub-KPI card: "Human Takeover" count (from aiOverview)
- AI vs ASM trend line chart — uses `analyticsApi.aiTakeoverTrend({ days })`
  - Two lines: aiHandled (blue), humanTakeover (rose)
- Escalation reasons bar chart: use `escalationsApi.stats()` for escalation breakdown
**Keep:** Existing 4 metric cards — keep, just add 5th
**Note:** Current section is 80 lines — adding trend chart + escalation chart will push over 200 lines. Extract trend chart to `ai-trend-chart.tsx`

### Section 5: Knowledge Base (`kb-section.tsx`)
**Add:**
- 4th KB KPI: total queries count (from `analyticsApi.kbUsage()`)
- Most-used KB table: top 5 articles by query count (from `kbUsage.topArticles`)
- Outdated KB list: articles with `updatedAt` > 30 days ago (filter from existing `kbApi.list()`)
**Keep:** 3 existing KPI cards (total, published, draft)
**Note:** Current section is 84 lines — adding two tables will push over 200 lines. Extract to `kb-usage-table.tsx`

### Section 6: Executive Overview (`executive-section.tsx`)
**Add:**
- ASM daily risk panel: table of top 3 ASMs with highest SLA-risk ticket count (from `asmWorkloadApi.slaPerformance()`)
- System health panel: use `GET /health/detail` response for DB latency, uptime
**Keep:** SLA risk alert grid (4 cards) already present — keep

## Architecture

```
apps/web/src/components/dashboard/
  sla-section.tsx          ← modify (accept tier prop, pass to queries)
  ticket-section.tsx       ← modify (add recurring tickets table)
  workload-section.tsx     ← modify (add hourly volume chart)
  ai-section.tsx           ← modify (add 5th KPI, trend chart, escalation chart)
  ai-trend-chart.tsx       ← new (extracted to keep ai-section under 200 lines)
  kb-section.tsx           ← modify (add most-used + outdated tables)
  kb-usage-table.tsx       ← new (extracted to keep kb-section under 200 lines)
  executive-section.tsx    ← modify (add ASM risk panel + health detail)
```

## Related Code Files

**Modify:**
- `apps/web/src/components/dashboard/sla-section.tsx`
- `apps/web/src/components/dashboard/ticket-section.tsx`
- `apps/web/src/components/dashboard/workload-section.tsx`
- `apps/web/src/components/dashboard/ai-section.tsx`
- `apps/web/src/components/dashboard/kb-section.tsx`
- `apps/web/src/components/dashboard/executive-section.tsx`
- `apps/web/src/lib/api.ts` (if new methods not yet added by Phase 2)

**Create:**
- `apps/web/src/components/dashboard/ai-trend-chart.tsx`
- `apps/web/src/components/dashboard/kb-usage-table.tsx`

## Implementation Steps

### Step 1 — `sla-section.tsx`

- Add `asmId?: string; tier?: string` to `SlaSectionProps`
- Update all 3 `useQuery` instances:
  - keys: `["analytics-sla-kpi", days, asmId, tier]`
  - fns: pass `{ days, asmId, tier }` to API calls
- The 4 `StatItem` cards already show FRT avg, Response avg, Resolution avg, SLA Breach — rename "SLA Breach" → "Vi phạm SLA" for Vietnamese consistency
- No structural changes needed to charts

### Step 2 — `ticket-section.tsx`

Add `recurringTickets` query:
```typescript
const { data: recurring = [] } = useQuery({
  queryKey: ["analytics-recurring-tickets", days],
  queryFn: () => analyticsApi.recurringTickets({ days }),
});
```

Add recurring table below the existing aging section:
```typescript
{recurring.length > 0 && (
  <div>
    <p className="mb-2 text-xs font-medium text-muted-foreground">Ticket lặp lại (top 5)</p>
    <div className="space-y-1">
      {(recurring as Array<Record<string,unknown>>).slice(0, 5).map((r, i) => (
        <div key={i} className="flex items-center justify-between text-xs">
          <span className="truncate flex-1" title={String(r.customerName ?? "")}>{String(r.customerName ?? "—").slice(0, 16)}</span>
          <span className="text-muted-foreground shrink-0 ml-1">{String(r.issueCategory ?? "—").slice(0, 12)}</span>
          <span className="font-semibold shrink-0 ml-2 text-amber-600">{Number(r.count ?? 0)}x</span>
        </div>
      ))}
    </div>
  </div>
)}
```

File stays under 200 lines with this addition.

### Step 3 — `workload-section.tsx`

Add `hourlyVolume` query:
```typescript
const { data: hourly = [] } = useQuery({
  queryKey: ["analytics-hourly-volume", days],
  queryFn: () => analyticsApi.hourlyVolume({ days }),
});
```

Add hourly chart below customer volume bar:
```typescript
{hourly.length > 0 && (
  <div>
    <p className="mb-1 text-xs text-muted-foreground">Phân bổ theo giờ (hội thoại)</p>
    <ResponsiveContainer width="100%" height={80}>
      <BarChart data={hourly} margin={{ top: 0, right: 8, left: -28, bottom: 0 }}>
        <XAxis dataKey="hour" fontSize={8} tickLine={false} axisLine={false}
               tickFormatter={h => h % 6 === 0 ? `${h}h` : ""} />
        <YAxis fontSize={8} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ fontSize: 10, borderRadius: 6 }}
                 formatter={(v) => [v, "Hội thoại"]}
                 labelFormatter={h => `${h}:00`} />
        <Bar dataKey="conversationCount" fill="hsl(210 70% 55%)" radius={[2,2,0,0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  </div>
)}
```

Pass `asmId` prop to `WorkloadSection` and update balance query key to include it.

### Step 4 — `ai-section.tsx` + `ai-trend-chart.tsx`

Create `ai-trend-chart.tsx`:
```typescript
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";

interface AiTrendChartProps {
  days: number;
}

export function AiTrendChart({ days }: AiTrendChartProps) {
  const { data: trend = [] } = useQuery({
    queryKey: ["ai-takeover-trend", days],
    queryFn: () => analyticsApi.aiTakeoverTrend({ days }),
  });

  const data = (trend as Array<{ date: string; aiHandled: number; humanTakeover: number }>)
    .map(d => ({ ...d, date: d.date?.slice(5) ?? "" }));

  if (!data.length) return null;

  return (
    <div>
      <p className="mb-1 text-xs text-muted-foreground">AI vs ASM xu hướng</p>
      <ResponsiveContainer width="100%" height={90}>
        <LineChart data={data} margin={{ top: 4, right: 8, left: -28, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="date" fontSize={9} tickLine={false} axisLine={false} />
          <YAxis fontSize={9} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
          <Legend iconSize={8} wrapperStyle={{ fontSize: 9 }} />
          <Line type="monotone" dataKey="aiHandled" name="AI" stroke="hsl(210 70% 55%)" dot={false} strokeWidth={2} isAnimationActive={false} />
          <Line type="monotone" dataKey="humanTakeover" name="ASM" stroke="hsl(0 72% 55%)" dot={false} strokeWidth={2} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
```

Update `ai-section.tsx`:
- Add 5th MetricItem: `humanTakeover` count from `ai?.humanTakeoverCount ?? 0`
- Change grid from `grid-cols-2` to `grid-cols-3` for 5 cards (or keep 2 cols, let 5th wrap naturally: 3+2 or 2+2+1)
  - Use 2-col grid, 5 items = one row of 2, one row of 2, one row of 1 — acceptable
- Replace the existing escalation bar at bottom with `<AiTrendChart days={days} />`
- Import and render `AiTrendChart` from `./ai-trend-chart`
- Keep "ASM Override Rate" large card

### Step 5 — `kb-section.tsx` + `kb-usage-table.tsx`

Create `kb-usage-table.tsx`:
```typescript
interface KbUsageTableProps {
  topArticles: Array<{ kbId: string; title: string; queries: number; avgScore: number }>;
  outdated: Array<{ id: string; title: string; updatedAt: string }>;
}

export function KbUsageTable({ topArticles, outdated }: KbUsageTableProps) {
  return (
    <div className="space-y-3">
      {topArticles.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Tài liệu được dùng nhiều nhất</p>
          <div className="space-y-1">
            {topArticles.slice(0, 5).map((a, i) => (
              <div key={a.kbId} className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground w-4 shrink-0">{i + 1}.</span>
                <span className="truncate flex-1 ml-1" title={a.title}>{a.title.slice(0, 22)}</span>
                <span className="shrink-0 ml-2 font-medium text-blue-600">{a.queries} lần</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {outdated.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Tài liệu cũ (>30 ngày)</p>
          <div className="space-y-1">
            {outdated.slice(0, 3).map(d => (
              <div key={d.id} className="flex items-center justify-between text-xs">
                <span className="truncate flex-1 text-amber-600" title={d.title}>{d.title.slice(0, 26)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
```

Update `kb-section.tsx`:
- Add `kbUsage` query: `analyticsApi.kbUsage({ days: 30 })`
- Add 4th KPI: `kbUsage.totalQueries ?? 0` → "Tổng truy vấn"
- Compute outdated: filter `recentDocs` (or fetch with higher `pageSize: 20`) where `updatedAt < 30d ago`
- Render `<KbUsageTable topArticles={...} outdated={...} />` below existing content
- Import `KbUsageTable`

### Step 6 — `executive-section.tsx`

Add ASM risk panel:
```typescript
const { data: slaPerf = [] } = useQuery({
  queryKey: ["asm-sla-performance"],
  queryFn: () => asmWorkloadApi.slaPerformance(),
  staleTime: 5 * 60 * 1000,
});

// Render top 3 ASMs by breachedCount
<div>
  <p className="mb-1 text-xs font-medium text-muted-foreground">ASM cần chú ý hôm nay</p>
  <div className="space-y-1">
    {(slaPerf as Array<Record<string,unknown>>).slice(0, 3).map((a, i) => (
      <div key={i} className="flex items-center justify-between text-xs">
        <span className="truncate">{String(a.asmName ?? a.name ?? "—").split(" ").slice(-1)[0]}</span>
        <span className="text-rose-600 font-semibold">{Number(a.breachedCount ?? 0)} vi phạm</span>
      </div>
    ))}
  </div>
</div>
```

Update system health to use `/health/detail` response:
- Rename query key to `["health-detail"]`, hit `/api/v1/health/detail`
- Show `dbLatencyMs` if available: `detail={dbOk ? `${latencyMs}ms` : "Error"}`
- Fall back gracefully to existing `/health` if `/health/detail` not yet available

## Todo List

- [ ] Update `sla-section.tsx` — accept + wire `asmId` and `tier` props
- [ ] Update `ticket-section.tsx` — add recurring tickets table
- [ ] Update `workload-section.tsx` — add hourly volume chart, accept `asmId` prop
- [ ] Create `ai-trend-chart.tsx` — standalone trend chart component
- [ ] Update `ai-section.tsx` — add 5th KPI card, import `AiTrendChart`
- [ ] Create `kb-usage-table.tsx` — most-used + outdated tables
- [ ] Update `kb-section.tsx` — add kbUsage query, 4th KPI, import `KbUsageTable`
- [ ] Update `executive-section.tsx` — add ASM risk panel, improve health panel
- [ ] Verify all files under 200 lines
- [ ] Run `cd apps/web && npm run build` — 0 errors

## Success Criteria

- All 6 sections render without errors when data is available
- All 6 sections render graceful empty states when data is empty/loading
- New charts use `isAnimationActive={false}` (performance)
- Filter changes (days/asmId/tier from Phase 4) trigger query refetch in relevant sections
- Build passes with 0 TypeScript errors

## Risk Assessment

- `analyticsApi.recurringTickets` and `analyticsApi.hourlyVolume` call Phase 2 endpoints — if backend not deployed, queries return 401 or 404. Use `enabled: !!apiAvailable` or rely on TanStack Query error state — section renders empty state gracefully
- `kbUsage.topArticles` may return empty if `KbQueryLog` has no entries yet — show empty state message
- Sections exceeding 200 lines — extract sub-components proactively (ai-trend-chart, kb-usage-table)

## Security Considerations

- All data fetched via existing authenticated `apiRequest` — no new auth surface
- Vietnamese text with diacritics — ensure UTF-8 in all string literals (already standard in existing files)

## Next Steps

- Phase 6 builds the full AI Monitoring page reusing `AiTrendChart` and new API methods
- Phase 7 verifies end-to-end data flow
