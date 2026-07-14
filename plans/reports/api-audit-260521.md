# Frontend API Audit Report
**Date:** 2026-05-21
**Scope:** All `apps/web/src/lib/api.ts` calls audited against `apps/api` backend controllers
**Mock mode:** `VITE_MOCK_API=false` in `.env` — real API always used (mock is dead code unless env is flipped)

---

## 1. Mock Mode Analysis

### `isMockMode()` behavior
- Defined in `mock-api.ts` line 13: returns `import.meta.env.VITE_MOCK_API === "true"`
- `.env` has `VITE_MOCK_API=false` — mock mode is **disabled in all environments**
- `VITE_API_URL=` (empty) — requests go through Vite proxy (`/api -> localhost:3000`)

### APIs that have `isMockMode()` branches (dead code with current .env):
| API | Methods with mock fallback |
|-----|---------------------------|
| `authApi` | `login`, `register` |
| `usersApi` | `list`, `me`, `updateMe`, `changePassword`, `get`, `create`, `update`, `remove` |

### APIs with NO mock fallback (always real API):
`departmentsApi`, `ticketsApi`, `kbApi`, `slaApi`, `schedulerApi`, `syncApi`, `dashboardApi`, `analyticsApi`, `slaRiskApi`, `customersApi`, `escalationsApi`, `healthApi`, `asmWorkloadApi`

---

## 2. Full Endpoint Audit

Legend: **OK** = endpoint exists and format matches | **MISMATCH** = format problem | **MISSING_BACKEND** = no backend route found | **MOCK_ONLY** = no real API call | **PARTIAL** = works but with caveats

---

### authApi

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `login` | POST `/api/v1/auth/login` | `auth.controller.ts` `@Post('login')` | **OK** | Returns `{accessToken, refreshToken, user}` — matches `AuthResponse` type |
| `register` | POST `/api/v1/auth/register` | `auth.controller.ts` `@Post('register')` | **OK** | Same shape |
| `logout` | (client-only) | N/A | **OK** | Just clears localStorage tokens, no HTTP call |

---

### usersApi

Backend: `UsersController` prefix `users`, returns `{data, pagination}` from `list()`, plain object from CRUD.

| Method | Frontend URL | Backend route | Frontend Expected | Backend Actual | Status |
|--------|-------------|---------------|-------------------|----------------|--------|
| `list` | GET `/api/v1/users` | `@Get()` | `PaginatedResponse<User>` = `{data, pagination{page,pageSize,total,totalPages}}` | `{data, pagination{total,page,pageSize,totalPages}}` | **OK** |
| `me` | GET `/api/v1/users/me` | `@Get('me')` | `User` | `UserResponseDto` (plain object) | **OK** |
| `updateMe` | PATCH `/api/v1/users/me` | `@Patch('me')` | `User` | `UserResponseDto` | **OK** |
| `changePassword` | POST `/api/v1/users/me/change-password` | `@Post('me/change-password')` | `void` | `void` (204) | **OK** |
| `get` | GET `/api/v1/users/:id` | `@Get(':id')` | `User` | `UserResponseDto` | **OK** |
| `create` | POST `/api/v1/users` | `@Post()` | `User` | `UserResponseDto` | **OK** |
| `update` | PATCH `/api/v1/users/:id` | `@Patch(':id')` | `User` | `UserResponseDto` | **OK** |
| `remove` | DELETE `/api/v1/users/:id` | `@Delete(':id')` | `void` | `void` (204) | **OK** |

---

### departmentsApi

Backend: `DepartmentsController` prefix `departments`. No mock fallback.

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `list` | GET `/api/v1/departments` | `@Get()` | **OK** | Backend returns `{data, pagination}` via service |
| `get` | GET `/api/v1/departments/:id` | `@Get(':id')` | **OK** | |
| `create` | POST `/api/v1/departments` | `@Post()` | **OK** | |
| `update` | PATCH `/api/v1/departments/:id` | `@Patch(':id')` | **OK** | |
| `remove` | DELETE `/api/v1/departments/:id` | `@Delete(':id')` | **OK** | 204 no content |

---

### ticketsApi

Backend: `JiraTicketController` prefix `jira/tickets`. The `list` endpoint returns `{success, ...result}` where result = `{data, total, page, limit, totalPages}`.

| Method | Frontend URL | Backend route | Frontend Expected | Backend Actual | Status |
|--------|-------------|---------------|-------------------|----------------|--------|
| `list` | GET `/api/v1/jira/tickets` | `@Get()` | Normalizes to `{data, pagination}` | `{success, data, total, page, limit, totalPages}` | **OK** (normalization in api.ts correctly maps `res.data`, `res.page`, `res.limit`, `res.total`, `res.totalPages`) |
| `stats` | GET `/api/v1/jira/tickets/stats` | `@Get('stats')` | `TicketStats` via `unwrap()` | `{success, data: {total,open,inProgress,completed}}` | **MISMATCH** — frontend `TicketStats` type has `waitingCustomer`, `slaRisk`, `escalated`, `pendingTooLong` fields, but backend `getStats()` only returns `{total, open, inProgress, completed}`. Missing fields render as `undefined`. |
| `get` | GET `/api/v1/jira/tickets/:id` | `@Get(':id')` | `JiraTicket` via `unwrap()` | `{success, data: JiraTicket}` | **OK** (`unwrap()` extracts `.data`) |
| `create` | POST `/api/v1/jira/tickets` | `@Post()` | `JiraTicket` via `unwrap()` | `{success, data: JiraTicket, message}` | **OK** |
| `update` | PATCH `/api/v1/jira/tickets/:id` | `@Patch(':id')` | `JiraTicket` via `unwrap()` | `{success, data: JiraTicket, message}` | **OK** |
| `sync` | PATCH `/api/v1/jira/tickets/:id/sync` | `@Patch(':id/sync')` | `JiraTicket` | `{success, data: JiraTicket, message}` | **MISMATCH** — frontend typed as `JiraTicket` directly (no `unwrap()`), but backend wraps in `{success, data}`. Returns the wrapper object, not the ticket. |
| `remove` | DELETE `/api/v1/jira/tickets/:id` | `@Delete(':id')` | `void` | `void` (204) | **OK** |
| `triggerConfig` | GET `/api/v1/jira/tickets/config/trigger` | `@Get('config/trigger')` | `Record<string,unknown>` | `{success, data: config}` | **PARTIAL** — frontend uses raw `triggerConfig` object as `config`. The `configToRules()` in triggers page reads `config.rules`, `config.autoCreateOnKeywords`, etc. But backend returns `{success, data: {...actual_config...}}`. Frontend code reads `triggerConfig.rules` but actual config is at `triggerConfig.data.rules`. Will always get `undefined` rules. |
| `updateTriggerConfig` | PATCH `/api/v1/jira/tickets/config/trigger` | `@Patch('config/trigger')` | `void` | `{success, data, message}` | **OK** (return value unused) |

---

### kbApi

Backend: `KnowledgeBaseController` prefix `knowledge-base`. Returns `{success, data}` for create/get/update, and `{data, pagination}` for list.

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `list` | GET `/api/v1/knowledge-base` | `@Get()` | **OK** | Backend returns `PaginatedKnowledgeBase = {data, pagination}` — matches frontend `PaginatedResponse<KnowledgeBaseDoc>` |
| `get` | GET `/api/v1/knowledge-base/:id` | `@Get(':id')` | **MISMATCH** | Backend returns `{success, data: KnowledgeBaseDoc}`, frontend types as `KnowledgeBaseDoc` directly. Pages that use `kbApi.get()` will receive the wrapper object, not the document. |
| `create` | POST `/api/v1/knowledge-base` | `@Post()` | **MISMATCH** | Same as above — backend wraps in `{success, data}`, frontend types as `KnowledgeBaseDoc`. |
| `update` | PATCH `/api/v1/knowledge-base/:id` | `@Patch(':id')` | **MISMATCH** | Same issue. |
| `remove` | DELETE `/api/v1/knowledge-base/:id` | `@Delete(':id')` | **OK** | 204 no content |

---

### slaApi

Backend: `SlaPoliciesController` prefix `sla-policies`. Returns plain objects/arrays directly (no wrapper).

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `list` | GET `/api/v1/sla-policies` | `@Get()` | **OK** | Returns array directly |
| `get` | GET `/api/v1/sla-policies/:id` | `@Get(':id')` | **OK** | |
| `getDefault` | GET `/api/v1/sla-policies/default` | `@Get('default')` | **OK** | |
| `create` | POST `/api/v1/sla-policies` | `@Post()` | **OK** | |
| `update` | PATCH `/api/v1/sla-policies/:id` | `@Patch(':id')` | **OK** | |
| `setDefault` | PATCH `/api/v1/sla-policies/:id/set-default` | `@Patch(':id/set-default')` | **OK** | 204 no content |
| `remove` | DELETE `/api/v1/sla-policies/:id` | `@Delete(':id')` | **OK** | 204 no content |

---

### schedulerApi

Backend: `TicketSchedulerController` prefix `scheduler`.

| Method | Frontend URL | Backend route | Frontend Expected | Backend Actual | Status |
|--------|-------------|---------------|-------------------|----------------|--------|
| `status` | GET `/api/v1/scheduler/status` | `@Get('status')` | `SchedulerStatus = {enabled, lastRunAt, nextRunAt, lastRunResult, cronExpression}` | `getStatus()` returns same shape (backend `SchedulerStatus` interface matches) | **OK** |
| `trigger` | POST `/api/v1/scheduler/trigger` | `@Post('trigger')` | `void` | `{success, result}` | **OK** (return value unused in frontend) |
| `enable` | POST `/api/v1/scheduler/enable` | `@Post('enable')` | `void` | `{success, enabled}` | **OK** (return value unused) |

---

### syncApi

Backend: `SyncStatusController` prefix `sync` (JWT-guarded, admin-only). `trigger` goes to `ChatwootSyncController` prefix `admin/chatwoot/sync`.

| Method | Frontend URL | Backend route | Frontend Expected | Backend Actual | Status |
|--------|-------------|---------------|-------------------|----------------|--------|
| `status` | GET `/api/v1/sync/status` | `@Get('status')` | `SyncStatus = {isRunning, currentJobId, timestamp}` | `{isRunning, currentJobId, timestamp}` | **OK** |
| `history` | GET `/api/v1/sync/history` | `@Get('history')` | `{history: SyncHistoryEntry[], lastSuccessfulSync: string\|null}` | `{history: SyncExecution[], lastSuccessfulSync}` | **PARTIAL** — field names differ. Backend history entries have `conversationsSync`, `messagesSync`, `durationMs`, `status`. Frontend `SyncHistoryEntry` type declares `conversationsFetched`, `conversationsUpdated`, `messagesFetched`, `errors`. The sync.tsx page handles this with `??` fallbacks (`r.conversationsSync ?? r.conversationsFetched`), so UI doesn't crash, but the type definition in `api-types.ts` is stale/incorrect relative to actual backend shape. |
| `stats` | GET `/api/v1/sync/stats` | `@Get('stats')` | `SyncStats = {organizationId, statistics, timestamp}` | `{organizationId, statistics: {total,completed,failed,running,...}, timestamp}` | **OK** |
| `trigger` | POST `/api/v1/admin/chatwoot/sync` | `ChatwootSyncController @Post()` | `void` | Various result shapes | **PARTIAL** — frontend sends `{inboxId?, limit?}` but backend requires either `inboxId` in body OR `?all=true` query param. Without either, backend returns `{success: false, error: "Either provide..."}`. Frontend never passes `?all=true`. If no `inboxId` provided (which is the case in `sync.tsx`), sync will silently fail with `{success: false}`. |

---

### dashboardApi

Backend: `DashboardController` prefix `admin/dashboard`, protected by `AdminAuthGuard` (API key, **not JWT**).

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `metrics` | GET `/api/v1/admin/dashboard/metrics` | `@Get('metrics')` | **MISMATCH** | Uses `AdminAuthGuard` (needs `x-admin-api-key` header or `?api_key=` query), not JWT. Frontend sends JWT Bearer token. Will get 401 in production (dev allows if no API key configured). |
| `health` | GET `/api/v1/admin/dashboard/health` | `@Get('health')` | **MISMATCH** | Same auth issue. |
| `syncStatus` | GET `/api/v1/admin/dashboard/sync/status` | `@Get('sync/status')` | **MISMATCH** | Same auth issue. |
| `syncHistory` | GET `/api/v1/admin/dashboard/sync/history` | `@Get('sync/history')` | **MISMATCH** | Same auth issue. |

**Note:** `dashboardApi` is not used by any route file found in the audit. It is defined in `api.ts` but not imported anywhere in `_authenticated/` routes. Dead API definition.

---

### analyticsApi

Backend: `AnalyticsController` + `AnalyticsExtendedController`, both prefix `analytics`, JWT-guarded.

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `slaKpi` | GET `/api/v1/analytics/sla/kpi` | `@Get('sla/kpi')` | **OK** | Returns plain object (no wrapper) |
| `complianceTrend` | GET `/api/v1/analytics/sla/compliance-trend` | `@Get('sla/compliance-trend')` | **OK** | Returns array |
| `byCustomerGroup` | GET `/api/v1/analytics/sla/by-customer-group` | `@Get('sla/by-customer-group')` | **OK** | Returns array |
| `byAsm` | GET `/api/v1/analytics/sla/by-asm` | `@Get('sla/by-asm')` | **OK** | Returns array |
| `topWorstCustomers` | GET `/api/v1/analytics/sla/top-worst-customers` | `@Get('sla/top-worst-customers')` | **OK** | Returns array |
| `slaHeatmap` | GET `/api/v1/analytics/sla/heatmap` | `@Get('sla/heatmap')` | **MISMATCH** | Frontend expects `{grid, days, hours}`. Backend `getSlaHeatmap()` — need to verify return shape. Sla.tsx passes `heatmap ?? []` to `SlaHeatmap` component expecting an array, but frontend `analyticsApi.slaHeatmap()` types it as `{grid, days, hours}`. Inconsistent — one of page usage or api.ts return type is wrong. |
| `ticketKpi` | GET `/api/v1/analytics/tickets/kpi` | `@Get('tickets/kpi')` | **OK** | Backend returns `{total, open:{count,pct}, inProgress:{count,pct}, ...}`. Frontend uses `as Record<string,unknown>` — loosely typed, no crash. |
| `issueDistribution` | GET `/api/v1/analytics/tickets/distribution` | `@Get('tickets/distribution')` | **OK** | Returns `{category, count, percentage}[]` |
| `aiOverview` | GET `/api/v1/analytics/tickets/ai-overview` | `@Get('tickets/ai-overview')` | **OK** | Returns plain object |
| `frtByModule` | GET `/api/v1/analytics/tickets/frt-by-module` | `@Get('tickets/frt-by-module')` | **OK** | Returns array |
| `aiProviderStats` | GET `/api/v1/analytics/ai/provider-stats` | `@Get('ai/provider-stats')` in `AnalyticsExtendedController` | **OK** | Returns `{provider, calls, avgLatencyMs, successRate}[]` — matches page usage |
| `aiConfidenceDist` | GET `/api/v1/analytics/ai/confidence-distribution` | `@Get('ai/confidence-distribution')` | **OK** | |
| `aiTakeoverTrend` | GET `/api/v1/analytics/ai/takeover-trend` | `@Get('ai/takeover-trend')` | **OK** | |
| `recurringTickets` | GET `/api/v1/analytics/tickets/recurring` | `@Get('tickets/recurring')` in `AnalyticsExtendedController` | **OK** | |
| `hourlyVolume` | GET `/api/v1/analytics/tickets/hourly-volume` | `@Get('tickets/hourly-volume')` | **OK** | |
| `kbUsage` | GET `/api/v1/analytics/kb/usage` | `@Get('kb/usage')` | **OK** | |

---

### slaRiskApi

Backend: `SlaRiskController` prefix `sla-risk`, JWT-guarded.

| Method | Frontend URL | Backend route | Frontend Expected | Backend Actual | Status |
|--------|-------------|---------------|-------------------|----------------|--------|
| `countdowns` | GET `/api/v1/sla-risk/countdowns` | `@Get('countdowns')` | `{data: Array, total: number}` | Returns plain array (not wrapped in `{data, total}`) | **MISMATCH** — `slaRiskService.getCountdowns()` returns a plain array. Frontend types it as `{data: Array, total: number}`. Code that accesses `.data` or `.total` on the result will get `undefined`. |
| `pendingAging` | GET `/api/v1/sla-risk/pending-aging` | `@Get('pending-aging')` | `{buckets: Record<string,number>, tickets: Array}` | `{buckets: Record<string,number>, total: number}` | **MISMATCH** — Backend returns `{buckets, total}` (no `tickets` field). Frontend type expects `tickets` array which does not exist. |
| `counts` | GET `/api/v1/sla-risk/counts` | `@Get('counts')` | `Record<string, number>` | `{on_track, at_risk, breached, pending_too_long}` | **OK** — types match, keys match. Used correctly in dashboard (`risk?.pending_too_long`). |
| `tierTargets` | GET `/api/v1/sla-risk/tier-targets` | `@Get('tier-targets')` | `Record<string, unknown>` | `{frt: {strategic,key,medium,small}, rt: {strategic,key,medium,small}}` | **OK** |

---

### customersApi

Backend: `CustomersController` prefix `customers`, JWT-guarded. Service returns `{data, pagination}` for list.

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `list` | GET `/api/v1/customers` | `@Get()` | **OK** | Returns `{data, pagination}` — matches `PaginatedResponse` |
| `get` | GET `/api/v1/customers/:id` | `@Get(':id')` | **OK** | Returns plain customer object |
| `create` | POST `/api/v1/customers` | `@Post()` | **OK** | |
| `update` | PATCH `/api/v1/customers/:id` | `@Patch(':id')` | **OK** | |
| `remove` | DELETE `/api/v1/customers/:id` | `@Delete(':id')` | **OK** | 204 |
| `assignAsm` | PATCH `/api/v1/customers/:id/assign-asm` | `@Patch(':id/assign-asm')` | **OK** | |
| `linkContact` | POST `/api/v1/customers/:id/contacts/:contactId` | `@Post(':id/contacts/:contactId')` | **OK** | 204 |
| `unlinkContact` | DELETE `/api/v1/customers/:id/contacts/:contactId` | `@Delete(':id/contacts/:contactId')` | **OK** | 204 |

---

### escalationsApi

Backend: `EscalationsController` prefix `escalations`, JWT-guarded. Service returns `{data, pagination}` for list, plain object for stats.

| Method | Frontend URL | Backend route | Frontend Expected | Backend Actual | Status |
|--------|-------------|---------------|-------------------|----------------|--------|
| `list` | GET `/api/v1/escalations` | `@Get()` | `PaginatedResponse<Record>` | `{data, pagination{total,page,pageSize,totalPages}}` | **OK** — shape matches |
| `stats` | GET `/api/v1/escalations/stats` | `@Get('stats')` | `Record<string,unknown>` | `{total, active, byReason:{sla_breach, pending_too_long, manual, ai_low_confidence}}` | **OK** — page accesses `stats?.total`, `stats?.active`, `stats?.byReason?.sla_breach` etc., all match |
| `create` | POST `/api/v1/escalations` | `@Post()` | `Record<string,unknown>` | plain `escalation` object | **OK** |
| `resolve` | PATCH `/api/v1/escalations/:id/resolve` | `@Patch(':id/resolve')` | `Record<string,unknown>` | plain `escalation` object | **OK** |

---

### healthApi

Backend: `HealthDetailController` prefix `health`, `@Public()` decorator.

| Method | Frontend URL | Backend route | Status | Notes |
|--------|-------------|---------------|--------|-------|
| `detail` | GET `/api/v1/health/detail` | `@Get('detail')` | **OK** | Returns `{uptime, db:{ok,latencyMs}}` — exact match to frontend type |

---

### asmWorkloadApi

Backend: `AsmWorkloadController` prefix `asm-workload`, JWT-guarded.

| Method | Frontend URL | Backend route | Frontend Expected | Backend Actual | Status |
|--------|-------------|---------------|-------------------|----------------|--------|
| `balance` | GET `/api/v1/asm-workload/balance` | `@Get('balance')` | `Array<Record>` | `AsmWorkloadItem[]` = `{asmId, asmName, asmEmail, totalTickets, openTickets, inProgressTickets, waitingCustomer, done, managedCustomers}[]` | **OK** — page accesses these exact fields |
| `slaPerformance` | GET `/api/v1/asm-workload/sla-performance` | `@Get('sla-performance')` | `Array<Record>` | `{asmId, asmName, totalTickets, compliancePct, breachedCount, escalatedCount}[]` | **OK** — page accesses these exact fields |
| `detail` | GET `/api/v1/asm-workload/:asmId/detail` | `@Get(':asmId/detail')` | `Record<string,unknown>` | object | **OK** |
| `tickets` | GET `/api/v1/asm-workload/:asmId/tickets` | `@Get(':asmId/tickets')` | `Record<string,unknown>` | object | **OK** |

---

### Non-api.ts direct calls (playground.tsx)

`playground.tsx` uses `apiRequest` directly:
- `POST /api/v1/chat/playground` — backend `ChatController @Post('playground')` exists. **OK**

---

### downloadCsv (reports.tsx)

`reports.tsx` calls `downloadCsv('/api/v1/analytics/export/tickets', ...)` and `/api/v1/analytics/export/sla`.
- Backend: `AnalyticsExtendedController @Get('export/tickets')` and `@Get('export/sla')` — **OK**, both exist.

---

## 3. Summary of Issues

### Critical (MISMATCH — will cause runtime bugs or silent data loss)

| # | API Method | Issue | Impact |
|---|-----------|-------|--------|
| 1 | `ticketsApi.sync()` | Returns `{success, data: JiraTicket}` wrapper but frontend typed as `JiraTicket` directly, no `unwrap()` call. | Sync button updates internal state with wrapper object instead of ticket. |
| 2 | `ticketsApi.triggerConfig()` | Returns `{success, data: config}` but triggers.tsx reads `triggerConfig.rules`, `triggerConfig.autoCreateOnKeywords` etc. directly. Actual config is at `triggerConfig.data.*`. | Trigger rules always show empty/fallback rule. Config never loads correctly. |
| 3 | `kbApi.get()` | Returns `{success, data: KnowledgeBaseDoc}` but frontend types as `KnowledgeBaseDoc`. | KB detail page likely shows undefined fields. |
| 4 | `kbApi.create()` | Same wrapper issue. | Create KB returns wrapper, not the created doc. |
| 5 | `kbApi.update()` | Same wrapper issue. | Update KB returns wrapper. |
| 6 | `slaRiskApi.countdowns()` | Backend returns plain array; frontend types as `{data: Array, total: number}`. | Any code accessing `.data` on countdowns result gets `undefined`. |
| 7 | `slaRiskApi.pendingAging()` | Backend returns `{buckets, total}`; frontend types as `{buckets, tickets: Array}`. | `tickets` field never exists. SLA risk panel crashes or shows empty. |
| 8 | `ticketsApi.stats()` | Backend only returns `{total, open, inProgress, completed}`. Frontend type `TicketStats` expects `waitingCustomer`, `slaRisk`, `escalated`, `pendingTooLong` — all missing. | Ticket stat cards that rely on these fields show 0/undefined. |

### Functional Bug (PARTIAL — works partially but incorrectly)

| # | API Method | Issue | Impact |
|---|-----------|-------|--------|
| 9 | `syncApi.trigger()` | Backend requires either `inboxId` in body or `?all=true` query param. Frontend sends empty body `{}`. Without either, backend returns `{success: false}` with error message. No exception thrown, so frontend shows "Sync triggered" success toast but sync never actually runs. | Silent failure — user sees success, nothing happens. |
| 10 | `syncApi.history()` | Backend `SyncExecution` entries have `conversationsSync`, `messagesSync` fields, not `conversationsFetched`, `conversationsUpdated`, `messagesFetched`, `errors` (as declared in `SyncHistoryEntry` type). Frontend handles with `??` fallbacks so UI survives, but type is wrong. | Type confusion, minor display issues in history table. |
| 11 | `analyticsApi.slaHeatmap()` | `api.ts` types return as `{grid, days, hours}` but `sla.tsx` passes `heatmap ?? []` to `SlaHeatmap` component (as if it's an array). Either the component or the api type is wrong. | SlaHeatmap component likely receives an object where it expects an array. |

### Auth Issue (MISMATCH — wrong guard)

| # | API | Issue | Impact |
|---|-----|-------|--------|
| 12 | `dashboardApi.*` | Backend `DashboardController` uses `AdminAuthGuard` (API key in `x-admin-api-key` header), **not JWT**. Frontend sends JWT Bearer token. | All 4 `dashboardApi` calls fail with 401 in production (dev may work if no API key configured). |

### Dead Code

| # | Item | Note |
|---|------|------|
| 13 | `dashboardApi` | Defined in `api.ts` but not imported by any `_authenticated/*.tsx` route. |
| 14 | `mock-api.ts` mockApi methods for users | `isMockMode()` is always false. Mock code is dead but harmless. |

---

## 4. Pages vs APIs Used

| Page Route | APIs Called | Issues |
|-----------|-------------|--------|
| `dashboard.tsx` | `analyticsApi.slaKpi`, `analyticsApi.ticketKpi`, `analyticsApi.aiOverview`, `slaRiskApi.counts` | None (counts OK, other analytics OK) |
| `tickets.tsx` | `ticketsApi.list`, `ticketsApi.stats` | **#8** stats missing fields |
| `tickets.$id.tsx` | `ticketsApi.get`, `ticketsApi.update`, `ticketsApi.sync` | **#1** sync returns wrapper |
| `tickets.new.tsx` | `ticketsApi.create` | OK |
| `triggers.tsx` | `ticketsApi.triggerConfig`, `ticketsApi.updateTriggerConfig` | **#2** config nested under `.data` |
| `conversations.tsx` | (uses mock-ops data) | Not audited — no API calls found for conversation list |
| `conversations.$id.tsx` | (backend chatwoot controller) | Separate audit needed |
| `escalations.tsx` | `escalationsApi.stats`, `escalationsApi.list`, `escalationsApi.resolve` | OK |
| `customers.tsx` | `customersApi.list` (multiple calls) | OK |
| `workload.tsx` | `asmWorkloadApi.balance`, `asmWorkloadApi.slaPerformance` | OK |
| `sla.tsx` | `analyticsApi.slaKpi/complianceTrend/byCustomerGroup/byAsm/frtByModule`, `slaRiskApi.counts/pendingAging`, `analyticsApi.slaHeatmap` | **#7** pendingAging, **#11** heatmap |
| `kb.tsx` | `kbApi.list` | OK |
| `kb.$id.tsx` | `kbApi.get`, `kbApi.update` | **#3, #5** wrapper issue |
| `kb.new.tsx` | `kbApi.create` | **#4** wrapper issue |
| `kb.search.tsx` | RAG search | Separate audit needed |
| `scheduler.tsx` | `schedulerApi.status`, `schedulerApi.trigger`, `schedulerApi.enable` | OK |
| `sync.tsx` | `syncApi.status`, `syncApi.history`, `syncApi.stats`, `syncApi.trigger` | **#9** trigger silent fail, **#10** type mismatch |
| `ai-monitoring.tsx` | `analyticsApi.aiOverview`, `analyticsApi.aiConfidenceDist`, `analyticsApi.aiProviderStats` | OK |
| `reports.tsx` | `analyticsApi.ticketKpi`, `analyticsApi.slaKpi`, `downloadCsv` | OK |
| `documents.tsx` | `kbApi.list` | OK |
| `playground.tsx` | `apiRequest` POST `/api/v1/chat/playground` | OK |
| `users.tsx` | `usersApi.list` | OK |
| `users.$id.tsx` | `usersApi.get`, `usersApi.update` | OK |
| `departments.tsx` | `departmentsApi.list`, `departmentsApi.create`, `departmentsApi.update`, `departmentsApi.remove` | OK |
| `sla-policies` (`sla.tsx`) | `slaApi.*` | OK |
| `settings.tsx` | `ticketsApi.triggerConfig`, `ticketsApi.updateTriggerConfig` | **#2** |
| `profile.tsx` | `usersApi.me`, `usersApi.updateMe`, `usersApi.changePassword` | OK |

---

## 5. Unresolved Questions

1. **`analyticsApi.slaHeatmap` return shape** — `analytics-sla.service.ts` `getSlaHeatmap()` method was not fully read. Need to confirm whether it returns `{grid, days, hours}` or an array to definitively classify issue #11.
2. **`conversations.tsx` / `conversations.$id.tsx`** — these pages appear to use mock-ops static data for the conversation list. Whether they call real chatwoot APIs for individual conversations was not verified.
3. **`kb.search.tsx`** — calls RAG search endpoint (`/api/v1/rag/*` or similar). Not audited in this pass.
4. **`syncApi.trigger` behavior in practice** — if `inboxId` is always undefined in the trigger call, the backend silently refuses. Needs a fix to pass `?all=true`.
