# Frontend Gap Analysis — Dashboard Implementation

## Existing Dashboard Components

All in `apps/web/src/components/dashboard/`:

| File | Lines | Purpose |
|------|-------|---------|
| `kpi-card.tsx` | 45 | Generic KPI card with icon, value, delta % |
| `sla-section.tsx` | 106 | SLA compliance trend chart + by-customer-group table |
| `ticket-section.tsx` | 99 | Ticket KPI bar chart + issue distribution pie |
| `workload-section.tsx` | 98 | ASM workload balance + SLA performance table |
| `ai-section.tsx` | 80 | AI response rate stats card (basic stats, no chart) |
| `kb-section.tsx` | 84 | KB doc count + recent docs list |
| `executive-section.tsx` | 101 | Top worst customers + SLA heatmap placeholder |

Dashboard route: `apps/web/src/routes/_authenticated/dashboard.tsx` (147 lines)
- Layout: header with refresh button, 6 KPI cards, then 6 sections in a 3-col grid
- No date range picker — `days` is hardcoded to `7`, no user control
- No notifications bell
- No filter bar (by ASM, tier, module)
- Queries: `analyticsApi.slaKpi`, `ticketKpi`, `aiOverview`, `slaRiskApi.counts`

## Existing API Client Methods

`apps/web/src/lib/api.ts` — already has:

- `authApi`: login, register, logout
- `usersApi`: list, me, updateMe, changePassword, get, create, update, remove
- `departmentsApi`: list, get, create, update, remove
- `ticketsApi`: list, stats, get, create, update, sync, remove, triggerConfig, updateTriggerConfig
- `kbApi`: list, get, create, update, remove
- `slaApi`: list, get, getDefault, create, update, setDefault, remove
- `schedulerApi`: status, trigger, enable
- `syncApi`: status, history, stats, trigger
- `dashboardApi`: metrics, health, syncStatus, syncHistory (legacy — unused in dashboard.tsx)
- `analyticsApi`: slaKpi, complianceTrend, byCustomerGroup, byAsm, topWorstCustomers, slaHeatmap, ticketKpi, issueDistribution, aiOverview, frtByModule
- `slaRiskApi`: countdowns, pendingAging, counts, tierTargets
- `customersApi`: list, get, create, update, remove, assignAsm, linkContact, unlinkContact
- `escalationsApi`: list, stats, create, resolve
- `asmWorkloadApi`: balance, slaPerformance, detail, tickets

## Existing Pages (routes)

Present: dashboard, conversations, conversations.$id, tickets, tickets.$id, tickets.new, kb, kb.$id, kb.new, kb.search, sla, scheduler, sync, triggers, users, users.$id, departments, settings, profile, customers, escalations, workload, playground

## Missing Frontend Components

### New Pages (no route file exists)
- `ai-monitoring.tsx` — dedicated AI engine monitoring page (chat logs, model stats, fallback chain status)
- `documents.tsx` or `reports.tsx` — if the mockup requires a standalone Reports/Export page beyond what `kb.tsx` covers
- `export.tsx` — data export UI (CSV/Excel download triggers)

Note: "AI Monitoring", "Documents", "Reports", "Export" are NOT in `app-sidebar.tsx` nav groups and have no route files. The sidebar only has: Dashboard, Conversations, Tickets, Customers, SLA, Escalations, Workload, Knowledge Base, Triggers, Scheduler, Sync, Settings, Users.

### Dashboard Header — Missing Sub-components
- **DateRangePicker** — `days` is hardcoded `7`, no component for user to pick date range
- **FilterBar** — no ASM / tier / module / priority filter controls wired to dashboard queries
- **NotificationsBell** — no notifications icon/dropdown in dashboard or sidebar header

### Dashboard Sections — Missing or Thin
- **SLA heatmap chart** — `executive-section.tsx` has a placeholder `<div>` for heatmap but no actual chart rendered; needs a proper heatmap visualization (e.g., recharts custom grid or a matrix chart)
- **AI detail chart** — `ai-section.tsx` shows numbers only; no trend line or model-breakdown chart
- **FRT by module chart** — `analyticsApi.frtByModule` exists but is never used in any component
- **Pending aging chart** — `slaRiskApi.pendingAging` exists but is never rendered anywhere on the dashboard
- **SLA countdown table** — `slaRiskApi.countdowns` exists but not shown on dashboard (only used in `sla.tsx` presumably)
- **Escalation stats widget** — `escalationsApi.stats` exists but not shown on dashboard
- **ASM detail drill-down** — `asmWorkloadApi.detail` + `asmWorkloadApi.tickets` unused; workload-section shows balance only

### Shared / Utility Components
- `DateRangePicker` component (none in `apps/web/src/components/`)
- `ExportButton` component for CSV/Excel downloads
- `FilterSelect` reusable filter dropdown
- Chart legend component (each section rolls its own inline)

## Missing API Client Methods

All necessary backend endpoints appear to already be mapped in `api.ts`. Specific gaps relative to a richer dashboard:

- `analyticsApi.asmDetail(asmId, q)` — maps to `/api/v1/asm-workload/:asmId/detail` (exists as `asmWorkloadApi.detail`, so this is a naming/placement issue, not a missing method)
- No `chatApi` / `aiMonitoringApi` methods — if an AI Monitoring page is needed it would require new backend endpoints AND new api.ts methods (e.g., chat history, model health)
- No export endpoint wrappers — e.g., `exportApi.tickets(q)`, `exportApi.sla(q)` for triggering CSV downloads

## Unresolved Questions

1. What exactly does the "dashboard design mockup" show for the 14+ missing sub-components? Without the mockup file the exact component list is inferred from sidebar nav and API surface.
2. Are "AI Monitoring", "Documents", "Reports", "Export" truly new pages or just new dashboard sections?
3. Does the AI Monitoring page require new backend endpoints (chat logs, model latency metrics) not yet in the API?
4. Is `dashboardApi` (legacy `/api/v1/admin/dashboard/*`) still active/needed, or fully replaced by `analyticsApi`?
5. The `playground.tsx` route exists as untracked — is this the AI chat playground that replaces an AI Monitoring page?
