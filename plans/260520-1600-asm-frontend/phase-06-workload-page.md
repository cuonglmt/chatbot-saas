# Phase 6: Workload Page

## Overview
- **Priority:** P2
- **Effort:** ~1h
- **Status:** pending
- **Depends on:** Phase 1

## Context Links
- Stub: `apps/web/src/routes/_authenticated/workload.tsx`
- Backend: `GET /api/v1/asm-workload/balance`, `GET /api/v1/asm-workload/sla-performance`, `GET /api/v1/asm-workload/:asmId/detail`
- WorkloadBalance: { asmId, asmName, open, inProgress, total, slaBreached }
- SlaPerformance: { asmId, asmName, compliancePct, avgFrtSeconds, escalated, total }

## Architecture

Single file (two sections, no extraction needed):

```
apps/web/src/routes/_authenticated/workload.tsx   (~185 lines)
```

## Page Layout

```
Header: "ASM Workload" + days select (7/14/30)
Section 1: Workload Balance (card-based grid)
Section 2: SLA Performance comparison table
```

## Section 1: Workload Balance Cards

Data: `asmWorkloadApi.balance({ days })`

Render each ASM as a Card:
```
[Avatar initials] ASM Name
Open: X  |  In Progress: X  |  Total: X
SLA Breached: X (red badge if > 0)
[Progress bar: total / max_total * 100% width, color by breach ratio]
```

Grid: `grid gap-4 sm:grid-cols-2 lg:grid-cols-3`

Progress bar color logic:
- `slaBreached / total > 0.3` → `bg-red-500`
- `slaBreached / total > 0.1` → `bg-amber-500`
- else → `bg-emerald-500`

## Section 2: SLA Performance Table

Data: `asmWorkloadApi.slaPerformance({ days })`

Columns:

| Column | Display |
|--------|---------|
| ASM | Avatar initials + name |
| Tickets | total count |
| SLA Compliance | % with colored badge (>=90%=green, >=70%=amber, <70%=red) |
| Avg FRT | formatted seconds (reuse fmtSeconds helper) |
| Escalated | count |
| Workload bar | visual bar `(total / maxTotal * 100)%` |

Sort by `total` descending by default.

## Days Filter

```typescript
const [days, setDays] = useState(7);

// Select: 7 days | 14 days | 30 days
<Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
  <SelectItem value="7">Last 7 days</SelectItem>
  <SelectItem value="14">Last 14 days</SelectItem>
  <SelectItem value="30">Last 30 days</SelectItem>
</Select>
```

## Data Fetching

```typescript
const { data: balance, isLoading: balanceLoading } = useQuery({
  queryKey: ['workload-balance', days],
  queryFn: () => asmWorkloadApi.balance({ days }),
});

const { data: performance } = useQuery({
  queryKey: ['workload-performance', days],
  queryFn: () => asmWorkloadApi.slaPerformance({ days }),
});
```

## Helper: fmtSeconds

```typescript
function fmtSeconds(s: number): string {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${(s / 3600).toFixed(1)}h`;
  return `${(s / 86400).toFixed(1)}d`;
}
```

## Empty States

- No ASMs: "No workload data for this period. ASMs are assigned in the Customers page."
- Single ASM with 0 tickets: still show card (helpful for monitoring).

## Implementation Steps

1. Rewrite `workload.tsx` with full implementation
2. Workload balance card grid (Section 1)
3. SLA performance table (Section 2)
4. Run `npx tsc --noEmit`

## Related Code Files

**Rewrite:**
- `apps/web/src/routes/_authenticated/workload.tsx`

**Reference:**
- `apps/web/src/routes/_authenticated/users.tsx` - table pattern
- `apps/web/src/routes/_authenticated/dashboard.tsx` - progress bar pattern

## Todo

- [ ] Rewrite `workload.tsx`
- [ ] Implement workload balance card grid
- [ ] Implement SLA performance table with progress bars
- [ ] Days filter working
- [ ] TypeScript check passes

## Success Criteria
- Workload page renders balance cards and performance table
- Days filter refreshes data
- Progress bars colored by breach ratio
- File under 200 lines

## Risk
- `asmWorkloadApi.balance()` and `slaPerformance()` may return empty array if no tickets with asmId set - show empty state rather than crashing
- `maxTotal` computation: `Math.max(...balance.map(b => b.total), 1)` - guard against 0
