# Code Review — Full Session Changes (260525)

**Date:** 2026-05-25
**Reviewer:** Claude Code (automated)
**Branch:** master

---

## Scope

- **Files reviewed:** ~35 key backend/frontend files from the 99 modified
- **Review focus:** HIGH-PRIORITY: security, data integrity, multi-tenancy, functional correctness
- **Areas covered:** Scheduler, Chatwoot sync cron, LLM provider registry, AI/KB logging, Analytics (backend + frontend), SLA Risk, Escalations, Customers, ASM Workload, Frontend API fixes
- **Build status:** API (`nest build`) — PASS. Web (`tsc --noEmit && vite build`) — PASS (1 chunk-size warning, not a bug).

---

## Overall Assessment

The session delivers solid new feature surface: ASM dashboard analytics, auto-escalation, SLA risk tracking, KB/AI logging. Code architecture is consistent with existing patterns. Two **critical** multi-tenancy gaps exist in background cron jobs that process ALL tenants' data at once. Several **medium** issues exist around dead code, type gaps, and a User-Agent value that leaks tool metadata.

---

## Critical Issues

### C1 — SlaBreachUpdaterService: Missing organizationId filter (DATA INTEGRITY / MULTI-TENANCY)

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/sla-risk/sla-breach-updater.service.ts:32`

```ts
// CURRENT (CRITICAL — queries ALL orgs' tickets)
const tickets = await this.prisma.jiraTicket.findMany({
  where: { status: { notIn: ['done', 'closed'] } },
  ...
});
```

This cron runs every 10 minutes, loads every open ticket across ALL organizations into memory, then updates them without org scoping. With multiple tenants, this:
1. Leaks cross-tenant data into memory (privacy concern).
2. Has no pagination — with 1000+ open tickets across all tenants, this will OOM or time out.
3. Updates `slaRisk` correctly per ticket (customer tier lookup is correct via include), but the `update` calls have no `organizationId` in `where`, relying solely on `id`. This is technically safe (IDs are UUIDs) but the query itself should be scoped.

**Fix:** Add org-awareness. Since this is a single-tenant deployment currently, it is low immediate risk, but must be fixed before multi-tenant go-live:

```ts
// Option A: Process per org (preferred for multi-tenant)
const orgs = await this.prisma.organization.findMany({ where: { isActive: true }, select: { id: true } });
for (const org of orgs) {
  const tickets = await this.prisma.jiraTicket.findMany({
    where: { organizationId: org.id, status: { notIn: ['done', 'closed'] } },
    include: { customer: { select: { tier: true } } },
  });
  // ... process
}
```

**Option B (simpler):** Add `take: 500` and a compound index on `(status, organizationId)` to prevent unbounded queries.

---

### C2 — AutoEscalationService: Missing organizationId filter in pending-too-long query (DATA INTEGRITY / MULTI-TENANCY)

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/escalations/auto-escalation.service.ts:54-64`

```ts
// CURRENT — escalatePendingTooLong fetches tickets across ALL orgs
const tickets = await this.prisma.jiraTicket.findMany({
  where: {
    status: { in: ['open', 'in_progress', 'waiting_customer'] },
    pendingAt: { lte: cutoff },
    escalations: { none: { reason: EscalationReason.PENDING_TOO_LONG, resolvedAt: null } },
  },
  select: { id: true, organizationId: true },  // at least orgId is selected
});
```

The query has no `organizationId` filter. While `autoEscalate` passes `ticket.organizationId` correctly, a cross-tenant query leaking ticket IDs into memory is a privacy concern. The `escalateBreachedTickets` (line 27) has the same pattern.

**Fix:** Both private methods should accept `orgId` and filter, or the public cron should loop per org.

---

## High Priority Findings

### H1 — Dead variable `since` in `processRecentConversations`

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/scheduler/ticket-scheduler.service.ts:89`

```ts
const since = new Date(Date.now() - this.lookbackMinutes * 60 * 1000);
// `since` is NEVER used in the Prisma query below
```

The comment says "No time filter — process ALL unprocessed conversations (backfill)" but `since` is still computed and `lookbackMinutes` is still read from config. This is dead code that creates confusion. If the intent is truly no lookback, remove `since` and the `lookbackMinutes` field entirely.

**Fix:** Either remove dead variable, or add `createdAt: { gte: since }` to the query if lookback should eventually be re-enabled.

---

### H2 — `triggerManually()` bypasses `isRunning` guard — concurrent double-run risk

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/scheduler/ticket-scheduler.service.ts:352-358`

```ts
async triggerManually() {
  this.logger.log('Manual trigger');
  const result = await this.processRecentConversations();  // no isRunning check!
  ...
}
```

The cron `handleCron()` checks `if (!this.enabled || this.isRunning) return;` but `triggerManually()` goes directly to `processRecentConversations()` without setting/checking `isRunning`. If cron fires during a manual trigger, two concurrent runs will race on the same conversations, potentially creating duplicate Jira tickets (the race condition guard at the issue-loop level partially mitigates this, but only for conversations already in flight — two concurrent runs will both query for `ticketCreated: false` and get the same batch).

**Fix:**
```ts
async triggerManually() {
  if (this.isRunning) return { error: 'Already running' };
  this.isRunning = true;
  try {
    const result = await this.processRecentConversations();
    this.lastRunAt = new Date();
    this.lastRunResult = result;
    return result;
  } finally {
    this.isRunning = false;
  }
}
```

---

### H3 — Unbounded scheduler query: `take: 20` limits processing to 20 conversations/run

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/scheduler/ticket-scheduler.service.ts:104`

With the removal of the lookback filter, the scheduler now processes ALL unprocessed conversations. With `take: 20`, backlog of e.g. 163 conversations will be drained at 20/run × 12 runs/hour = up to ~2h to fully process. This is acceptable behavior but should be documented. The `lastMessageAt: 'desc'` ordering is correct (most recent first).

**Note:** If LLM calls take ~3-10s each and there are 20 conversations, each cron run could take 20-200 seconds. Since `isRunning` prevents overlapping runs, this is safe but could cause cron stacking. The `EVERY_5_MINUTES` cadence should be monitored.

---

### H4 — `labels` array contains potentially `undefined` value

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/scheduler/ticket-scheduler.service.ts:318`

```ts
labels: ['chatbot', 'Test', issue.category, system.toLowerCase()],
```

`issue.category` is typed as `string` from the LLM response, but `IssueData.category` has no validation — if the LLM returns a null or omits the field, `undefined` gets inserted into the labels array. Jira typically rejects `null`/`undefined` label values.

**Fix:** `labels: ['chatbot', 'Test', issue.category || 'support', system.toLowerCase()].filter(Boolean)`

---

### H5 — Provider config: malformed JSON in env vars will crash at startup

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/scheduler/ticket-scheduler.service.ts:48-50`

```ts
this.systemProjectMap = JSON.parse(this.config.get('JIRA_SYSTEM_PROJECT_MAP', '{"default":"AM"}'));
```

`JSON.parse` on a malformed env var will throw an uncaught exception in the constructor, crashing the NestJS application on startup with no descriptive error. This is a hard failure mode.

**Fix:** Wrap in try/catch:
```ts
try {
  this.systemProjectMap = JSON.parse(this.config.get('JIRA_SYSTEM_PROJECT_MAP', '{"default":"AM"}'));
} catch {
  this.logger.error('Invalid JIRA_SYSTEM_PROJECT_MAP JSON — using default');
  this.systemProjectMap = { default: 'AM' };
}
```

---

### H6 — User-Agent leaks tool metadata into production HTTP headers

**Files:**
- `/Users/thuclesy/chatbot-saas/apps/api/src/ai-engine/conversation-analyzer.service.ts:85`
- `/Users/thuclesy/chatbot-saas/apps/api/src/ai-engine/chat.service.ts:51`

```ts
defaultHeaders: { 'User-Agent': 'claude-code/2.1.78' }
```

This was likely added to satisfy Kimi's API requirements but the value is tool-specific metadata that should not be in production code. It leaks information about the development toolchain to the LLM API provider.

**Fix:** Use a neutral application-level value:
```ts
defaultHeaders: { 'User-Agent': 'chatbot-saas/1.0' }
```

---

## Medium Priority Improvements

### M1 — AiEngineModule not registered in AppModule — ChatController unreachable

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/app.module.ts`

`AiEngineModule` (which contains `ChatController` at `/api/v1/chat/playground`) is imported only by `SchedulerModule` and `QueueModule` — NOT by `AppModule` directly. Since `AiEngineModule` exports services (not controllers), the `ChatController` is registered via `SchedulerModule`'s import chain.

This works in NestJS (controllers in imported modules are registered), but it is architecturally awkward — the chat endpoint's registration depends on SchedulerModule importing AiEngineModule. If SchedulerModule is ever refactored to not import AiEngineModule, the chat endpoint silently disappears.

**Fix:** Import `AiEngineModule` directly in `AppModule`.

---

### M2 — Frontend `SchedulerStatus` type is stale — missing `duplicates` field

**File:** `/Users/thuclesy/chatbot-saas/apps/web/src/lib/api-types.ts:285-296`

Backend `SchedulerStatus.lastRunResult` has field `duplicates` but the frontend type omits it. The scheduler page also doesn't display deduplicated count. This is a UI gap more than a bug (types pass at compile time since the page uses `raw?.ticketScheduler` cast).

**Fix:** Add `duplicates?: number` to the frontend type and display it in the scheduler UI.

---

### M3 — `getTopWorstCustomers`: loads 20 customers then re-sorts in-memory — incorrect ranking

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/analytics/analytics-sla.service.ts:182-202`

```ts
const customers = await this.prisma.customer.findMany({
  where: { organizationId: orgId, isActive: true },
  include: { jiraTickets: { where: ..., select: ... } },
  take: 20,  // arbitrary limit before sorting
});
return customers
  .filter(c => c.total > 0)
  .sort((a, b) => a.compliancePct - b.compliancePct)
  .slice(0, 5);
```

`take: 20` fetches 20 customers by `createdAt` desc (Prisma default), then picks the worst 5 from those 20. If the actual worst customers are outside the first 20 (e.g., org has 50+ customers), they are invisible to this query. The result is incorrect.

**Fix:** Use `$queryRaw` or sort by ticket count descending with breach count, or use `groupBy` on `JiraTicket` by `customerId`.

---

### M4 — `getProviderStats` uses N+1 query pattern

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/analytics/analytics-ai.service.ts:23-39`

For each provider row, a separate `count()` query is issued to get `successCount`. With multiple providers this is fine (2-4 queries), but this pattern should use `where: { success: true }` in a single `groupBy` instead.

---

### M5 — `since` variable computed but unused in analytics-sla.service.ts `getComplianceTrend`

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/analytics/analytics-sla.service.ts:29-43`

In `getSlaMetrics`, `conversationFilter` fetches from `JiraTicket` with `timeRaised: { gte: from, lt: to }` but the `SlaTracking` query uses `createdAt: { gte: from, lt: to }`. These are different timestamps — a ticket can be raised in one period but SLA tracked in another. Verify this semantic aligns with business requirements.

---

### M6 — CSV injection not sanitized in export

**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/analytics/analytics-export.service.ts:37-41`

The `escape()` function handles commas, quotes, and newlines in CSV fields, which is correct. However, values starting with `=`, `+`, `-`, `@` can trigger formula injection in Excel/Sheets. For admin-only export this is low risk but worth noting.

---

## Low Priority Suggestions

### L1 — `lookbackMinutes` config property is unused in the scheduler query

The property is defined, read from env, and stored, but the query no longer uses it. Remove the dead config field or clearly document its future use (e.g., as an optional date filter for production backfill).

### L2 — Chatwoot sync cron: `syncAllService.syncAllInboxes({ status: 'all' })` is undocumented

The `{ status: 'all' }` parameter is passed to `syncAllService.syncAllInboxes` but what it controls is not evident from the cron service. A comment would clarify intent.

### L3 — `getKbUsage` raw SQL uses `kb_query_log` but Prisma model is `KbQueryLog` (mapped to `kb_query_log`)

Minor: works correctly because table name matches; just ensure consistency if table is renamed.

### L4 — Frontend chunk size warning (1.2MB JS bundle)

Web build warns about chunk size > 500KB. Consider dynamic imports for heavy routes (dashboard, analytics). Not a bug but affects initial load performance.

### L5 — `healthApi.detail` endpoint uses `auth: false` — verify endpoint is intentionally public

The endpoint at `/api/v1/health/detail` returns `{ uptime, db.latencyMs }`. Exposing DB latency without auth is a minor information disclosure but common practice for health checks. Ensure this is intentional.

---

## Positive Observations

1. **Scheduler retry logic is correct**: `ticketCreated` is only set `true` when at least one Jira ticket is successfully created. Failed Jira calls leave conversations for retry — this is the right design.

2. **Race condition guard in ticket creation loop**: The `fresh = findUnique` check before each ticket creation properly guards against concurrent runs that might have marked the conversation processed between issues in the same batch.

3. **Auto-escalation idempotency**: `autoEscalate` checks for existing open escalation before creating a new one — prevents duplicate escalations per cron cycle.

4. **Multi-tenancy consistent across all new endpoints**: `CustomersController`, `EscalationsController`, `AsmWorkloadController`, `AnalyticsController`, `SlaRiskController` all use `@CurrentOrganization()` and pass `orgId` to service layer consistently.

5. **Auth guards on all new endpoints**: `ChatController`, `RagController`, and all new analytics/ASM controllers have `JwtAuthGuard + RolesGuard`. No unauthenticated endpoints were added inadvertently.

6. **Fire-and-forget logging pattern**: AI request and KB query logging is wrapped in try/catch with silent failure — correct approach for non-critical observability logs.

7. **LLM provider registry is well-designed**: The chain fallback (primary → fallback → gemini → keyword) with per-provider timeout config is clean and extensible.

8. **Dedup logic is sophisticated**: Reference code extraction (DI/DO/ST patterns) + anchor-based customer matching reduces false positives without over-blocking.

9. **Frontend API unwrap helper**: The `unwrap()` helper cleanly handles `{success, data}` response normalization without duplicating logic.

10. **CSV export is correctly scoped by orgId**: Both `exportTicketsCsv` and `exportSlaCsv` filter by `organizationId` properly.

---

## Recommended Actions (Prioritized)

1. **(Critical, ~30min)** Fix `SlaBreachUpdaterService.updateTicketRisks()` to either scope by org or add `take` limit to prevent unbounded cross-tenant query.
2. **(Critical, ~20min)** Fix `AutoEscalationService` both private methods to add `organizationId` filter to Prisma queries.
3. **(High, ~15min)** Fix `triggerManually()` to check/set `isRunning` to prevent double-run race.
4. **(High, ~10min)** Wrap `JSON.parse` calls in scheduler constructor with try/catch to prevent startup crash.
5. **(High, ~5min)** Fix User-Agent header value from `claude-code/2.1.78` to `chatbot-saas/1.0`.
6. **(High, ~5min)** Add `.filter(Boolean)` to labels array and fallback for `issue.category`.
7. **(Medium, ~20min)** Fix `getTopWorstCustomers` to not use `take: 20` before in-memory sort.
8. **(Medium, ~10min)** Remove dead `since` variable in `processRecentConversations`, or add a comment explaining why it's retained.
9. **(Medium, ~5min)** Import `AiEngineModule` directly in `AppModule` for explicit controller registration.
10. **(Low)** Add `duplicates` field to frontend `SchedulerStatus` type and display in scheduler UI.

---

## Metrics

- **Type Coverage:** TS compilation passes cleanly for both API and Web (0 type errors)
- **Build Status:** PASS (API: webpack, Web: vite)
- **Linting Issues:** Not run (no ESLint configured at root level)
- **Critical Issues:** 2
- **High Issues:** 6
- **Medium Issues:** 6
- **Low Issues:** 5

---

## Unresolved Questions

1. Is the single-tenant assumption permanent? If multi-org is planned, C1/C2 are urgent.
2. Is `take: 20` per scheduler run an intentional throttle for LLM cost management, or should it be configurable via env?
3. `SlaBreachUpdaterService` computes `breachAt` as `timeRaised + tier_target_minutes`. This ignores business hours. Is that acceptable for this customer base?
4. The `status: 'all'` param passed to `syncAllService.syncAllInboxes` — does this sync ALL historical conversations or only recent? If syncing ALL every 10 minutes with 163 conversations per run, that's significant Chatwoot API load.
