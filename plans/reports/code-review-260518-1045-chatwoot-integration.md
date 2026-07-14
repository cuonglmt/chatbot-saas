# Code Review: Chatwoot Integration Layer
**Date:** 2026-05-18 10:45
**Reviewer:** code-reviewer agent
**Scope:** `apps/api/src/integrations/chatwoot/` — all files

---

## Code Review Summary

### Scope
- Files reviewed: 15 files (all files in integration layer)
- Lines of code analyzed: ~1,050 LOC
- Review focus: Full codebase review — security, architecture, code quality, performance, reliability

### Overall Assessment
The Chatwoot integration is structurally sound with good separation of concerns (one entity per service), proper idempotency for messages, and a working distributed lock for sync. However, there are **three critical security issues** that must be fixed before production: the webhook signature guard is disabled, the sync admin endpoints have no role-based access control, and `SyncStatusController` leaks sync history without tenant isolation. Several important reliability and architecture issues also warrant attention.

---

## CRITICAL Issues

### C-1: Webhook Signature Guard Disabled
**File:** `chatwoot-webhook.controller.ts:21`
**Severity:** CRITICAL — security

The `@UseGuards(ChatwootSignatureGuard)` decorator is commented out "for testing":
```
// @UseGuards(ChatwootSignatureGuard) // Temporarily disabled for testing
```
The endpoint is `@Public()`, meaning **any external party can inject arbitrary webhook payloads** with any `inbox_id`, causing data to be written to any organization's namespace. This was acceptable during development but is a production blocker.

**Fix:**
```typescript
@Public()
@Post()
@HttpCode(200)
@UseGuards(ChatwootSignatureGuard)
async handleWebhook(@Body() event: ChatwootWebhookEventDto) {
```

---

### C-2: Sync Admin Endpoints Have No RBAC
**Files:** `chatwoot-sync.controller.ts:4-57`, `controllers/sync-status.controller.ts:7-83`
**Severity:** CRITICAL — security

`ChatwootSyncController` is registered at `POST /api/v1/admin/chatwoot/sync` and `SyncStatusController` at `GET /api/v1/sync/status|history|stats|next`. **Neither controller has `@Roles()` or `@UseGuards(RolesGuard)` decorators**. The global `JwtAuthGuard` only enforces authentication (valid JWT), not authorization. Any authenticated user — including end-customers — can:
- Trigger a full sync of all Chatwoot inboxes (load, cost)
- Read sync history and statistics for any organization

**Fix:** Apply role guard to both controllers:
```typescript
@Controller('admin/chatwoot/sync')
@UseGuards(RolesGuard)
@Roles('admin', 'super_admin')
export class ChatwootSyncController {
```

---

### C-3: SyncStatusController History Endpoint Has No Tenant Isolation
**File:** `controllers/sync-status.controller.ts:37-45, 55-58`
**Severity:** CRITICAL — data leak

`getSyncHistory()` and `getSyncStats()` use `DEFAULT_ORG_ID` from env config instead of the authenticated user's organization. Any authenticated user from **Org B** calling `GET /api/v1/sync/history` gets Org A's sync data (whichever org is default).

```typescript
// BROKEN: org is fixed from env, not from auth context
const orgId = this.configService.get('DEFAULT_ORG_ID');
```

**Fix:** Inject the current organization from auth context:
```typescript
@Get('history')
async getSyncHistory(@CurrentOrganization() orgId: string) {
  const history = await this.historyService.getRecentSyncHistory(orgId, 20);
  ...
}
```
There are also two TODO comments confirming this is known but unresolved:
- `sync-status.controller.ts:36`: `// TODO: Get from tenant context/auth`
- `sync-status.controller.ts:55`: `// TODO: Get from tenant context/auth`

---

## IMPORTANT Issues

### I-1: Webhook Signature Computed from JSON.stringify(request.body) Instead of Raw Body
**File:** `guards/chatwoot-signature.guard.ts:34`
**Severity:** IMPORTANT — correctness

```typescript
const body = JSON.stringify(request.body);
```
`request.body` is already the parsed JSON object. `JSON.stringify` re-serializes it, which may differ from the original raw bytes (key ordering, whitespace, Unicode escaping). HMAC verification against the re-serialized body will silently fail for payloads where `JSON.stringify` output differs from the wire bytes. The guard is currently disabled (C-1), but this must be fixed before re-enabling.

**Fix:** Configure Express raw body buffer (set `rawBody: true` in `NestFactory.create`) and use `request.rawBody`:
```typescript
// In guard:
const rawBody = request.rawBody as Buffer;
if (!rawBody) {
  throw new UnauthorizedException('Raw body not available');
}
const expectedSignature = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
```

Note: The custom `constantTimeCompare` is technically correct but Node's built-in `crypto.timingSafeEqual` should be used to guarantee constant-time behavior at the C level and avoid length-leak in the early-return for different lengths:
```typescript
import { timingSafeEqual } from 'crypto';
const a = Buffer.from(signature, 'hex');
const b = Buffer.from(expectedSignature, 'hex');
if (a.length !== b.length) return false;
return timingSafeEqual(a, b);
```

---

### I-2: findOrCreate Pattern Has Race Condition (No Upsert)
**Files:** `chatwoot-contact.service.ts:20-65`, `chatwoot-conversation.service.ts:25-77`
**Severity:** IMPORTANT — reliability

Both services implement `findOrCreate` as `findUnique` + `create`, with no database-level atomicity. Under concurrent webhooks for the same contact/conversation (common with Chatwoot retries), a race window exists between the `findUnique` returning null and the `create` executing — resulting in a unique constraint violation (`P2002`) that propagates as a 500 error.

`chatwoot-message.service.ts` correctly checks for existing records before creating, but the same issue applies to contacts and conversations.

**Fix:** Use Prisma `upsert` for both:
```typescript
// chatwoot-contact.service.ts
const contact = await this.prisma.chatwootContact.upsert({
  where: {
    organizationId_externalId: { organizationId, externalId },
  },
  create: { organizationId, chatwootContactId, ... },
  update: { name: contactDto.name, email: contactDto.email, ... },
});
```

---

### I-3: updateStatus Does Not Verify organizationId — Cross-Tenant Update Risk
**Files:** `chatwoot-conversation.service.ts:82-96`, `chatwoot-webhook.service.ts:184-196`
**Severity:** IMPORTANT — security

`findByChatwootId` looks up conversation by `chatwootConversationId` alone (globally unique constraint is valid), but `updateStatus` takes only `conversationId` (internal UUID) and makes no organizationId check. If ever called with an attacker-controlled UUID, it could update a conversation in a different tenant.

More concretely: in `handleConversationStatusChanged`, the `organizationId` from the inbox mapping is extracted correctly, but is then **ignored** — it's not passed to `findByChatwootId` or `updateStatus`. While the global uniqueness of `chatwootConversationId` prevents actual tenant crossover today, defense-in-depth requires the filter:

```typescript
// chatwoot-conversation.service.ts
async findByChatwootId(chatwootConversationId: string, organizationId?: string) {
  return this.prisma.chatwootConversation.findFirst({
    where: {
      chatwootConversationId,
      ...(organizationId && { organizationId }),
    },
  });
}
```

---

### I-4: SyncLockService Creates Its Own Redis Connection (Not Shared with Bull)
**File:** `services/sync-lock.service.ts:13-17`
**Severity:** IMPORTANT — resource management

`SyncLockService` instantiates a `new Redis(...)` directly, independent of the Bull queue Redis connection managed by `QueueModule`. This means the application has at least 3 Redis connections (Bull subscriber, Bull publisher, sync-lock). Recommended pattern in NestJS is to inject `@InjectRedis()` from `@nestjs-modules/ioredis` or use a shared Redis provider.

---

### I-5: No Rate Limiting on Webhook Endpoint
**File:** `chatwoot-webhook.controller.ts`
**Severity:** IMPORTANT — availability

The global `ThrottlerModule` is configured but the webhook endpoint is `@Public()`, which may bypass the throttler guard if `ThrottlerGuard` is set as a global guard with `@SkipThrottle()` for `@Public()` routes. There is no explicit `@Throttle()` decorator on the webhook. A misbehaving or malicious Chatwoot instance could flood the endpoint, queuing unbounded Bull jobs.

**Fix:** Add an explicit rate limit:
```typescript
@Throttle({ default: { limit: 200, ttl: 60000 } })
@Post()
async handleWebhook(...) {}
```

---

### I-6: Bull Queue Jobs Never Cleaned — Unbounded Memory Growth
**File:** `chatwoot-webhook.service.ts:159-160`
**Severity:** IMPORTANT — performance/ops

```typescript
removeOnComplete: false, // Keep for debugging
removeOnFail: false,
```
Both flags are `false`, meaning every processed job and every failed job remains in Redis forever. In production with sustained webhook traffic this will exhaust Redis memory.

**Fix:**
```typescript
removeOnComplete: { count: 1000 }, // Keep last 1000 for debugging
removeOnFail: { count: 500, age: 7 * 24 * 3600 }, // Keep for 7 days
```

---

### I-7: syncAllInboxes Mutates Singleton inboxOrgMapping (Thread-unsafe)
**File:** `chatwoot-sync.service.ts:214-229`
**Severity:** IMPORTANT — reliability

```typescript
// Temporarily add to mapping for this sync
this.inboxOrgMapping[inboxId.toString()] = organizationId;
// ... async operation ...
delete this.inboxOrgMapping[inboxId.toString()];
```
`inboxOrgMapping` is a singleton property of an `@Injectable()` service. If two concurrent `syncAllInboxes` calls run (possible via the admin API), they will corrupt each other's temporary mapping mutations. Node.js is single-threaded for JS but `await` yields between iterations.

**Fix:** Use a local copy of the mapping within the method rather than mutating the singleton:
```typescript
const localMapping = { ...this.inboxOrgMapping };
// use localMapping throughout, never mutate this.inboxOrgMapping
```

---

### I-8: syncSingleConversation Has N+1 Query Pattern
**File:** `chatwoot-sync.service.ts:142-161`
**Severity:** IMPORTANT — performance

For every conversation in the sync batch, a separate `chatwootApiService.listMessages(conversationData.id)` HTTP call is made sequentially. For 25 conversations this is 26 sequential API calls (1 for conversations + 25 for messages). At ~200ms per call this is ~5 seconds minimum for a 25-conversation sync.

**Fix:** Fetch messages in parallel with `Promise.allSettled`:
```typescript
const messageResults = await Promise.allSettled(
  conversations.map(conv => this.chatwootApiService.listMessages(conv.id))
);
```
Or implement cursor-based pagination and batch the sync.

---

### I-9: Sync Limit Parameter Is Not Validated or Capped
**Files:** `chatwoot-sync.controller.ts:19-21`, `chatwoot-sync.service.ts:32`
**Severity:** IMPORTANT — availability

The docstring says "max: 100" but there is no enforcement. A caller can pass `limit: 10000` via the POST body, causing the service to request 10,000 conversations from Chatwoot (×4 statuses when `status=all`), potentially timing out and generating massive load.

**Fix:**
```typescript
// In service:
const effectiveLimit = Math.min(limit, 100);
```

---

### I-10: run-sync.ts Script Does Not Close App After Lock Released
**File:** `scripts/run-sync.ts:118-130`
**Severity:** IMPORTANT — reliability

The `releaseLock` is in the `finally` block, but `app.close()` is in the outer `finally` after the outer try/catch. If the script exits via `process.exit(0)` at line 95, the outer `finally` block with `app.close()` still executes — but the Redis connection in `SyncLockService` may not be properly shut down before process exit since `onModuleDestroy` is called asynchronously.

More importantly: the lock is released **after** `process.exit(1)` at line 118 in the error branch — `process.exit` is synchronous and will terminate before the finally block runs, **leaking the lock for 30 minutes**.

**Fix:**
```typescript
} catch (error: any) {
  // ... log and notify ...
  await lockService.releaseLock(jobId); // release BEFORE exit
  await historyService.failSyncExecution(executionId, [...]);
  process.exit(1);
}
```

---

## MINOR Issues

### M-1: Inbox Mapping Loading Is Duplicated in Two Services
**Files:** `chatwoot-webhook.service.ts:31-44`, `chatwoot-sync.service.ts:24-26`
**Severity:** MINOR — DRY violation

Both `ChatwootWebhookService` and `ChatwootSyncService` independently parse `CHATWOOT_INBOX_ORG_MAPPING`. This is a DRY violation and means mapping changes require code changes in two places. Extract into a dedicated `ChatwootConfigService` or use NestJS `registerAs` configuration.

---

### M-2: determinePriority Accepts `any` Type
**File:** `chatwoot-webhook.service.ts:224`
**Severity:** MINOR — type safety

```typescript
private determinePriority(conversation: any): number {
```
Should accept `ChatwootConversationDto` or a properly typed subset.

---

### M-3: syncSingleConversation Uses Extensive `as any` Casts
**File:** `chatwoot-sync.service.ts:110-138`
**Severity:** MINOR — type safety

Both `contactService.findOrCreate(...)` and `conversationService.findOrCreate(...)` calls cast their argument objects `as any` to bypass type checking. This means the compiler cannot catch field name mismatches between the Chatwoot API response and the DTO. Create a proper mapping function or define an interface for the raw API response.

---

### M-4: `SyncStatusController` Has No Swagger Decorators
**File:** `controllers/sync-status.controller.ts`
**Severity:** MINOR — documentation

None of the endpoints have `@ApiOperation`, `@ApiResponse`, or `@ApiBearerAuth` decorators, so they are invisible in the Swagger UI.

---

### M-5: `ChatwootMessageDto.content` Is `@IsString()` But Not `@IsNotEmpty()`
**File:** `dto/chatwoot-webhook-event.dto.ts:73-74`
**Severity:** MINOR — validation

An empty string `content` passes validation and would be stored. The service falls back to `messageDto.content || ''` anyway, but `@IsString()` should be paired with `@IsOptional()` if empty strings are valid, or `@IsNotEmpty()` if they're not.

---

### M-6: `ChatwootMessageDto.sender_type` Is Required But Can Be Null From API
**File:** `dto/chatwoot-webhook-event.dto.ts:84`, `chatwoot-message.service.ts:51`
**Severity:** MINOR — validation/runtime

The DTO declares `sender_type!: string` (required), but the service has a comment and fallback:
```typescript
// sender_type can be null in API response, fallback to sender.type
const senderType = messageDto.sender_type || (messageDto as any).sender?.type || 'contact';
```
The `as any` cast to access `sender.type` is a code smell. The DTO should declare these optional fields properly and the fallback should be typed.

---

### M-7: No Swagger/OpenAPI Annotations on Any Chatwoot Controller
**Files:** All three controllers
**Severity:** MINOR — documentation

No `@ApiTags`, `@ApiOperation`, `@ApiResponse` decorators on any controller or endpoint. Adds friction during API consumption.

---

### M-8: `chatwoot-sync.service.ts` Exceeds 200-Line File Size Limit
**File:** `chatwoot-sync.service.ts` (257 lines)
**Severity:** MINOR — code standards

Per project coding standards (max 200 lines per file), this file exceeds the limit by 57 lines. The `syncAllInboxes` method (lines 178-255) could be extracted to a separate service or strategy.

---

### M-9: `chatwoot-api.service.ts` Exceeds 200-Line File Size Limit
**File:** `chatwoot-api.service.ts` (244 lines)
**Severity:** MINOR — code standards

Same as M-8. The `listConversations` method with its multi-status fetching logic (lines 154-181) is a good candidate for extraction.

---

### M-10: API Token Logged at Startup as Empty String
**File:** `chatwoot-api.service.ts:31`
**Severity:** MINOR — observability

```typescript
this.logger.log(`Chatwoot API initialized: ${this.baseUrl}, account: ${this.accountId}`);
```
The token is not logged here (good), but there is no validation that `this.apiToken` is non-empty at startup. A missing token will silently result in all outbound API calls returning 401 errors only at runtime.

**Fix:** Add startup validation:
```typescript
if (!this.apiToken) {
  this.logger.error('CHATWOOT_API_TOKEN not configured — outbound API calls will fail');
}
```

---

## Positive Observations

1. **Good idempotency in message creation** — `chatwoot-message.service.ts:37-43` correctly checks for existing messages before creating, preventing duplicate inserts from Chatwoot retries.
2. **Distributed lock is well-implemented** — `sync-lock.service.ts` uses atomic Redis `SET NX EX` for acquisition and a Lua script for atomic conditional delete on release. This is the correct pattern.
3. **Constant-time comparison exists** — `chatwoot-signature.guard.ts:52-61` implements a character-by-character XOR comparison, showing awareness of timing attacks. Should be upgraded to `crypto.timingSafeEqual` (I-1).
4. **Good error isolation in sync loop** — `chatwoot-sync.service.ts:71-79` wraps each conversation sync in try/catch, counting errors without aborting the entire batch.
5. **Proper multi-tenant data segregation** — all create operations correctly include `organizationId`, and queries are scoped appropriately.
6. **`@Global()` PrismaModule** — `prisma.module.ts` is marked `@Global()` so `ChatwootModule` correctly omits `PrismaModule` from its imports while still having `PrismaService` injected.
7. **Webhook returns 200 even on processing errors** — `chatwoot-webhook.controller.ts:29-36` correctly returns HTTP 200 on processing failure to prevent Chatwoot from retrying unprocessable events.
8. **Message type integer mapping** — `chatwoot-message.service.ts:15-26` correctly handles Chatwoot's integer message_type in API responses vs string in webhook events.

---

## Recommended Actions (Prioritized)

1. **[CRITICAL]** Re-enable `ChatwootSignatureGuard` in `chatwoot-webhook.controller.ts:21` and fix raw body computation (C-1, I-1).
2. **[CRITICAL]** Add `@Roles()` + `RolesGuard` to `ChatwootSyncController` and `SyncStatusController` (C-2).
3. **[CRITICAL]** Fix `getSyncHistory`/`getSyncStats` to use authenticated organization context instead of `DEFAULT_ORG_ID` (C-3).
4. **[IMPORTANT]** Replace find-then-create with Prisma `upsert` in `ChatwootContactService` and `ChatwootConversationService` (I-2).
5. **[IMPORTANT]** Add `organizationId` filter to `findByChatwootId` for defense-in-depth (I-3).
6. **[IMPORTANT]** Fix `removeOnComplete`/`removeOnFail` to bounded values to prevent Redis memory leak (I-6).
7. **[IMPORTANT]** Fix `process.exit` before lock release in `scripts/run-sync.ts` error path (I-10).
8. **[IMPORTANT]** Replace singleton `inboxOrgMapping` mutation in `syncAllInboxes` with local copy (I-7).
9. **[IMPORTANT]** Add rate limiting to webhook endpoint (I-5).
10. **[IMPORTANT]** Parallelize message fetching in `syncSingleConversation` with `Promise.allSettled` (I-8).
11. **[IMPORTANT]** Cap `limit` parameter to 100 in sync service (I-9).
12. **[MINOR]** Extract inbox mapping loading into shared `ChatwootConfigService` (M-1).
13. **[MINOR]** Replace direct `new Redis()` in `SyncLockService` with shared Redis provider (I-4).
14. **[MINOR]** Type `syncSingleConversation` parameter with a proper interface instead of `any` (M-3).
15. **[MINOR]** Add startup validation for `CHATWOOT_API_TOKEN` being non-empty (M-10).

---

## Metrics
- **Type Coverage:** ~85% (several `any` casts in sync service, webhook service priority method)
- **Test Coverage:** 0% (no test files for the integration layer)
- **Linting Issues:** 0 TypeScript compile errors
- **Files over 200-line limit:** 2 (`chatwoot-sync.service.ts` at 257 lines, `chatwoot-api.service.ts` at 244 lines)

---

## Unresolved Questions

1. Is Chatwoot's HMAC signature format `sha256=<hex>` (with prefix) or raw hex? The guard compares `signature` directly to the computed hex — if Chatwoot prepends `sha256=`, the comparison always fails.
2. Is there an existing Redis provider/module that `SyncLockService` should share, or is a new one intended?
3. Are the `TODO: Get from tenant context/auth` comments (sync-status.controller.ts) tracked in a backlog, or are they genuinely unplanned?
4. `SyncHistoryService` does not integrate with `ChatwootSyncService` — the sync service never calls `createSyncExecution` or `completeSyncExecution`. The history tracking exists only in `run-sync.ts`. Is this intentional?
