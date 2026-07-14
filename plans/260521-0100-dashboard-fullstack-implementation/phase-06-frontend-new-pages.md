# Phase 6: Frontend — New Pages

## Context Links
- Research: [Frontend Gap Analysis](./research/researcher-02-frontend-gaps.md)
- Phase 3: stub routes already created for these pages
- Phase 2: new API endpoints consumed here (`aiProviderStats`, `aiConfidenceDist`, `aiTakeoverTrend`, `exportApi`)
- Phase 5: `AiTrendChart` component reusable here
- Sidebar: routes registered in Phase 3

## Overview

**Priority:** P2
**Effort:** 2h
**Status:** completed

Implement 3 full pages replacing Phase 3 stubs:
1. **AI Monitoring page** (`/ai-monitoring`) — full-page version of Section 4 + provider stats + confidence distribution
2. **Reports page** (`/reports`) — date range selector + data tables + CSV export triggers
3. **Documents page** (`/documents`) — basic internal docs management (link to `/kb`)

## Key Insights

- AI Monitoring page reuses `AiTrendChart` from Phase 5 — DRY
- Documents page is intentionally basic (stub + redirect to KB) — YAGNI: full docs management is out of scope for this plan
- Reports page uses `exportApi.ticketsCsvUrl()` and `exportApi.slaCsvUrl()` — triggers browser download via `<a href>` (no streaming JS needed)
- Keep each page file under 200 lines — extract sub-components if needed
- Existing `playground.tsx` already handles AI chat — AI Monitoring page is analytics-focused (metrics, not chat)
- Use consistent card layout (shadcn/ui `<Card>`) and Vietnamese labels

## Requirements

### AI Monitoring Page (`/ai-monitoring`)
- Header: title "Giám sát AI Engine", date range selector (7/14/30/90 days)
- Row 1: 5 KPI cards (AI Response Rate, AI Confidence, Auto Resolved, Escalations, Human Takeover)
- Row 2 (2-col): AI vs ASM Trend chart (left), Confidence Distribution bar chart (right)
- Row 3 (2-col): Provider Stats table (left), Escalation stats table (right)
- Data sources: `analyticsApi.aiOverview`, `analyticsApi.aiTakeoverTrend`, `analyticsApi.aiConfidenceDist`, `analyticsApi.aiProviderStats`, `escalationsApi.stats`

### Reports Page (`/reports`)
- Header: title "Báo cáo & Xuất dữ liệu", date range selector
- Section 1: SLA Report card — show compliance trend data table + download CSV button
- Section 2: Ticket Report card — show ticket KPI summary + download CSV button
- Download: clicking button does `window.location.href = exportApi.ticketsCsvUrl({ days })` (authenticated session cookie not applicable — need Bearer token in URL or handle differently)
  - Better approach: fetch CSV via `apiRequest` and trigger blob download via JS
- Section 3: Quick stats summary (last 30 days) — reuse existing `analyticsApi` data

### Documents Page (`/documents`)
- Header: title "Tài liệu nội bộ"
- Simple message + link to `/kb` for full KB management
- Optional: list recent KB docs from `kbApi.list({ pageSize: 10 })`
- No CRUD — KB page handles that

## Architecture

```
apps/web/src/routes/_authenticated/
  ai-monitoring.tsx      ← replace stub (Phase 3)
  reports.tsx            ← replace stub (Phase 3)
  documents.tsx          ← replace stub (Phase 3)

apps/web/src/components/ai-monitoring/
  ai-provider-stats.tsx  ← new (table component)
  ai-kpi-row.tsx         ← new (5 KPI cards row) — or inline if under 200 lines

apps/web/src/lib/api.ts  ← extend exportApi with fetch+download helper
```

Keep each page file under 200 lines. If `ai-monitoring.tsx` exceeds limit, extract `ai-provider-stats.tsx` + `ai-kpi-row.tsx`.

## Related Code Files

**Modify (replace stubs):**
- `apps/web/src/routes/_authenticated/ai-monitoring.tsx`
- `apps/web/src/routes/_authenticated/reports.tsx`
- `apps/web/src/routes/_authenticated/documents.tsx`

**Create:**
- `apps/web/src/components/ai-monitoring/ai-provider-stats.tsx` (if extracted)

**Modify:**
- `apps/web/src/lib/api.ts` — add CSV download helper to `exportApi`

## Implementation Steps

### Step 1 — `ai-monitoring.tsx`

```typescript
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { AiTrendChart } from "@/components/dashboard/ai-trend-chart";
import { analyticsApi, escalationsApi } from "@/lib/api";
import { Bot, Brain, CheckCircle, AlertTriangle, UserRound } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";

export const Route = createFileRoute("/_authenticated/ai-monitoring")({
  component: AiMonitoringPage,
});

function AiMonitoringPage() {
  const [days, setDays] = useState(7);

  const { data: aiOverview } = useQuery({
    queryKey: ["analytics-ai-overview", days],
    queryFn: () => analyticsApi.aiOverview({ days }),
  });
  const { data: confidenceDist = [] } = useQuery({
    queryKey: ["ai-confidence-dist", days],
    queryFn: () => analyticsApi.aiConfidenceDist({ days }),
  });
  const { data: providerStats = [] } = useQuery({
    queryKey: ["ai-provider-stats", days],
    queryFn: () => analyticsApi.aiProviderStats({ days }),
  });
  const { data: escalationStats } = useQuery({
    queryKey: ["escalation-stats"],
    queryFn: escalationsApi.stats,
  });

  const ai = aiOverview as Record<string, number | undefined> | undefined;

  const kpis = [
    { label: "AI Response Rate", value: `${(ai?.aiSuccessRate ?? 0).toFixed(1)}%`, icon: Bot, iconColor: "text-cyan-500" },
    { label: "AI Confidence Avg", value: `${(ai?.aiConfidenceAvg ?? 0).toFixed(0)}%`, icon: Brain, iconColor: "text-violet-500" },
    { label: "Tự động xử lý", value: String(ai?.autoResolved ?? 0), icon: CheckCircle, iconColor: "text-emerald-500" },
    { label: "Escalations", value: String(ai?.escalated ?? 0), icon: AlertTriangle, iconColor: "text-rose-500" },
    { label: "Human Takeover", value: String(ai?.humanTakeoverCount ?? 0), icon: UserRound, iconColor: "text-amber-500" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Giám sát AI Engine</h1>
        <Select value={String(days)} onValueChange={v => setDays(Number(v))}>
          <SelectTrigger className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {[7,14,30,90].map(d => <SelectItem key={d} value={String(d)}>{d} ngày</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map(k => <KpiCard key={k.label} label={k.label} value={k.value} icon={k.icon} iconColor={k.iconColor} />)}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Xu hướng AI vs ASM</CardTitle></CardHeader>
          <CardContent><AiTrendChart days={days} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Phân bổ độ tin cậy AI</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={confidenceDist as Array<Record<string,unknown>>} margin={{ top: 4, right: 8, left: -28, bottom: 0 }}>
                <XAxis dataKey="range" fontSize={9} tickLine={false} axisLine={false} />
                <YAxis fontSize={9} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                <Bar dataKey="count" fill="hsl(270 70% 55%)" radius={[4,4,0,0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Provider Stats table — extracted or inline */}
        <ProviderStatsCard stats={providerStats as Array<Record<string,unknown>>} />
        <EscalationStatsCard stats={escalationStats as Record<string,unknown> | undefined} />
      </div>
    </div>
  );
}
```

If `ai-monitoring.tsx` exceeds 200 lines, extract `ProviderStatsCard` and `EscalationStatsCard` to `apps/web/src/components/ai-monitoring/`:

```typescript
// ai-provider-stats.tsx
export function ProviderStatsCard({ stats }: { stats: Array<Record<string,unknown>> }) { ... }
```

### Step 2 — `reports.tsx`

Key design decision: CSV download needs auth token. Use `apiRequest` + blob URL pattern:

```typescript
async function downloadCsv(url: string, filename: string) {
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${tokenStore.get()?.access}` }
  });
  const blob = await resp.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
```

`tokenStore.get()` — check `api-client.ts` for the actual token accessor pattern.

Page structure:
```typescript
function ReportsPage() {
  const [days, setDays] = useState(30);
  const [downloading, setDownloading] = useState<string | null>(null);

  const handleDownload = async (type: "tickets" | "sla") => {
    setDownloading(type);
    const url = type === "tickets"
      ? `/api/v1/analytics/export/tickets?days=${days}`
      : `/api/v1/analytics/export/sla?days=${days}`;
    await downloadCsv(url, `${type}-report.csv`);
    setDownloading(null);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Báo cáo & Xuất dữ liệu</h1>
        {/* date range selector */}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ExportCard
          title="Báo cáo Ticket"
          description={`Xuất danh sách ticket ${days} ngày qua`}
          onDownload={() => handleDownload("tickets")}
          loading={downloading === "tickets"}
        />
        <ExportCard
          title="Báo cáo SLA"
          description={`Xuất báo cáo tuân thủ SLA ${days} ngày qua`}
          onDownload={() => handleDownload("sla")}
          loading={downloading === "sla"}
        />
      </div>
      {/* Summary stats cards reusing analyticsApi */}
    </div>
  );
}
```

`ExportCard` is a simple inline component (card + button + spinner) that can be defined in the same file if under 200 lines total.

### Step 3 — `documents.tsx`

```typescript
function DocumentsPage() {
  const { data: recentDocs } = useQuery({
    queryKey: ["kb-list-recent"],
    queryFn: () => kbApi.list({ pageSize: 10 }),
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Tài liệu nội bộ</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Quản lý tài liệu tại{" "}
            <Link to="/kb" className="text-blue-500 hover:underline">Knowledge Base</Link>
          </p>
        </div>
        <Link to="/kb/new">
          <Button size="sm"><Plus className="h-4 w-4 mr-1" />Thêm tài liệu</Button>
        </Link>
      </div>
      {/* Recent docs list — same pattern as kb.tsx */}
    </div>
  );
}
```

## Todo List

- [ ] Implement `ai-monitoring.tsx` — KPI row, trend chart, confidence dist chart, provider stats, escalation stats
- [ ] Extract `ai-provider-stats.tsx` if `ai-monitoring.tsx` > 200 lines
- [ ] Implement `reports.tsx` — export cards + download helper + summary stats
- [ ] Implement `documents.tsx` — recent KB docs list + link to /kb
- [ ] Check `api-client.ts` for correct token accessor for CSV download
- [ ] Run `cd apps/web && npm run build` — 0 errors
- [ ] Navigate to each page in browser — no runtime errors

## Success Criteria

- `/ai-monitoring` shows KPI cards + charts with real data
- `/reports` CSV download triggers file download in browser
- `/documents` shows recent KB docs list
- All 3 pages have no TypeScript errors
- All 3 page files under 200 lines (with sub-components extracted as needed)

## Risk Assessment

- CSV download auth: `apiRequest` in `api-client.ts` handles auth headers — verify `tokenStore.get()` API before implementing `downloadCsv`. Alternative: add a `downloadBlob()` helper in `api-client.ts`
- `analyticsApi.aiProviderStats` returns empty if `AiRequestLog` has no entries (Phase 1 tables just created) — show empty state: "Chưa có dữ liệu provider"
- `AiTrendChart` imported from `@/components/dashboard/ai-trend-chart` — path must be correct after Phase 5 creates it

## Security Considerations

- CSV download must include auth header — direct `<a href>` links will not work with JWT auth. Use fetch+blob approach.
- Report CSV may contain customer names and ticket summaries — same sensitivity as existing ticket list page; no additional concern beyond existing role-based access

## Next Steps

- Phase 7 verifies all pages load without errors and CSV downloads work
