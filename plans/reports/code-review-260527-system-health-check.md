# Code Review Report — System Health Check

**Date:** 2026-05-27
**Reviewer:** code-reviewer agent
**Branch:** master
**Commits reviewed:** dbf2115, 266acc7, 9afe8b4, 19c7ca9, 5c0eff7 (top 5 recent)

---

## Code Review Summary

### Scope
- Files reviewed: ~60 modified/new files across backend and frontend
- Lines of code analyzed: ~17,950 (backend) + ~13,772 (frontend)
- Review focus: Recent changes — Zalo OA integration, SLA business hours, ASM features, analytics, dashboard, KB pipeline
- Updated plans: N/A (review-only session)

### Overall Assessment

The codebase is well-structured with good separation of concerns, consistent NestJS patterns, proper guards/decorators, and solid audit logging. The recent Zalo integration, SLA pause/resume, and ASM analytics features are functionally correct. However, several **critical security issues** require immediate attention before the next release, and a few high-priority architectural problems need addressing.

---

## Critical Issues

### CRIT-1: Weak JWT secrets in active `.env` files
**Files:** `/Users/thuclesy/chatbot-saas/apps/api/.env:14-15`
```
JWT_SECRET="your-secret-key-change-this"
JWT_REFRESH_SECRET="your-refresh-secret-key-change-this"
```
**Impact:** Any attacker can forge valid JWTs, bypassing all authentication. These are placeholder values left from project init. The root `.env` does not set them either.
**Fix:** Generate strong random secrets (≥32 bytes entropy): `openssl rand -hex 32`

---

### CRIT-2: Real API credentials in untracked `.env` (high exposure risk)
**File:** `/Users/thuclesy/chatbot-saas/apps/api/.env`
The API `.env` contains live production credentials:
- `JIRA_API_TOKEN=ATATT3xFfGF0...` (full Jira API token visible)
- `CHATWOOT_API_TOKEN=QmqMvhfptrMF2RDW...`
- `LLM_ZAI_API_KEY=654e7960...`
- `LLM_KIMI_API_KEY=sk-kimi-bCeYLdx...`
- `ZALO_APP_SECRET=60sUKGcBJ2UMqkFBl6HY`
- `ZALO_OA_SECRET=FQ1Tr1KFloy3e9ZsAXvK`
- `ZALO_OA_INBOX_MAP` with inbox identifiers

While `.env` is `.gitignore`-d, these secrets should be rotated if there is any CI/CD runner with repo access, shared machines, or backup systems that may have captured these files.
**Fix:** Rotate all live credentials immediately; use a secrets manager (HashiCorp Vault, AWS SSM, or similar) for production.

---

### CRIT-3: Admin API key passed via query parameter (logged by proxies)
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/admin/guards/admin-auth.guard.ts:14`
```typescript
const apiKey = request.headers['x-admin-api-key'] || request.query.api_key;
```
Query parameters appear in server access logs, CDN logs, browser history, and HTTP referer headers.
**Fix:** Remove the `request.query.api_key` fallback — accept only the `x-admin-api-key` header.

---

### CRIT-4: Disabled PostgreSQL RLS (Row-Level Security) with a TODO
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/common/middleware/tenant-context.middleware.ts:66-76`
```typescript
// NOTE: Disabled for now as it's causing SQL syntax errors
// TODO: Re-enable after fixing the SQL syntax
/*
  await prisma.$executeRaw`SET LOCAL app.current_organization_id = ${organizationId}`;
*/
```
The RLS is entirely disabled. Tenant isolation relies solely on application-level `organizationId` filters in every query. Any missed filter (see CRIT-5 below) leaks cross-tenant data.
**Fix:** Diagnose and re-enable RLS. The `$executeRaw` tagged template already handles parameterization; the SQL syntax error should be reproduced and fixed.

---

### CRIT-5: Missing `organizationId` in several Prisma update/delete operations
**Files and lines:**

| File | Line | Operation | Risk |
|------|------|-----------|------|
| `sla-policies.service.ts` | 109 | `slaPolicy.update({ where: { id } })` | Any authenticated user can update any org's SLA policy |
| `sla-policies.service.ts` | 141 | `slaPolicy.delete({ where: { id } })` | Same — cross-tenant deletion |
| `sla-policies.service.ts` | 162 | `slaPolicy.update({ where: { id } })` (setDefault) | Same |
| `knowledge-base.service.ts` | 392 | `knowledgeBase.update({ where: { id } })` | Cross-tenant KB update |
| `knowledge-base.service.ts` | 462 | `knowledgeBase.update({ where: { id } })` (remove) | Cross-tenant soft-delete |
| `knowledge-base.service.ts` | 554 | `knowledgeBase.update({ where: { id } })` (updateStatus) | Cross-tenant status update |

In each case the *read* operation checks `organizationId` (so the 404 guard passes), but the *write* uses only `{ id }`. While the check-then-write is present, it introduces a TOCTOU (time-of-check, time-of-use) race and is a bad pattern that could hide bugs in callers.
**Fix:** Add `organizationId` to every Prisma update/delete `where` clause.

---

### CRIT-6: Zalo `init-token` endpoint is unauthenticated and has no authorization
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/integrations/zalo/zalo-webhook.controller.ts:189-198`
```typescript
@Public()
@Post('init-token')
async initToken(@Body() body: { oaId: string; accessToken: string; refreshToken: string }) {
```
Any party can POST to `/api/v1/zalo/init-token` with arbitrary OA credentials, hijacking Zalo OA token storage. This could cause all outgoing Zalo messages to be sent via an attacker-controlled token.
**Fix:** Require JWT authentication with `admin` role on this endpoint. Remove `@Public()`.

---

### CRIT-7: SLA breach updater loads ALL tickets across ALL organizations without pagination
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/sla-risk/sla-breach-updater.service.ts:32-34`
```typescript
const tickets = await this.prisma.jiraTicket.findMany({
  where: { status: { notIn: ['done', 'closed'] } },
  // No take/skip, no cursor
```
At scale (thousands of tickets), this will cause OOM crashes during the 10-minute cron. The full result set is held in memory, then `Promise.all` fires N individual UPDATE queries simultaneously.
**Fix:** Process in batches (e.g., 200 tickets at a time with cursor pagination); use `updateMany` where possible.

---

## High Priority Findings

### HIGH-1: SQL injection risk in SLA metrics controller (mitigated but fragile)
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/integrations/chatwoot/controllers/sla-metrics.controller.ts:24-26`
```typescript
const inboxFilter = inboxId
  ? `AND cc.chatwoot_inbox_id = '${inboxId.replace(/[^0-9]/g, '')}'`
  : '';
```
The `inboxId` is string-sanitized (digits only), but:
1. It is still interpolated into a raw SQL string passed to `$queryRawUnsafe`.
2. The `from` and `to` date parameters are parsed via `new Date(string)` and passed as `$2/$3` parameters (safe), but an invalid date like `"invalid"` is passed as `Invalid Date` — Postgres would error and the stack trace may leak.
**Fix:** Pass `inboxId` as a parameterized query argument (`$4`) instead of string interpolation. Validate date strings before `new Date()`.

### HIGH-2: N+1 query pattern in `getByAsm` analytics
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/analytics/analytics-sla.service.ts:185-216`
For each ASM group, 3 parallel DB calls are fired. With 10 ASM users this is 31+ queries. Should be consolidated into fewer aggregated SQL queries (e.g., a single `GROUP BY asmId` join).

### HIGH-3: File size violations (development-rules.md limit: 200 lines)
Multiple backend files significantly exceed the 200-line limit:

| File | Lines |
|------|-------|
| `knowledge-base.service.ts` | 558 |
| `ticket-scheduler.service.ts` | 421 |
| `conversation-analyzer.service.ts` | 398 |
| `analytics-sla.service.ts` | 297 |
| `customers.service.ts` | 264 |
| `knowledge-base.controller.ts` | 230 |
| `jira-api.service.ts` | 230 |
| `business-hours.util.ts` | 299 |
| `zalo-webhook.controller.ts` | 238 |

Frontend files:
| File | Lines |
|------|-------|
| `playground.tsx` | 515 |
| `conversations.$id.tsx` | 369 |
| `settings.tsx` | 355 |
| `users.tsx` | 308 |

### HIGH-4: Hardcoded zero-UUID as fallback `organizationId` in AI logging
**Files:**
- `chat.service.ts:67` — `organizationId: orgId ?? '00000000-0000-0000-0000-000000000000'`
- `conversation-analyzer.service.ts:129` — same pattern

This pollutes analytics with fake-org records. The caller should pass a valid `orgId` or the log should be skipped when orgId is absent.

### HIGH-5: `sla-policies.service.ts` update passes raw DTO directly to Prisma
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/sla-policies/sla-policies.service.ts:110`
```typescript
const updated = await this.prisma.slaPolicy.update({
  where: { id },
  data: dto,   // <-- raw DTO
});
```
The `UpdateSlaPolicyDto` is well-validated via class-validator + `whitelist: true` in `ValidationPipe`, so this is currently safe. However it is a fragile pattern — any future addition of non-DB fields to the DTO would silently pass unexpected data to Prisma. Best practice is to explicitly map DTO fields.

### HIGH-6: Zalo webhook HTTP responses not checked for non-2xx status
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/integrations/zalo/zalo-chatwoot-bridge.service.ts:92-133`
```typescript
const contactResp = await fetch(`${baseUrl}/contacts`, { ... });
const contact = await contactResp.json();
const contactSourceId = contact.source_id;
// No resp.ok check before accessing contact.source_id
```
A Chatwoot 4xx/5xx response (e.g., rate limiting or misconfiguration) will silently produce `undefined` and throw a misleading error downstream.
**Fix:** Add `if (!contactResp.ok) throw new Error(...)` checks after each `fetch`.

### HIGH-7: Zalo signature verification uses `JSON.stringify(body)` not raw body
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/integrations/zalo/zalo-webhook.controller.ts:213-222`
```typescript
const baseString = (body.app_id || this.appId) + JSON.stringify(body) + ...
```
`body` is already parsed JSON at this point. Zalo signing is typically done on the raw bytes. NestJS captures raw body (`rawBody: true` in `main.ts`), but the Zalo controller uses the parsed `body` object. Signature verification can be spoofed by sending a body whose `JSON.stringify` matches but differs in whitespace/key ordering from what Zalo actually sent.
**Fix:** Use `req.rawBody` for signature computation, same as the `JiraSignatureGuard` does.

### HIGH-8: `users.service.ts:142` passes raw DTO to Prisma update
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/users.service.ts:142`
```typescript
const updated = await this.prisma.user.update({
  where: { id: userId },
  data: dto,
```
`UpdateUserDto` currently contains `email`, `fullName`, `role`, `departmentId`, `chatwootAgentId` — all valid. But there is no `organizationId` in the where clause, though the caller already verified the user belongs to the org. Still, explicit mapping is safer.

### HIGH-9: Frontend bundle is too large (1.2 MB before gzip)
**Build output:**
```
dist/assets/index-B60W1wqP.js   1,227.75 kB │ gzip: 346.93 kB
```
The entire app is in one chunk. For a SaaS with many pages, code-splitting routes would drastically improve initial load time.
**Fix:** Add `build.rollupOptions.output.manualChunks` or use `React.lazy` + dynamic imports for heavy routes (playground, reports, ai-monitoring).

---

## Medium Priority Improvements

### MED-1: JWT_REFRESH_SECRET missing from `.env.example`
**File:** Root `.env` / `apps/api/.env`
Only `JWT_SECRET` is shown in example env template. `JWT_REFRESH_SECRET` is required but easy to miss during deployment. Document all required env vars.

### MED-2: Disabled RLS PostgreSQL session variables silently silenced
**File:** `tenant-context.middleware.ts:61-63`
```typescript
try {
  this.cls.set('organizationId', organizationId);
} catch (e) {
  // CLS context not available yet, that's ok
}
```
Silently swallowing CLS errors can hide bugs in request context propagation.

### MED-3: `totalMessages` declared but never assigned in sync service
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/integrations/chatwoot/chatwoot-sync-all.service.ts:43`
```typescript
const totalMessages = 0; // Never updated
```
Always reported as 0 in sync completion metrics. Dead code or incomplete feature.

### MED-4: Deprecated `findMany()` method still present in KB service
**File:** `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.service.ts:300-369`
The `findMany()` method is marked `@deprecated` but still exists at 70 lines. It bypasses visibility filtering. Identify all callers and migrate them to `list()`, then remove.

### MED-5: Hardcoded business domain strings scattered across codebase
`'COS'`, `'STM'`, `'SWM'` appear as magic strings across: scheduler, conversation analyzer, zalo bridge, analytics, asm-workload. These should be extracted to a shared enum/constant. Currently each service independently defines its own mapping without a single source of truth.

### MED-6: `@Cron('0 0 */23 * * *')` uses non-standard 6-field format inconsistently
**File:** `zalo-token.service.ts:171`
The Zalo token auto-refresh cron uses a 6-field cron expression (seconds included) while other services use `CronExpression.*` constants. This is functional but inconsistent and harder to reason about.

### MED-7: `updateStatus` in `knowledge-base.service.ts` lacks `organizationId` ownership check
**File:** `knowledge-base.service.ts:544-557`
This internal method finds by `{ id, organizationId }` (safe), then updates with `{ id }` only. Same pattern as CRIT-5. Even for internal use, the Prisma `where` should include `organizationId`.

### MED-8: Chat playground stores conversation history in `localStorage` indefinitely
**File:** `apps/web/src/routes/_authenticated/playground.tsx:112-118`
No TTL or size limit on stored chat history. Can grow unboundedly. Should add a cap (e.g., last 50 messages or 30 days).

### MED-9: `getByAsm` analytics returns `null` entries which are then filtered
**File:** `analytics-sla.service.ts:187`
```typescript
if (!g.asmId) return null;
// ...
return results.filter(Boolean);
```
The `groupBy` already filters `asmId: { not: null }`, so the null guard is dead code. Harmless but indicates the filter was added defensively without removing the groupBy filter.

### MED-10: N8N references in production scheduler code comments
**File:** `ticket-scheduler.service.ts:86-90`, `create-jira-ticket.dto.ts:124`
Internal implementation details referencing the replaced n8n workflow are still in comments. These create confusion about the architecture for future developers.

---

## Low Priority Suggestions

### LOW-1: `process.env` used directly in `jira-trigger-config.service.ts:26-28` instead of `ConfigService`
While functionally equivalent (NestJS ConfigModule merges process.env), it bypasses the DI-controlled config pattern used everywhere else.

### LOW-2: 229 uses of `any` type in backend source
```
grep -rn ": any\b" apps/api/src | wc -l → 229
```
Most are in Prisma raw query results and JSON fields (`settings`, `metadata`). Consider typed interfaces for frequently-used JSON shapes (e.g., `OrganizationSettings`, `ZaloToken`).

### LOW-3: `SlaMetricsController` directly injects `PrismaService` instead of a dedicated service
**File:** `sla-metrics.controller.ts`
Controllers should delegate DB access to services. This controller has 133 lines of complex SQL queries that belong in a service layer.

### LOW-4: `KbQueryLog` creation in `RagController` silently swallows all errors
**File:** `rag.controller.ts:68`
```typescript
} catch (e) {
  // Don't let logging break search
}
```
Even an empty catch block should log at `debug` level to track if logging systematically fails.

### LOW-5: Frontend `VITE_DEV_AUTO_LOGIN=false` ships with `apps/web/.env` tracked by...
The `apps/web/.env` is not tracked by git (verified), but it exists on disk with `VITE_DEV_AUTO_LOGIN=false`. Ensure CI/CD pipeline does not accidentally pick up local `.env` files in build containers.

### LOW-6: `auth-context.tsx` checks `tokenStore.getRefresh()` as fallback for session restoration
**File:** `apps/web/src/lib/auth-context.tsx:45`
```typescript
const token = tokenStore.getAccess() ?? tokenStore.getRefresh();
```
If only the refresh token exists (access expired), it calls `usersApi.me()` with the refresh token as bearer, which will 401. The fallback should call `/auth/refresh` first.

---

## Positive Observations

1. **No `console.log` in backend** — All logging uses NestJS `Logger` with proper severity levels.
2. **Timing-safe comparisons** — `timingSafeEqual` is used in both Jira and Zalo signature verification (`jira-signature.guard.ts`, `zalo-webhook.controller.ts`).
3. **Rate limiting on auth endpoints** — `@Throttle({ default: { limit: 5, ttl: 60000 } })` on login/register is appropriate.
4. **Global validation pipe** — `whitelist: true, forbidNonWhitelisted: true` prevents extra fields from reaching services.
5. **Audit logging** — Comprehensive audit trail with before/after state for KB, users, customers, escalations, Jira tickets.
6. **Multi-LLM fallback chain** — Clean implementation with primary → fallback → Gemini → keyword fallback; timeout-protected via `Promise.race`.
7. **Upsert for Chatwoot conversations** — Handles concurrent webhooks without race conditions.
8. **CORS is strict** — Requires `CORS_ORIGIN` at startup, will throw if not set.
9. **Health endpoint** — Simple and non-exposing (only uptime + DB latency, no config/secrets).
10. **Zalo token persistence** — Stored in Organization.settings and cached in memory with 1h expiry buffer.
11. **TypeScript compiles cleanly** — `npx tsc --noEmit` exits with 0 errors.
12. **Frontend Vite build succeeds** — `npm run build` passes type-check and build.

---

## Recommended Actions (Prioritized)

1. **[CRITICAL — before next deploy]** Rotate all live credentials (Jira, Chatwoot, Zalo, LLM keys). Generate cryptographically strong JWT secrets.
2. **[CRITICAL]** Add `organizationId` to all Prisma `update`/`delete` `where` clauses identified in CRIT-5.
3. **[CRITICAL]** Remove `@Public()` from `/zalo/init-token`, require `admin` JWT.
4. **[CRITICAL]** Fix and re-enable PostgreSQL RLS session variables in `TenantContextMiddleware`.
5. **[CRITICAL]** Add cursor-based pagination to `SlaBreachUpdaterService.updateTicketRisks()`.
6. **[HIGH]** Remove `request.query.api_key` fallback from `AdminAuthGuard`.
7. **[HIGH]** Add `resp.ok` checks to all `fetch` calls in `ZaloChatwootBridgeService`.
8. **[HIGH]** Fix Zalo signature verification to use `req.rawBody` instead of `JSON.stringify(body)`.
9. **[HIGH]** Replace hardcoded zero UUID in AI logging with `undefined` / conditional log.
10. **[HIGH]** Implement code splitting in `vite.config.ts` to reduce the 1.2 MB bundle.
11. **[HIGH]** Fix `N+1` pattern in `getByAsm` using a single aggregated query.
12. **[MEDIUM]** Extract `COS/STM/SWM` system names to a shared enum.
13. **[MEDIUM]** Split `knowledge-base.service.ts` (558 lines), `ticket-scheduler.service.ts` (421 lines), and `conversation-analyzer.service.ts` (398 lines) per the 200-line file rule.
14. **[MEDIUM]** Remove the deprecated `findMany()` method from `KnowledgeBaseService` after migrating callers.
15. **[LOW]** Fix `tokenStore.getRefresh()` session restoration in `auth-context.tsx` to call `/auth/refresh` first.

---

## Metrics

- **TypeScript type check:** PASS (0 errors)
- **Frontend build:** PASS (1 warning: chunk size > 500 KB)
- **Linting issues (backend):** 0 console.log violations; 229 `any` usages (mostly Prisma raw queries — acceptable)
- **File size violations (>200 lines):** 9 backend files, 4 frontend route files
- **Critical security findings:** 7
- **High priority findings:** 9
- **Medium priority findings:** 10
- **Low priority findings:** 6

---

## Unresolved Questions

1. Is there a staging environment where these vulnerabilities (weak JWT secrets, disabled RLS) are already active? If so, a security incident assessment may be needed.
2. The `ZALO_OA_CONFIGS` env var is empty in both `.env` files — is `onModuleInit()` in `ZaloTokenService` actually needed or can it be removed?
3. `GEMINI_OUTPUT_DIMENSIONALITY` defaults to 768 — is there a code path using Ollama with `nomic-embed-text` (768 dims)? This is consistent, but a config mismatch would cause silent search failures.
4. The `emails.update` TODO (email verification before changing email) — is this planned for the current sprint or tracked elsewhere?
