# Code Review: Dashboard Fullstack Implementation

**Date:** 2026-05-21
**Plan:** `/plans/260521-0100-dashboard-fullstack-implementation/`
**Reviewer:** code-reviewer agent

---

## Scope

- **Files reviewed:** 26 files (9 backend, 17 frontend)
- **Lines analyzed:** ~1,800
- **Review focus:** All new/modified files per task brief
- **Build results:** API `tsc --noEmit` 0 errors; Web `npm run build` 0 errors (1 chunk size warning, non-blocking)
- **Updated plans:** `plans/260521-0100-dashboard-fullstack-implementation/plan.md`

---

## Overall Assessment

Implementation is structurally solid, follows existing architectural patterns, and both builds pass cleanly. Three functional issues found: (1) a field name mismatch between SLA KPI API response and frontend consumer causes timing metrics to always show 0, (2) new log tables (`ai_request_log`, `kb_query_log`) are never written to making AI provider stats and KB usage endpoints permanently empty, (3) ASM/tier filter params accepted by SLA KPI endpoint but silently ignored. Minor DOM safety issue in `downloadCsv`. All other code is clean and consistent with project standards.

---

## Critical Issues

None found.

---

## High Priority Findings

### H1 — SLA KPI field name mismatch: timing metrics always display 0

**Files:** `apps/web/src/components/dashboard/sla-section.tsx:40-42` vs `apps/api/src/modules/analytics/analytics-sla.service.ts:59-60`

Backend `getSlaKpi` returns `{ avgFrt: { seconds }, avgRt: { seconds } }`. Frontend reads:
```ts
kpi?.frtAvg?.seconds         // always undefined — key does not exist
kpi?.responseTimeAvg?.seconds // always undefined — key does not exist
kpi?.resolutionTimeAvg?.seconds // always undefined — key does not exist
```
All three SLA timing KPI cards display `0m` regardless of actual data.

**Fix:**
```ts
const frtAvg = kpi?.avgFrt?.seconds ?? 0;
const responseAvg = kpi?.avgRt?.seconds ?? 0;
// resolutionTimeAvg not returned by backend — remove or add field to backend
```

---

### H2 — Log tables never written to: `AiRequestLog` and `KbQueryLog` are always empty

**Files:** `apps/api/src/ai-engine/conversation-analyzer.service.ts`, `apps/api/src/modules/rag/services/hybrid-search.service.ts`

`AnalyticsAiService` queries both tables but no code writes to them. Confirmed: `grep prisma.aiRequestLog` and `grep prisma.kbQueryLog` return zero hits outside the analytics module. Result:
- `GET /analytics/ai/provider-stats` permanently returns `[]`
- `GET /analytics/kb/usage` permanently returns `{ totalQueries: 0, hitRate: 0, topArticles: [] }`

**Fix:** Add write instrumentation at the source:
- `ConversationAnalyzerService`: `await prisma.aiRequestLog.create({...})` after each LLM call
- `HybridSearchService`/`VectorSearchService`: `await prisma.kbQueryLog.create({...})` after each search

If deferred to a future phase, document explicitly in `phase-02` as a known gap.

---

### H3 — `getSlaKpi` ignores `asmId` and `tier` filter params

**File:** `apps/api/src/modules/analytics/analytics-sla.service.ts:44-63`

`getSlaKpi(orgId, query)` receives `query.asmId` and `query.tier` but queries `sla_tracking` without applying them. The frontend dashboard sends these filters expecting scoped results, but always gets org-wide SLA KPIs.

**Fix options:** Apply filters via a join to `jira_tickets` (which has `asmId`), or add a UI note that KPI cards are always org-wide scope.

---

## Medium Priority Improvements

### M1 — `downloadCsv`: anchor not appended to DOM before click (Firefox)

**File:** `apps/web/src/lib/api.ts:304-317`

The `<a>` element is created and `.click()`-ed without being appended to `document.body`. Works in Chrome, unreliable in Firefox/Safari.

**Fix:**
```ts
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(a.href);
```

---

### M2 — `downloadCsv` does not check HTTP response status

If the export endpoint returns 401 or 500, `resp.blob()` succeeds and delivers a corrupted file silently with no user feedback.

**Fix:** Add before blob conversion:
```ts
if (!resp.ok) throw new Error(`Export failed: ${resp.status}`);
```

---

### M3 — `WorkloadSection`: `asmId` in `queryKey` but not passed to `queryFn`

**File:** `apps/web/src/components/dashboard/workload-section.tsx:23-26`

```ts
queryKey: ["asm-workload-balance", asmId],  // asmId varies cache key
queryFn: () => asmWorkloadApi.balance(),    // but filter not sent to API
```

Cache stores separate entries per `asmId` but all return unfiltered data. Filtering is non-functional.

**Fix:**
```ts
queryFn: () => asmWorkloadApi.balance(asmId ? { asmId } : {})
```

---

### M4 — `getSince` private method duplicated across 4 analytics services

**Files:** `analytics-ai.service.ts:9`, `analytics-export.service.ts:9`, `analytics-tickets.service.ts:9`, `analytics-sla.service.ts:9`

Identical implementation in each. Violates DRY.

**Fix:** Extract to `apps/api/src/modules/analytics/analytics.utils.ts`:
```ts
export function getSince(days: number): Date {
  return new Date(Date.now() - days * 86400000);
}
```

---

### M5 — `getProviderStats`: N+1 query pattern

**File:** `apps/api/src/modules/analytics/analytics-ai.service.ts:22-31`

One additional `count()` query per provider to compute `successRate`. With N providers = N+1 total queries. Should be a single aggregation query:
```sql
SELECT provider, COUNT(*) calls, AVG(latency_ms) avg_latency,
  SUM(CASE WHEN success THEN 1 ELSE 0 END) success_count
FROM ai_request_log WHERE org... GROUP BY provider
```
Low impact while tables are empty; will matter once instrumentation (H2) is added.

---

### M6 — `documents.tsx`: runtime duck-typing instead of typed field

**File:** `apps/web/src/routes/_authenticated/documents.tsx:73-77`

```ts
{"description" in doc && (doc as Record<string, unknown>).description ? ...}
```

`KnowledgeBaseDoc` type should declare `description?: string` if the backend returns it, avoiding `in` operator guard.

---

## Low Priority Suggestions

### L1 — `AiSection`: derived `asmOverride` metric is misleading

**File:** `apps/web/src/components/dashboard/ai-section.tsx:32`

```ts
const asmOverride = ai?.asmOverrideRate ?? Math.max(0, 100 - aiResponseRate);
```

Fallback `100 - aiResponseRate` is not a meaningful proxy for "ASM Override Rate" — displays large numbers when AI rate is low for unrelated reasons. Should default to `0` or `"N/A"` when not in API response.

### L2 — `HealthDetailController` class name vs file name mismatch

**File:** `apps/api/src/modules/health/health.controller.ts`

Class is `HealthDetailController`, file is `health.controller.ts`. Inconsistency makes grep/navigation harder. Rename file to `health-detail.controller.ts` or simplify class name.

### L3 — Bundle size warning (non-blocking)

Web build reports `index-B6rx_UxH.js` at 1.23MB (gzip: 346KB). Pre-existing concern, not introduced by this change. Consider lazy-loading Recharts via `React.lazy` in a future optimization pass.

### L4 — `sla-section.tsx`: hardcoded "7 ngày" label for trend chart

**File:** `apps/web/src/components/dashboard/sla-section.tsx:75`

```ts
<p>Tuân thủ SLA 7 ngày (%)</p>
```

Label does not update when `days` prop changes (e.g., shows "7 ngày" even when 30-day filter selected).

**Fix:** `Tuân thủ SLA {days} ngày (%)`

---

## Positive Observations

- All new backend endpoints properly guarded with `JwtAuthGuard + RolesGuard`. No auth bypass risks.
- All raw SQL in `$queryRaw` uses tagged template literals — safe against SQL injection.
- `organizationId` scoping consistently applied in every query — no multi-tenancy leaks found.
- `AnalyticsQueryDto` has proper class-validator decorators: `@IsIn`, `@IsUUID`, `@Max(90)` — good input validation.
- `downloadCsv` correctly attaches JWT Authorization header.
- `health/detail` marked `@Public()` appropriately — no PII exposed, suitable for external monitoring.
- `KbSection` fires 5 queries in parallel via `useQuery` hooks — no sequential waterfall.
- All charts handle empty state gracefully — no crash on zero data.
- Vietnamese text is accurate and consistent across all new components. No translation errors detected.
- `routeTree.gen.ts` is up to date — all 3 new pages (`/ai-monitoring`, `/reports`, `/documents`) properly registered.
- Prisma schema models (`AiRequestLog`, `KbQueryLog`) correctly use `@db.Timestamptz`, proper indexes, and `@@map` naming convention.
- `AnalyticsExportService` CSV escaping handles commas, quotes, and newlines correctly.

---

## Recommended Actions (Prioritized)

1. **H1** — Fix field names in `sla-section.tsx` (`frtAvg` → `avgFrt`, `responseTimeAvg` → `avgRt`)
2. **H2** — Add write instrumentation in `ConversationAnalyzerService` and search service, OR document as Phase 8 follow-up
3. **H3** — Apply `asmId`/`tier` filters in `getSlaKpi` or add UI note
4. **M1+M2** — Fix `downloadCsv`: append to DOM + check `resp.ok`
5. **M3** — Pass `asmId` into `asmWorkloadApi.balance()` call
6. **M4** — Extract shared `getSince` to `analytics.utils.ts`
7. **L4** — Make "7 ngày" label dynamic with `days` prop

---

## Metrics

| Metric | Result |
|--------|--------|
| API TypeScript errors | 0 |
| Web build errors | 0 |
| Security issues (SQL injection, auth bypass) | 0 |
| Multi-tenancy leaks | 0 |
| High priority functional bugs | 3 (H1, H2, H3) |
| Medium improvements | 6 |
| Low suggestions | 4 |

---

## Unresolved Questions

1. Is instrumentation of `AiRequestLog`/`KbQueryLog` planned for a future phase, or was it an omission from this implementation?
2. Should `/health/detail` be rate-limited given it is `@Public()`?
3. Does `SlaTracking` model have an `asmId` column that could enable filtering in `getSlaKpi`?
