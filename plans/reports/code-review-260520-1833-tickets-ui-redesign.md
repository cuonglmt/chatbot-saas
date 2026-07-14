# Code Review: Tickets UI Redesign
**Date:** 2026-05-20 18:33
**Reviewer:** code-reviewer
**Plan:** plans/260520-1600-asm-frontend/

---

## Code Review Summary

### Scope
- Files reviewed: 8 (6 new components + tickets.tsx rewrite + api-types.ts)
- Lines of code analyzed: ~1,614 total
- Review focus: new/changed files only (session scope)
- Updated plans: plans/260520-1600-asm-frontend/plan.md (see end of report)

### Overall Assessment

The decomposition from a 949-line monolith into 6 focused components is solid. Component APIs are clean, prop interfaces are well-defined, and data flow from filters/tabs through `queryParams` is correct. TypeScript types are adequate. No security issues. The main concerns are: `tickets.tsx` is still 659 lines (well over the 200-line project rule), two DRY violations with duplicated constants, one subtle filter-state conflict bug, missing `React` import in two components using JSX types, and weak accessibility in the interactive table.

---

### Critical Issues

None (no security vulnerabilities, no data loss risks, no breaking API mismatches).

---

### High Priority Findings

#### H1 — `tickets.tsx` exceeds 200-line file size rule (659 lines)
`TicketDetailSheet` (~145 lines) and `CreateTicketDialog` (~80 lines) plus their 6 helper components/constants are still inlined. The project rule in `plan.md` explicitly states every route file must stay under 200 lines. Extracting `TicketDetailSheet` + helpers to `apps/web/src/components/tickets/ticket-detail-sheet.tsx` and `CreateTicketDialog` to `apps/web/src/components/tickets/ticket-create-dialog.tsx` would bring `tickets.tsx` to ~100 lines.

#### H2 — Filter-state conflict: tab overrides silently overwrite user filter state (tickets.tsx:102-105)
```ts
// inside queryParams useMemo — tab overrides
if (activeTab === "sla_risk") params.slaRisk = "at_risk";
if (activeTab === "waiting") params.status = "waiting_customer";
if (activeTab === "escalated") params.slaRisk = "breached";
if (activeTab === "pending") { params.status = "open"; params.sortBy = "createdAt"; ... }
```
When the user has `filters.status = "in progress"` and then clicks the "SLA Risk" tab, the tab's `slaRisk` override is applied on top of the existing status filter. This can produce a query like `status=in_progress&slaRisk=at_risk` — possibly intended — but the filter bar still shows the old status value, misleading the user. Additionally, `"escalated"` tab maps to `slaRisk=breached`, but the design calls for "Escalated" to be a distinct concept (tickets with `escalated=true` in metadata). The mapping is semantically wrong.

#### H3 — `activeFilter` mismatch between stat cards and tab keys
`TicketStatCards` receives `activeFilter={activeTab}` (tickets.tsx:194). The stat card for "Open" has key `"open"` and the one for "In Progress" has key `"in progress"`. Clicking these calls `handleStatCardClick` which sets `activeTab("all")` — so `activeFilter` never equals `"open"` or `"in progress"`, meaning those two stat cards never render with `ring-2 ring-primary` active state. The `active` prop on StatCard is functionally broken for those two.

---

### Medium Priority Improvements

#### M1 — DRY violation: `PRIORITIES` constant duplicated
`ticket-table.tsx` (line 28-34) defines `PRIORITIES` as a `Record<string, ...>` with Vietnamese labels. `tickets.tsx` (line 270-276) re-defines `PRIORITIES` as an array with English labels for the Create/Edit forms. These are different shapes serving different purposes, but the core priority values (`Highest/High/Medium/Low/Lowest`) and icons are duplicated. Extract to a shared `src/lib/ticket-constants.ts`.

#### M2 — DRY violation: `cleanSummary` duplicated
Defined identically in `ticket-table.tsx:52-54` and `tickets.tsx:297-299`. Move to a shared util.

#### M3 — `detectModuleFromKey` vs `detectFromKey` — two near-identical functions
`ticket-table.tsx:76-81` (`detectModuleFromKey`) returns module codes; `tickets.tsx:589-594` (`detectFromKey`) returns project prefix strings. They share the same key-prefix logic and could share a base helper.

#### M4 — Hardcoded Jira domain in `ticket-table.tsx:312`
```ts
window.open(`https://gosmartlog.atlassian.net/browse/${t.jiraIssueKey}`, "_blank")
```
`JIRA_DOMAIN` is already defined in `tickets.tsx:57` but not accessible in `ticket-table.tsx`. Either pass it as a prop or move the constant to a shared location. Hardcoded tenant domain is a maintenance risk.

#### M5 — Hardcoded `JIRA_PIC` assignee ID in `CreateTicketDialog` (tickets.tsx:459)
```ts
const JIRA_PIC = "712020:35020ab3-311c-4aeb-a1f5-ae0c2d723c63";
```
This is a real Jira user GUID baked into the frontend. Should come from user context (`currentUser.jiraId`) or org settings, not be hardcoded.

#### M6 — `ticket-table.tsx` is 321 lines — over project limit
`TicketRow` (~135 lines) could be extracted to its own file or at minimum the constants block moved to `ticket-constants.ts`, bringing the file under 200 lines.

#### M7 — `ticket-sidebar.tsx` is exactly 200 lines — borderline
The sidebar bundles 4 independent query/card pairs. Acceptable as-is but extracting `SlaRiskCard`, `PendingAgingCard`, `IssueDistributionCard`, `AiOverviewCard` into sub-components would improve testability.

#### M8 — `queryKey: ["sla-risk-countdowns"]` in `TicketSidebar` misses the `limit` parameter
```ts
queryKey: ["sla-risk-countdowns"],
queryFn: () => slaRiskApi.countdowns({ limit: "5" }),
```
The limit `"5"` is part of the query but not in the key. If another component calls `slaRiskApi.countdowns({ limit: "10" })` with the same key, it will get stale data. Should be `["sla-risk-countdowns", { limit: 5 }]`.

#### M9 — `sortBy` prop conflict between `TicketTabs` and `TicketTable`
`TicketTabs` receives `sortBy` string and `onSortChange(value: string)` — used for the sort Select dropdown. `TicketTable` also receives `sortBy` / `onSortChange(field: string)` for column header clicks. Both fire `setSortBy`, but the "pending" tab override (`params.sortBy = "createdAt"`) in `queryParams` bypasses state — the header sort indicator will show `sortBy` from state, not the override. Minor visual inconsistency.

---

### Low Priority Suggestions

#### L1 — Missing `React` import for `React.ReactNode` type references
`ticket-stat-cards.tsx:16` and `ticket-table.tsx:28` use `React.ReactNode` in type annotations without importing React. In React 19 + Vite with automatic JSX transform this does not cause a runtime error, but TypeScript strict mode will flag it if `@types/react` is configured without global `React` namespace. Safer to use `import type { ReactNode } from "react"` instead.

#### L2 — `key={i}` on list items in `ticket-sidebar.tsx`
```tsx
riskItems.map((item: Record<string, unknown>, i: number) => (
  <div key={i} ...>
```
Index keys are fine for static lists but these items reorder on SLA countdown changes, causing incorrect reconciliation. `item.jiraIssueKey` (already accessed on line 88) makes a stable key.

#### L3 — `key={i}` on Pie `Cell` items in `ticket-sidebar.tsx:145`
Same issue — `key={d.name}` is available and preferred.

#### L4 — Accessible labels missing on interactive elements

- `SortHeader` renders a `<button>` with no `aria-label` and no `aria-sort` attribute — screen readers cannot identify sort direction.
- The actions `DropdownMenuTrigger` button has `<MoreVertical>` icon only, no `aria-label="Ticket actions"`.
- `StatCard` is a `<Card onClick>` (a `<div>`) with no `role="button"` or `tabIndex`, preventing keyboard activation.
- `TicketRow` `<tr onClick>` has no `role` or `tabIndex`.

#### L5 — `formatRelative` in `ticket-table.tsx` has no locale support and uses unaccented Vietnamese
Vietnamese strings are consistently unaccented throughout all components (`"Vua xong"`, `"phut truoc"` etc.) — consistent with the codebase style, so this is not a defect, just a note for future i18n work.

#### L6 — `getPageNumbers` edge case: `totalPages === 1`
When `totalPages === 1`, the function returns `[1]` (correct) but the prev/next buttons still render. The pagination bar is shown only when `list.length > 0`, but if `pageSize=50` and `total=3`, the pagination bar shows with non-functional prev/next — low impact but visually noisy. Consider hiding the entire pagination component when `totalPages <= 1`.

#### L7 — `"7 ngay qua"` date-range button is non-functional
The header button (tickets.tsx:183-186) renders a "7 ngay qua" label but has no `onClick` or state connection. It does not filter anything. Either wire it to a `days` state that feeds `TicketSidebar days={days}` or remove it.

#### L8 — `"Xem tat ca"` and `"Xem chi tiet"` links in sidebar are non-functional `<span>`s
```tsx
<span className="text-xs text-primary cursor-pointer hover:underline">Xem tat ca</span>
```
No `onClick`, no navigation. Should be `<Link>` or `<button>` with a handler, or removed until implemented.

#### L9 — `num()` helper in `ticket-sidebar.tsx` is a local utility that could live in a shared utils file
Minor — but if it's ever needed elsewhere, having it inline causes duplication.

---

### Positive Observations

- Clean decomposition: each component has a single clear responsibility.
- `queryParams` `useMemo` in `tickets.tsx` is the right pattern — single source of truth for API params.
- `TicketPagination.getPageNumbers` is well-implemented with proper ellipsis logic.
- `formatSlaCountdown` with urgency color thresholds is pragmatic and readable.
- `handleSortColumn` toggle logic (same field → flip order, new field → default desc) is correct.
- `DEFAULT_FILTERS` constant prevents stale object references across resets — good practice.
- `useEffect` in `TicketDetailSheet` using `initialized` ID to avoid re-sync on re-renders is clever.
- `refetchInterval: 60000` on SLA risk countdowns is appropriate for live data.
- `e.stopPropagation()` on the actions cell correctly prevents row click from triggering.
- `TicketStatCards` safe division `const total = stats.total || 1` prevents divide-by-zero.
- `api-types.ts` additions are well-typed with optional ASM fields using `| null`.

---

### Recommended Actions

1. **(H1)** Extract `TicketDetailSheet` + its 6 helper components/constants to `ticket-detail-sheet.tsx` and `CreateTicketDialog` to `ticket-create-dialog.tsx`. Brings `tickets.tsx` to ~100 lines.
2. **(H2)** Fix "escalated" tab query: use a dedicated `escalated=true` query param rather than `slaRisk=breached`. Decide if tab overrides should also reset conflicting filter state.
3. **(H3)** Fix stat card `active` indicator: either pass a separate `activeStatFilter` state or derive the active key from `filters.status`/`filters.slaRisk` rather than `activeTab`.
4. **(M1+M2+M3)** Create `src/lib/ticket-constants.ts` with shared `PRIORITIES`, `cleanSummary`, and key-detection helper. Update `ticket-table.tsx` and `tickets.tsx` to import from it.
5. **(M4)** Move `JIRA_DOMAIN` to a shared constant (e.g., org settings or env var) and import it in `ticket-table.tsx`.
6. **(M5)** Replace hardcoded `JIRA_PIC` with `currentUser.jiraId` from auth context or org settings.
7. **(M8)** Fix `queryKey` in `TicketSidebar` to include `{ limit: 5 }`.
8. **(L2+L3)** Replace index keys with stable IDs in sidebar list items.
9. **(L4)** Add `role="button" tabIndex={0} onKeyDown` to `StatCard` and `TicketRow`; add `aria-label` to icon-only buttons; add `aria-sort` to `SortHeader`.
10. **(L6)** Hide `TicketPagination` when `totalPages <= 1`.
11. **(L7+L8)** Either wire the "7 ngay qua" button and sidebar "Xem" links to real actions, or remove them.

---

### Metrics

| Metric | Value |
|--------|-------|
| Type Coverage | Strong — all props typed, minor `React.ReactNode` namespace issue |
| Linting Issues | ~3 warnings expected (React namespace, index keys) |
| Largest file | `tickets.tsx` 659 lines (limit: 200) |
| Files over 200 lines | 2 (`tickets.tsx` 659, `ticket-table.tsx` 321) |
| Duplicate code blocks | 3 (`PRIORITIES`, `cleanSummary`, key-detection) |
| Accessibility gaps | 4 interactive elements missing keyboard/ARIA |
| Hardcoded credentials | 1 (`JIRA_PIC` Jira user GUID) |

---

### Plan Status Update

The Tickets page redesign was implemented as part of the ASM Frontend plan. The plan file (`plans/260520-1600-asm-frontend/plan.md`) does not include an explicit "Tickets page redesign" phase — this work appears to be supplemental to the listed phases. Phases 1-6 listed in the plan remain at `pending` status per the plan file. The tickets redesign itself is functionally complete with the issues noted above.

---

### Unresolved Questions

1. Should the "Escalated" tab filter on `slaRisk=breached` (current) or on a metadata field `escalated=true` — what does the backend actually support for this filter?
2. Is `JIRA_PIC` intentionally hardcoded as a temporary measure, or was it missed during implementation?
3. The `"7 ngay qua"` date range button — is this meant to filter the sidebar `days` prop, the main ticket list, or both? The sidebar already receives `days={7}` hardcoded regardless.
