# Comprehensive Code Review Report

**Project:** Multi-Tenant AI Chatbot SaaS
**Date:** 2026-05-18
**Scope:** Full codebase review (~6,750 LOC across 120+ files)
**Reviewers:** 6 parallel code-reviewer agents
**TypeScript Compilation:** PASS (zero errors)

---

## Executive Summary

The system has solid architectural foundations: clean NestJS module boundaries, consistent multi-tenant isolation, well-designed service layering, and proper RBAC patterns. However, **14 CRITICAL/HIGH security vulnerabilities** must be fixed before production deployment. The most severe are SQL injection, disabled webhook guards, and broken signature validation across both Chatwoot and Jira integrations.

| Severity | Count | Status |
|----------|-------|--------|
| CRITICAL | 14 | Must fix before production |
| IMPORTANT | 25 | Should fix soon |
| MINOR | 30+ | Nice to have |

---

## CRITICAL Issues (14)

### Security - Injection & Auth Bypass

| # | Module | File | Issue | Impact |
|---|--------|------|-------|--------|
| C-01 | Core | `prisma.service.ts:44` | **SQL Injection** - `tenantId` string-interpolated into `$executeRawUnsafe()` | Full DB compromise via crafted tenant ID |
| C-02 | Core | `tenant-context.middleware.ts:6` | **Stale PrismaClient** - `new PrismaClient()` outside DI, bypasses RLS middleware | Unmanaged connection pool, no tenant isolation |
| C-03 | Chatwoot | `chatwoot-webhook.controller.ts:21` | **Webhook guard DISABLED** - `@UseGuards(ChatwootSignatureGuard)` commented out | Anyone can inject arbitrary webhook payloads |
| C-04 | Chatwoot | `sync-status.controller.ts:37,55` | **Cross-tenant data leak** - Sync history uses `DEFAULT_ORG_ID` instead of auth context | Users see other organizations' data |
| C-05 | Chatwoot | `chatwoot-sync.controller.ts` | **No RBAC on admin endpoints** - Any authenticated user can trigger full sync | Unauthorized data access and sync manipulation |

### Security - Broken Webhook Validation

| # | Module | File | Issue | Impact |
|---|--------|------|-------|--------|
| C-06 | Jira | `jira-signature.guard.ts:38` | **Signature prefix mismatch** - Jira sends `sha256=<hex>`, guard compares raw hex | All real Jira webhooks rejected |
| C-07 | Jira | `jira-signature.guard.ts:47` | **Re-serialized body** - `JSON.stringify(body)` differs from wire bytes | Signature never matches |
| C-08 | Jira | `jira-signature.guard.ts:31-34` | **Guard fails open** - No secret = `return true` | Unauthenticated webhook access in prod |
| C-09 | Jira | `jira-webhook.service.ts:220` | **Timing attack** - `===` instead of `crypto.timingSafeEqual` | Signature brute-force possible |

### Security - Access Control

| # | Module | File | Issue | Impact |
|---|--------|------|-------|--------|
| C-10 | Monitoring | `bull-board.module.ts` | **Bull Board has NO authentication** - Credentials configured but never wired | Queue dashboard publicly accessible |
| C-11 | Monitoring | `api-key.guard.ts:10` | **API key in query param** - Leaks into logs, browser history | Secret exposure |
| C-12 | Monitoring | `queue-health.controller.ts` | **No access control** - Any authenticated user sees queue internals | Information disclosure |

### Data Integrity

| # | Module | File | Issue | Impact |
|---|--------|------|-------|--------|
| C-13 | RAG | `embedding-generation.service.ts` + `knowledge-base.service.ts:146-157` | **Embedding index misalignment** - Failed embeddings shift array indices | Wrong embeddings stored against wrong chunks, corrupts vector search |
| C-14 | Jira | `prisma/schema.prisma` | **No unique constraint on `(org_id, conversation_id)`** - Race condition creates duplicate tickets | Duplicate Jira tickets |

---

## IMPORTANT Issues (25)

### Reliability

| # | Module | Issue |
|---|--------|-------|
| I-01 | Scheduler | **No overlap prevention** - Concurrent cron runs create duplicate tickets (`ticket-scheduler.service.ts:51-71`) |
| I-02 | Scheduler | **No LLM timeout** - Stalled Groq/Gemini call blocks entire batch (`conversation-analyzer.service.ts:84-98`) |
| I-03 | Scheduler | **Cron config ignored** - `@Cron()` decorator is static, `SCHEDULER_CRON` env var has no effect |
| I-04 | Chatwoot | **Race condition in find-or-create** - No upsert, concurrent webhooks cause P2002 errors |
| I-05 | Chatwoot | **Bull jobs never cleaned** - `removeOnComplete: false` causes unbounded Redis memory growth |
| I-06 | Chatwoot | **`process.exit(1)` before lock release** in sync script - Leaks distributed lock for 30 min |
| I-07 | Monitoring | **`setInterval` without cleanup** - No `OnModuleDestroy`, intervals fire against closed connections |
| I-08 | Monitoring | **`alertCooldowns` Map grows unbounded** - Never pruned, memory leak on long-running servers |

### Architecture

| # | Module | Issue |
|---|--------|-------|
| I-09 | Jira | **Route ordering bug** - `POST trigger/:conversationId` before `POST trigger/batch`, batch endpoint unreachable |
| I-10 | Jira | **Scheduler path missing `conversationId`** in DTO - Duplicate check always skipped |
| I-11 | Auth | **JWT payload field mismatch** - Refresh strategy expects `organizationId` but token has `org` |
| I-12 | Auth | **Stateless refresh tokens** - No revocation mechanism, 7-day attack window if stolen |
| I-13 | Auth | **`reflector.get()` instead of `getAllAndOverride()`** - `@Public()` on class level is ignored |
| I-14 | Auth | **`ThrottlerGuard` not wired to `APP_GUARD`** - Rate limiting on login/register NOT enforced |
| I-15 | Core | **No `app.enableShutdownHooks()`** in `main.ts` - Graceful shutdown broken |

### Security Hardening

| # | Module | Issue |
|---|--------|-------|
| I-16 | Jira | **`update`/`delete` omit `organizationId`** in WHERE clause - Defense-in-depth missing |
| I-17 | Jira | **Invalid assigneeId regex** - MongoDB ObjectId format, rejects all Jira account IDs |
| I-18 | Jira | **Status comparison case-sensitive** - `"In Progress" !== "in progress"` causes spurious updates |
| I-19 | KB | **`createMany()` validates only first chunk's ownership** - Cross-tenant write path possible |
| I-20 | KB | **Hardcoded 768 embedding dimension** - Not synced with env var, config change breaks search |
| I-21 | SLA | **Non-atomic default-setting** - Race condition allows two default policies simultaneously |
| I-22 | KB | **`findMany()` missing visibility filter** - Returns all docs regardless of private/team restrictions |
| I-23 | Chatwoot | **`updateStatus` ignores organizationId** - Defense-in-depth gap |
| I-24 | Monitoring | **Bull Board shows empty queue list** - `BullAdapter` imported but never wired |
| I-25 | Auth | **`users.service.ts` is 363 lines** - Exceeds 200-line limit |

---

## Positive Observations

- **Multi-tenant isolation**: `organizationId` consistently present in all Prisma queries across all modules
- **Service layering**: Clean 3-tier architecture (API client -> service -> trigger/webhook) in Jira integration
- **AI fallback chain**: Groq -> Gemini -> keyword fallback is well-designed with proper error isolation
- **Auth fundamentals**: Bcrypt hashing, split JWT secrets, global JWT guard with `@Public()` escape
- **Audit logging**: Comprehensive before/after tracking on all sensitive operations
- **Idempotency**: Message dedup in Chatwoot, `ticketCreated` flag for scheduler
- **Distributed locking**: Correct Redis `SET NX EX` + Lua script pattern for sync
- **Error containment**: Both Chatwoot sync and Jira webhook return 200 on processing errors to prevent retries
- **RRF hybrid search**: Algorithmically correct implementation with proper chunk overlap handling
- **Zero TypeScript errors**: Clean compilation across entire codebase

---

## Top 10 Priority Actions

| Priority | Action | Risk | Effort |
|----------|--------|------|--------|
| 1 | Fix SQL injection in `prisma.service.ts` (validate UUID format) | Critical | 15 min |
| 2 | Re-enable `ChatwootSignatureGuard` + fix raw body | Critical | 30 min |
| 3 | Fix Jira webhook guard (prefix strip, rawBody, fail-closed, timingSafeEqual) | Critical | 1 hr |
| 4 | Add auth to Bull Board (`express-basic-auth` middleware) | Critical | 30 min |
| 5 | Fix embedding index misalignment in batch generate | Critical | 1 hr |
| 6 | Fix stale PrismaClient in tenant-context middleware | Critical | 15 min |
| 7 | Add unique DB constraint on `(org_id, conversation_id)` for Jira tickets | Critical | 30 min |
| 8 | Fix cross-tenant leak in sync-status controller | Critical | 30 min |
| 9 | Add overlap prevention (`isRunning` guard) to scheduler cron | Important | 30 min |
| 10 | Wire `ThrottlerGuard` to `APP_GUARD` + add RBAC to sync controllers | Important | 30 min |

**Estimated total effort for all critical fixes: ~5 hours**

---

## Files Exceeding 200-Line Limit

| File | Lines | Recommendation |
|------|-------|----------------|
| `jira-api.service.ts` | 412 | Split HTTP methods into separate client classes |
| `jira-ticket.service.ts` | 399 | Extract query builder and DTO mapper |
| `users.service.ts` | 363 | Extract password service and query helpers |
| `jira-trigger.service.ts` | 334 | Extract config management to separate service |
| `jira-ticket.controller.ts` | 315 | Split into ticket + trigger controllers |
| `chatwoot-sync.service.ts` | 257 | Extract message sync to sub-service |
| `chatwoot-api.service.ts` | 244 | Split by domain (contacts, conversations, messages) |

---

## Detailed Reports

Individual module reports saved in `plans/reports/`:
- `260518-1043-code-review-core-auth-layer.md`
- `code-review-260518-1045-chatwoot-integration.md`
- `code-review-260518-1044-jira-integration-layer.md`
- `260518-1044-code-review-ai-engine-scheduler-queue.md`
- `code-review-260518-1044-knowledge-base-rag-departments-sla.md`
- `code-review-260518-1044-monitoring-admin-infrastructure.md`

---

**Review completed:** 2026-05-18
**Next review:** After critical fixes are implemented
