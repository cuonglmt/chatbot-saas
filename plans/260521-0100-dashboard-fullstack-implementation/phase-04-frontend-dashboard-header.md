# Phase 4: Frontend — Dashboard Header Enhancement

## Context Links
- Research: [Frontend Gap Analysis](./research/researcher-02-frontend-gaps.md)
- Dashboard route: `apps/web/src/routes/_authenticated/dashboard.tsx`
- Auth context: `apps/web/src/lib/auth-context.tsx`
- API: `apps/web/src/lib/api.ts`

## Overview

**Priority:** P1 — Phase 5 depends on filter state from header
**Effort:** 1h
**Status:** completed

Extract dashboard header into a component. Add:
- `DateRangePicker` — replaces hardcoded `days = 7`
- `FilterBar` — ASM filter + customer tier filter (dropdowns)
- Notification bell placeholder (UI only, no backend)
- User avatar in header (reuse existing auth context user)

Wire all filter state up to dashboard queries so sections re-fetch when filters change.

## Key Insights

- `days` is currently `useState(7)` with no setter exposed to user — need a select or date range input
- The design mockup shows preset buttons (7d / 30d / 90d) rather than a full calendar date picker — simpler to implement and matches Vietnamese operational use
- ASM filter maps to `asmId` in `AnalyticsQueryDto` — already supported on all backend endpoints
- Customer tier filter maps to `tier` in `AnalyticsQueryDto` — already supported
- No real notification system exists — render bell icon with `0` badge or no badge; mark as TODO
- User avatar: already available from `useAuth().user.fullName` — same initials logic as sidebar footer
- Extract header to `dashboard-header.tsx` component to keep `dashboard.tsx` under 200 lines
- Keep `FilterBar` as a separate component (`filter-bar.tsx`) — reusable in future pages

## Requirements

### DateRangePicker (preset-based)
- Options: "7 ngày", "14 ngày", "30 ngày", "90 ngày"
- Renders as `<Select>` (shadcn/ui) with these values
- State: `days: number`, managed in `dashboard.tsx`

### FilterBar
- ASM filter: `<Select>` populated from `asmWorkloadApi.balance()` — extracts `asmId` + `asmName`
- Tier filter: `<Select>` with static options: "Tất cả", "strategic", "key", "medium", "small"
- Both filters default to "Tất cả" (undefined value in query)
- On change: update filter state in `dashboard.tsx` which passes to all section queries

### Notification Bell
- Render `<Bell className="h-5 w-5" />` icon button
- No dropdown — placeholder only
- Add a static badge `0` or omit badge entirely

### User Avatar
- Reuse `initials(user.fullName)` pattern from sidebar
- Show `<Avatar>` + name in header bar (right side)
- Clicking navigates to `/profile`

## Architecture

```
apps/web/src/
  components/dashboard/
    dashboard-header.tsx    ← new: title, date range, filters, bell, avatar
    filter-bar.tsx          ← new: ASM select + tier select
  routes/_authenticated/
    dashboard.tsx           ← modify: add filter state, pass to sections
```

Filter state lives in `dashboard.tsx` (single source of truth), passed down as props:
```
DashboardPage
  └── DashboardHeader(days, setDays, asmId, setAsmId, tier, setTier)
        └── FilterBar(asmId, setAsmId, tier, setTier)
  └── SlaSection(days, asmId, tier)
  └── TicketSection(days, asmId, tier)
  └── WorkloadSection(days, asmId)
  └── AiSection(days)
  └── KbSection()
  └── ExecutiveSection()
```

All `useQuery` keys already include `days` — extend keys to include `asmId` and `tier` where relevant. Backend `AnalyticsQueryDto` already accepts these params.

## Related Code Files

**Modify:**
- `apps/web/src/routes/_authenticated/dashboard.tsx` — add filter state, update section props
- `apps/web/src/components/dashboard/sla-section.tsx` — accept `asmId?: string, tier?: string`
- `apps/web/src/components/dashboard/ticket-section.tsx` — accept `asmId?: string`
- `apps/web/src/components/dashboard/workload-section.tsx` — accept `asmId?: string`
- `apps/web/src/components/dashboard/ai-section.tsx` — accept filter props (pass-through to queries)

**Create:**
- `apps/web/src/components/dashboard/dashboard-header.tsx`
- `apps/web/src/components/dashboard/filter-bar.tsx`

## Implementation Steps

### Step 1 — Create `filter-bar.tsx`

```typescript
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { asmWorkloadApi } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";

const TIERS = ["strategic", "key", "medium", "small"];

interface FilterBarProps {
  asmId: string | undefined;
  setAsmId: (v: string | undefined) => void;
  tier: string | undefined;
  setTier: (v: string | undefined) => void;
}

export function FilterBar({ asmId, setAsmId, tier, setTier }: FilterBarProps) {
  const { data: balance = [] } = useQuery({
    queryKey: ["asm-workload-balance"],
    queryFn: () => asmWorkloadApi.balance(),
    staleTime: 5 * 60 * 1000,
  });

  const asms = (balance as Array<{ asmId?: string; asmName?: string; userId?: string; name?: string }>)
    .map(r => ({ id: r.asmId ?? r.userId ?? "", name: r.asmName ?? r.name ?? r.asmId ?? "" }))
    .filter(r => r.id);

  return (
    <div className="flex items-center gap-2">
      <Select value={asmId ?? "all"} onValueChange={v => setAsmId(v === "all" ? undefined : v)}>
        <SelectTrigger className="h-8 w-36 text-xs">
          <SelectValue placeholder="Tất cả ASM" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Tất cả ASM</SelectItem>
          {asms.map(a => (
            <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={tier ?? "all"} onValueChange={v => setTier(v === "all" ? undefined : v)}>
        <SelectTrigger className="h-8 w-32 text-xs">
          <SelectValue placeholder="Tier KH" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Tất cả tier</SelectItem>
          {TIERS.map(t => (
            <SelectItem key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
```

### Step 2 — Create `dashboard-header.tsx`

```typescript
import { RefreshCw, Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";
import { FilterBar } from "./filter-bar";

const DAYS_OPTIONS = [
  { value: 7, label: "7 ngày" },
  { value: 14, label: "14 ngày" },
  { value: 30, label: "30 ngày" },
  { value: 90, label: "90 ngày" },
];

function initials(name: string) {
  return name.split(" ").filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join("");
}

interface DashboardHeaderProps {
  days: number;
  setDays: (d: number) => void;
  asmId: string | undefined;
  setAsmId: (v: string | undefined) => void;
  tier: string | undefined;
  setTier: (v: string | undefined) => void;
  lastUpdated: string;
  onRefresh: () => void;
}

export function DashboardHeader({
  days, setDays, asmId, setAsmId, tier, setTier, lastUpdated, onRefresh,
}: DashboardHeaderProps) {
  const { user } = useAuth();

  return (
    <div className="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tổng quan vận hành</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Cập nhật lần cuối: {lastUpdated}</p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Select value={String(days)} onValueChange={v => setDays(Number(v))}>
          <SelectTrigger className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DAYS_OPTIONS.map(o => (
              <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FilterBar asmId={asmId} setAsmId={setAsmId} tier={tier} setTier={setTier} />
        <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Thông báo">
          <Bell className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" onClick={onRefresh} className="h-8">
          <RefreshCw className="h-4 w-4" />
          Làm mới
        </Button>
        <Link to="/profile">
          <Avatar className="h-8 w-8 cursor-pointer">
            <AvatarFallback className="text-xs">{user ? initials(user.fullName ?? "") : "?"}</AvatarFallback>
          </Avatar>
        </Link>
      </div>
    </div>
  );
}
```

### Step 3 — Update `dashboard.tsx`

Replace hardcoded `const [days] = useState(7)` with:
```typescript
const [days, setDays] = useState(7);
const [asmId, setAsmId] = useState<string | undefined>();
const [tier, setTier] = useState<string | undefined>();
```

Replace the existing header JSX with:
```typescript
<DashboardHeader
  days={days}
  setDays={setDays}
  asmId={asmId}
  setAsmId={setAsmId}
  tier={tier}
  setTier={setTier}
  lastUpdated={lastUpdated}
  onRefresh={handleRefresh}
/>
```

Pass filter props to sections:
```typescript
<SlaSection days={days} asmId={asmId} tier={tier} />
<TicketSection days={days} asmId={asmId} />
<WorkloadSection days={days} asmId={asmId} />
<AiSection days={days} />
```

Update `handleRefresh` to also reset to trigger re-fetch (queries auto-refetch when keys change).

### Step 4 — Update section component interfaces

In each section component, extend the `Props` interface to accept the new filter props and pass them into `useQuery` keys and `queryFn` params:

```typescript
// sla-section.tsx — add to SlaSectionProps:
interface SlaSectionProps {
  days: number;
  asmId?: string;
  tier?: string;
}
// Update queryKey: ["analytics-sla-kpi", days, asmId, tier]
// Update queryFn: analyticsApi.slaKpi({ days, asmId, tier })
```

Same pattern for `ticket-section.tsx` and `workload-section.tsx`.

## Todo List

- [ ] Create `filter-bar.tsx` with ASM + tier selects
- [ ] Create `dashboard-header.tsx` with date range, filter bar, bell, avatar
- [ ] Update `dashboard.tsx` — add `days`/`asmId`/`tier` state, replace header JSX, pass props to sections
- [ ] Update `sla-section.tsx` props interface + query keys/params
- [ ] Update `ticket-section.tsx` props interface + query keys/params
- [ ] Update `workload-section.tsx` props interface + query keys/params
- [ ] Update `ai-section.tsx` props interface (days already there)
- [ ] Run `cd apps/web && npm run build` — 0 errors

## Success Criteria

- Changing the days selector re-fetches all sections
- Changing ASM filter re-fetches SLA and ticket sections with new `asmId` param
- Bell icon renders without errors
- User avatar shows initials from auth context
- No TypeScript errors

## Risk Assessment

- FilterBar ASM list requires `asmWorkloadApi.balance()` to return `asmId`/`userId` field — verify field names in existing workload service response
- If balance returns empty (no tickets), ASM dropdown shows only "Tất cả" — acceptable
- Passing `asmId=undefined` to apiRequest query — ensure `api-client.ts` strips undefined params

## Security Considerations

- Filter values are passed as query params to existing authenticated endpoints — no additional surface
- User avatar uses local auth state — no extra API call

## Next Steps

- Phase 5 uses the filter props to enrich each section
