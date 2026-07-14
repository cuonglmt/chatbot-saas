# Code Review: Monitoring, Admin, and Infrastructure Layer

**Date:** 2026-05-18
**Reviewer:** code-reviewer agent
**Branch:** master

---

## Code Review Summary

### Scope
- Files reviewed: 16 source files + 2 env examples + package.json + jest-e2e.config.js
- Lines of code analyzed: ~800 LOC
- Review focus: Full layer review — monitoring, admin, infra config

### Overall Assessment

The monitoring and admin layer is well-structured for an MVP stage. NestJS module boundaries are clean, Prometheus metrics are properly isolated in a private registry, and alert cooldown logic prevents spam. However, several security gaps — most critically an unauthenticated Bull Board UI and an unprotected `/metrics/json` endpoint — must be fixed before production deployment.

TypeScript type check passes cleanly (`EXIT:0`).

---

## CRITICAL Issues

### C1 - Bull Board UI has NO authentication
**File:** `apps/api/src/monitoring/bull-board.module.ts` (entire file)
**Severity:** CRITICAL — Security

`BullBoardModule.forRootAsync` mounts the dashboard at `/admin/queues` (configured in `BULL_BOARD_PATH`) with no auth middleware. `getBullBoardConfig()` in `queue-config.service.ts` returns `username` and `password` fields (lines 86–88) but these values are never used — there is no `express-basic-auth` or equivalent middleware wired up anywhere.

Any unauthenticated user can reach `http://host/admin/queues`, view all queue internals, retry/delete jobs, and inspect job payloads that may contain user data.

**Fix:**
```ts
// bull-board.module.ts
import * as basicAuth from 'express-basic-auth';

NestBullBoardModule.forRootAsync({
  useFactory: (configService: ConfigService) => ({
    route: path,
    adapter: ExpressAdapter,
    middleware: basicAuth({
      users: { [username]: password },
      challenge: true,
    }),
  }),
})
```
Add `express-basic-auth` to dependencies.

---

### C2 - `/metrics/json` endpoint not protected by ApiKeyGuard
**File:** `apps/api/src/monitoring/metrics.controller.ts`, lines 16–19
**Severity:** CRITICAL — Security

`@UseGuards(ApiKeyGuard)` is on the controller class (line 6), which applies it to **all** handlers. Re-reading the code: this is actually correct — class-level guard applies to all methods. **No issue here.**
*(Revising: C2 downgraded to IMPORTANT I1 — see below. The `GET /metrics/json` endpoint returns full Prometheus JSON with environment labels but IS protected by the class-level guard.)*

---

### C3 - API key accepted via query parameter (secret leakage)
**File:** `apps/api/src/common/guards/api-key.guard.ts`, line 10
**File:** `apps/api/src/admin/guards/admin-auth.guard.ts`, line 14
**Severity:** CRITICAL — Security

Both guards accept the key via `request.query.api_key` as a fallback. Query parameters appear in:
- Server access logs
- Browser history
- CDN/proxy logs
- Referrer headers when following links

This means API keys can be inadvertently leaked into log files.

```ts
// api-key.guard.ts line 10
const apiKey = request.headers['x-api-key'] || request.query.api_key; // <- DANGEROUS

// admin-auth.guard.ts line 14
const apiKey = request.headers['x-admin-api-key'] || request.query.api_key; // <- DANGEROUS
```

**Fix:** Remove the `request.query.api_key` fallback from both guards. Accept keys only via headers.

---

### C4 - Queue health endpoint publicly accessible (no auth guard)
**File:** `apps/api/src/monitoring/queue-health.controller.ts`, lines 1–23
**Severity:** CRITICAL — Security

`GET /health/queue` has no `@UseGuards()` decorator. The global `JwtAuthGuard` requires a valid JWT token, but this endpoint does not have `@Public()` — so it is technically JWT-guarded. **However:** the queue health response exposes internal metrics (`waiting`, `active`, `failed` counts, failure rates, issues list) and is only gated by JWT, not any admin/metrics key. Any authenticated user (not just admins) can probe queue health.

**Fix:** Add `@UseGuards(ApiKeyGuard)` or restrict to admin role.

---

## IMPORTANT Issues

### I1 - Admin endpoints require JWT but only check API key (double-auth confusion)
**File:** `apps/api/src/admin/guards/admin-auth.guard.ts`
**Severity:** HIGH — Security/Architecture

The global `JwtAuthGuard` is registered at `APP_GUARD` level (`app.module.ts` line 82). Admin endpoints use `AdminAuthGuard` which checks `ADMIN_API_KEY` but never the `@Public()` decorator. This means callers must provide **both** a valid JWT token AND the admin API key. This is confusing and not documented. If callers use the API key from a server-side context (no JWT), requests will be rejected by JWT guard first.

**Options:**
1. Add `@Public()` to `DashboardController` so JWT guard is skipped, and rely solely on `AdminAuthGuard`.
2. Make `AdminAuthGuard` check JWT instead of API key (preferred pattern).

---

### I2 - Development bypass: admin access allowed with no key in dev mode
**File:** `apps/api/src/admin/guards/admin-auth.guard.ts`, lines 18–21
**File:** `apps/api/src/common/guards/api-key.guard.ts`, lines 15–20
**Severity:** HIGH — Security

Both guards allow unrestricted access when `NODE_ENV === 'development'` and no key is configured. This is dangerous if a staging/test environment accidentally uses `NODE_ENV=development`. There is no warning log when the bypass fires.

**Fix:**
```ts
if (!validApiKey && isDev) {
  this.logger.warn('SECURITY: Admin/metrics bypass active — ADMIN_API_KEY not set');
  return true;
}
```
Also ensure staging uses `NODE_ENV=staging` or `production`.

---

### I3 - setInterval in OnModuleInit with no cleanup (memory/timer leak)
**File:** `apps/api/src/monitoring/metrics.service.ts`, line 114
**File:** `apps/api/src/monitoring/queue-health.service.ts`, line 38
**Severity:** HIGH — Performance/Operations

Both services start `setInterval` in `onModuleInit()` but never implement `OnModuleDestroy` to call `clearInterval()`. During tests, graceful shutdown, or hot reloads, these intervals keep firing against a closed queue connection, producing uncaught errors.

**Fix — add to both services:**
```ts
import { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
private metricsInterval: NodeJS.Timeout;

async onModuleInit() {
  this.metricsInterval = setInterval(() => this.collectQueueMetrics(), 15000);
}

onModuleDestroy() {
  clearInterval(this.metricsInterval);
}
```

---

### I4 - `console.error` in production code instead of Logger
**File:** `apps/api/src/monitoring/metrics.service.ts`, line 137
**Severity:** MEDIUM — Code Quality

```ts
} catch (error) {
  console.error('Failed to collect queue metrics:', error); // line 137
}
```

The service uses `this.logger` everywhere else but uses `console.error` in the catch block of `collectQueueMetrics()`. `console.*` bypasses NestJS's structured logger and log level filtering.

**Fix:**
```ts
this.logger.error('Failed to collect queue metrics', error);
```

---

### I5 - `alertCooldowns` Map grows unbounded (memory leak)
**File:** `apps/api/src/monitoring/alert.service.ts`, line 19
**Severity:** HIGH — Performance

The `alertCooldowns: Map<string, number>` is populated but never pruned. On a long-running server with many distinct alert titles/severities, this map grows indefinitely. After the cooldown period passes, old entries remain in memory.

**Fix:** Prune stale entries before inserting, or use a fixed-size LRU cache:
```ts
// Simple pruning approach
private pruneExpiredCooldowns(cooldownPeriod: number) {
  const now = Date.now();
  for (const [key, time] of this.alertCooldowns.entries()) {
    if (now - time > cooldownPeriod) this.alertCooldowns.delete(key);
  }
}
```

---

### I6 - BullBoard module imports `BullAdapter` but never uses it
**File:** `apps/api/src/monitoring/bull-board.module.ts`, line 4
**Severity:** MEDIUM — Code Quality / Correctness

```ts
import { BullAdapter } from '@bull-board/api/bullAdapter'; // imported but never used
```

More critically, **no queue is registered with Bull Board**. `BullBoardModule.forFeature` with a `BullAdapter` wrapping `ai-response` is missing. The dashboard UI will show an empty queue list at runtime.

**Fix:** Add queue registration:
```ts
// In the module that registers the queue (e.g., QueueModule)
BullBoardModule.forFeature({
  name: 'ai-response',
  adapter: BullAdapter,
})
```

---

### I7 - `DEFAULT_ORG_ID` hardcoded in admin routes (single-tenant assumption)
**File:** `apps/api/src/admin/controllers/dashboard.controller.ts`, lines 51, 70, 166
**File:** `apps/api/src/admin/services/dashboard-metrics.service.ts`, lines 22, 154
**Severity:** MEDIUM — Architecture

Every admin endpoint uses `this.configService.get('DEFAULT_ORG_ID')` as the organization context. This means the admin dashboard only works for one org. For a multi-tenant SaaS this is a significant limitation. Even as an MVP shortcut, the service silently falls back to `''` (empty string) in `getDashboardMetrics()` when no `orgId` is provided, leading to queries that return 0 results rather than erroring immediately.

`dashboard-metrics.service.ts` line 22:
```ts
const orgId = organizationId || this.configService.get('DEFAULT_ORG_ID') || '';
// Falls through to throw on line 25 only if orgId is empty — but configService.get() returns undefined not ''
// so the || '' means it never throws when DEFAULT_ORG_ID is unset
```

Actually `configService.get()` returns `undefined` when env var is absent, so `undefined || ''` gives `''`, bypassing the `!orgId` check — **the throw on line 24–26 is dead code when DEFAULT_ORG_ID is unset.**

**Fix:** Use `configService.getOrThrow('DEFAULT_ORG_ID')`.

---

### I8 - `runSyncAsync` errors not surfaced to caller
**File:** `apps/api/src/admin/controllers/dashboard.controller.ts`, line 96
**Severity:** MEDIUM — Reliability

`this.runSyncAsync(jobId, orgId, executionId)` is called without `await` and errors are caught internally. This is intentional (fire-and-forget). However, if `failSyncExecution` itself throws (e.g., DB down), that error is also silently swallowed.

**Fix:** Wrap the outer catch in `runSyncAsync`:
```ts
} catch (syncError: any) {
  this.logger.error('Sync error recording also failed:', syncError);
}
```

---

### I9 - `main.ts` uses `console.log` for startup output
**File:** `apps/api/src/main.ts`, lines 77–85
**Severity:** LOW-MEDIUM — Operations

Startup logs use raw `console.log` with emoji. In production log aggregators (CloudWatch, Datadog), `console.log` appears as unstructured text with no level, timestamp, or service tag from NestJS's logger. Use `Logger.log()` for consistency.

---

### I10 - No graceful shutdown hooks registered
**File:** `apps/api/src/main.ts`
**Severity:** MEDIUM — Operations

`app.enableShutdownHooks()` is not called. NestJS will not call `onModuleDestroy()` lifecycle hooks on SIGTERM/SIGINT without it. This means Bull queue connections, Prisma connections, and the setIntervals in monitoring services (I3) won't clean up on container/process termination.

**Fix:** Add before `app.listen()`:
```ts
app.enableShutdownHooks();
```

---

### I11 - `overallStatus` logic in `getSystemHealth()` is incorrect
**File:** `apps/api/src/admin/services/dashboard-metrics.service.ts`, lines 195–201
**Severity:** MEDIUM — Correctness

```ts
overallStatus:
  queueHealth.status === 'healthy' && databaseStatus.healthy
    ? 'healthy'
    : queueHealth.status === 'degraded' || !databaseStatus.healthy
      ? 'degraded'
      : 'unhealthy',
```

When `queueHealth.status === 'unhealthy'` AND `databaseStatus.healthy === true`, the first ternary is false, the second is also false (`degraded || false = false`), so `overallStatus = 'unhealthy'` — correct. But when `queueHealth.status === 'unhealthy'` AND `!databaseStatus.healthy`, the second branch fires and returns `'degraded'` instead of `'unhealthy'`. The overall severity should be the **maximum** of individual severities.

---

## MINOR Issues

### M1 - `QueueHealthService.getQueueHealth()` ignores the `queueName` parameter
**File:** `apps/api/src/monitoring/queue-health.service.ts`, line 82–83
**Severity:** LOW

`getQueueHealth(queueName: string)` accepts a queue name but always uses `this.aiResponseQueue` (the hardcoded injected queue). The `queueName` parameter is only used to populate the returned object label, not to actually select which queue to query. If a second queue is added, this breaks silently.

---

### M2 - `getMetricsJSON()` returns `any` type
**File:** `apps/api/src/monitoring/metrics.service.ts`, line 174
**Severity:** LOW — Type Safety

```ts
async getMetricsJSON(): Promise<any> {
```

`prom-client` v15 exposes typed `MetricObjectWithValues` types. Use `Promise<promClient.MetricObject[]>` for better type safety.

---

### M3 - `jest-e2e.config.js` missing `moduleNameMapper` for path aliases from main jest config
**File:** `jest-e2e.config.js`, line 9–11
**Severity:** LOW — Testing

The e2e config includes `moduleNameMapper` for `@/` aliases (line 10). The unit test jest config (in `package.json` lines 102–118) does **not** include `moduleNameMapper`. Any unit test that imports from `@/` path aliases will fail. Verify no unit test files import with `@/` prefix.

---

### M4 - `SMTP_PASS` value logged indirectly via AlertService initialization log
**File:** `apps/api/src/monitoring/alert.service.ts`, line 46
**Severity:** LOW — Security

`'Email transporter initialized'` log (line 46) does not leak credentials, but the constructor receives `smtpPass` from config. No issue here — just confirming credentials are not logged.

---

### M5 - `QueueHealthController` missing route prefix consistency
**File:** `apps/api/src/monitoring/queue-health.controller.ts`, line 4
**Severity:** LOW — Design

The route is `health/queue` which becomes `/api/v1/health/queue`. But the admin health check is at `/api/v1/admin/dashboard/health`. These are inconsistent: one is under `health/`, another under `admin/dashboard/`. Consider moving queue health under `/api/v1/admin/` for consistent admin boundary.

---

### M6 - `ChartsQueryDto` and `SyncHistoryQueryDto` are near-duplicates
**File:** `apps/api/src/admin/dto/charts-query.dto.ts`
**File:** `apps/api/src/admin/dto/sync-history-query.dto.ts`
**Severity:** LOW — DRY

Both DTOs have the same structure with different `@Max()` limits. Consider a single `PaginationQueryDto` with configurable max, or a base class.

---

### M7 - `package.json` root-level `jest` config missing `moduleNameMapper`
**File:** `package.json`, lines 102–118
**Severity:** LOW — Testing

```json
"jest": {
  "rootDir": "apps/api/src",
  // no moduleNameMapper here
```

Unit tests in `apps/api/src/**/*.spec.ts` importing `@/common/...` path aliases will fail. The alias is only configured in `jest-e2e.config.js`.

---

## Positive Observations

- **Registry isolation**: `MetricsService` uses a private `promClient.Registry` (not the default global registry), preventing metric name collisions when multiple modules are tested.
- **METRICS_ENABLED env var**: Skipping metrics in test environment (`process.env.METRICS_ENABLED === 'false'`) is a clean approach.
- **Alert cooldown**: The 5-min/30-min tiered cooldown logic in `AlertService.sendAlert()` is sound and prevents alert storms.
- **Prometheus histogram buckets**: The chosen histogram buckets `[0.1, 0.5, 1, 2, 5, 10, 30, 60]` are appropriate for queue job durations.
- **CORS protection**: Strict origin whitelist enforced, throws on missing `CORS_ORIGIN` env var.
- **Validation pipe**: `whitelist: true, forbidNonWhitelisted: true` on global ValidationPipe.
- **Raw SQL optimization**: `getMessageStats()` and `getInboxBreakdown()` use parameterized raw SQL with JOINs to avoid N+1 queries.
- **Sync lock mechanism**: Double-check for running sync before acquiring lock prevents race conditions.
- **File sizes**: All reviewed files are within or near the 200-line limit (largest is `dashboard-metrics.service.ts` at 227 lines — minor).

---

## Recommended Actions (Prioritized)

1. **[CRITICAL]** Fix Bull Board authentication — add `express-basic-auth` middleware in `bull-board.module.ts`
2. **[CRITICAL]** Remove query-param API key fallback from `api-key.guard.ts` and `admin-auth.guard.ts` (C3)
3. **[CRITICAL]** Add `@UseGuards(ApiKeyGuard)` to `QueueHealthController` (C4)
4. **[HIGH]** Add `OnModuleDestroy` + `clearInterval()` to `MetricsService` and `QueueHealthService` (I3)
5. **[HIGH]** Call `app.enableShutdownHooks()` in `main.ts` (I10)
6. **[HIGH]** Resolve the JWT+AdminKey double-auth confusion for admin routes (I1) — decide: `@Public()` on admin controller or remove API key guard
7. **[HIGH]** Register `ai-response` queue with Bull Board using `BullBoardModule.forFeature` + `BullAdapter` (I6)
8. **[MEDIUM]** Fix `overallStatus` logic in `getSystemHealth()` (I11)
9. **[MEDIUM]** Replace `console.error` with `this.logger.error` in `MetricsService.collectQueueMetrics()` (I4)
10. **[MEDIUM]** Add `Map` cleanup to `AlertService.alertCooldowns` (I5)
11. **[MEDIUM]** Use `configService.getOrThrow('DEFAULT_ORG_ID')` in dashboard services (I7)
12. **[LOW]** Add `moduleNameMapper` to root jest config in `package.json` (M7)

---

## Metrics

- Type Coverage: Pass (tsc --noEmit EXIT:0)
- Test Coverage: Not measured (no test files in scope)
- Linting Issues: Not run (no eslint config visible in scope)
- Critical Issues: 3 (C1, C3, C4)
- High Issues: 5 (I1, I2, I3, I5, I6)
- Medium Issues: 5 (I4, I7, I8, I10, I11)
- Minor Issues: 7 (M1–M7)

---

## Unresolved Questions

1. Is `BULL_BOARD_USERNAME`/`BULL_BOARD_PASSWORD` intentionally unused, or was the basic-auth middleware planned but not implemented?
2. Should the `/health/queue` endpoint be public (no auth) for load balancer health checks, or truly admin-only? The current behavior (JWT-gated but not admin-gated) is likely unintentional.
3. The `BullModule` is registered as `@Global()` in `QueueModule` — why does `MonitoringModule` also call `BullModule.registerQueue({ name: 'ai-response' })` (monitoring.module.ts line 11–13)? Redundant registration should be verified as harmless.
