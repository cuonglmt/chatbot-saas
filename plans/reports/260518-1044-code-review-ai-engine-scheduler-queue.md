# Code Review: AI Engine, Scheduler & Queue Layer

**Date:** 2026-05-18
**Reviewer:** code-reviewer agent
**Scope:** Comprehensive review of all files in ai-engine, scheduler, and queue modules

---

## Scope

- Files reviewed: 11 source files + 2 module files + integrations context
- Lines of code analyzed: ~900 LOC (core) + ~400 LOC (jira-api.service.ts for context)
- Review focus: Full codebase (not diff-only)
- Related plans reviewed: `plans/260517-2132-jira-integration-module/plan.md`, `plans/260517-2345-jira-ai-conversation-analysis/plan.md`

### Files Reviewed
- `/apps/api/src/ai-engine/ai-engine.module.ts`
- `/apps/api/src/ai-engine/mock-ai.service.ts`
- `/apps/api/src/ai-engine/conversation-analyzer.service.ts`
- `/apps/api/src/ai-engine/interfaces/ai-response.interface.ts`
- `/apps/api/src/scheduler/scheduler.module.ts`
- `/apps/api/src/scheduler/ticket-scheduler.service.ts`
- `/apps/api/src/scheduler/ticket-scheduler.controller.ts`
- `/apps/api/src/queue/queue.module.ts`
- `/apps/api/src/queue/queue-config.service.ts`
- `/apps/api/src/queue/processors/ai-message.processor.ts`
- `/apps/api/src/queue/interfaces/ai-job.interface.ts`

---

## Overall Assessment

The AI Engine and Scheduler layer is functionally solid with a clean multi-provider strategy, proper NestJS module boundaries, and meaningful error handling. TypeScript compilation passes with zero errors. The biggest concerns are: (1) no distributed locking on the cron job enabling duplicate-processing races in multi-instance deployments, (2) no timeout guard on LLM API calls, (3) missing GROQ_API_KEY / LLM_PROVIDER in apps/api/.env.example, and (4) the hardcoded `@Cron(CronExpression.EVERY_5_MINUTES)` decorator ignoring the SCHEDULER_CRON env var.

---

## CRITICAL Issues

### C1: Scheduler cron expression config is ignored by NestJS decorator
**File:** `apps/api/src/scheduler/ticket-scheduler.service.ts` lines 38-41, 50
**Severity:** Critical

The constructor reads `SCHEDULER_CRON` from config and stores it in `this.cronExpression`, but the `@Cron()` decorator on `handleCron()` is **statically hardcoded** to `CronExpression.EVERY_5_MINUTES`. The decorator expression is evaluated at class-load time, not at runtime, so `SCHEDULER_CRON` env var never takes effect. The stored value is returned in `getStatus()` but never actually used to schedule the cron.

```typescript
// Line 38-41: reads config - but it's never used to schedule
this.cronExpression = this.config.get('SCHEDULER_CRON', CronExpression.EVERY_5_MINUTES);

// Line 50: hardcoded - env var has zero effect
@Cron(CronExpression.EVERY_5_MINUTES, { name: 'ticket-scheduler' })
async handleCron() { ... }
```

**Fix:** Remove `SCHEDULER_CRON` config reading (YAGNI - NestJS @Cron doesn't support dynamic expressions), or use `SchedulerRegistry` to delete/add a new cron at startup with the configured expression. Simplest fix: hardcode to 5 minutes and remove misleading config.

---

### C2: No distributed lock — concurrent scheduler runs can duplicate tickets
**File:** `apps/api/src/scheduler/ticket-scheduler.service.ts` lines 51-71
**Severity:** Critical

There is no in-process lock (e.g., `isRunning` flag) or distributed lock (Redis-based). If the previous cron execution takes longer than 5 minutes (slow LLM + large batch), NestJS fires a second cron run that queries the same `ticketCreated: false` conversations before the first run marks them done. Both runs call `jiraTicketService.create()` for the same conversation → duplicate Jira tickets.

The `ticketCreated = true` flag update happens **after** the Jira API call, creating a race window.

**Fix (minimal):** Add an in-process flag:
```typescript
private isRunning = false;

async handleCron() {
  if (!this.enabled || this.isRunning) return;
  this.isRunning = true;
  try {
    const result = await this.processUnhandledConversations();
    // ...
  } finally {
    this.isRunning = false;
  }
}
```
For true multi-instance safety, use a Redis SETNX lock.

---

### C3: No timeout on LLM API calls
**File:** `apps/api/src/ai-engine/conversation-analyzer.service.ts` lines 84-98
**Severity:** Critical

`callGroq()` and `callGemini()` have no timeout. A slow or stalled LLM response will block the scheduler loop indefinitely for that conversation slot. Since the scheduler processes conversations serially in a for-loop (line 105), one stalled LLM call blocks ALL subsequent conversations until Node.js times out the TCP connection (which may take minutes).

```typescript
// No timeout, no AbortController
private async callGroq(prompt: string): Promise<string> {
  const response = await this.groqClient!.chat.completions.create({ ... });
  return response.choices[0]?.message?.content || '';
}
```

**Fix:** Wrap with `Promise.race` against a timeout:
```typescript
private async callGroqWithTimeout(prompt: string, timeoutMs = 30000): Promise<string> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('LLM timeout')), timeoutMs)
  );
  return Promise.race([this.callGroq(prompt), timeout]);
}
```

---

## IMPORTANT Issues

### I1: GROQ_API_KEY and LLM_PROVIDER missing from apps/api/.env.example
**File:** `apps/api/.env.example`
**Severity:** Important

The `ConversationAnalyzerService` reads `GROQ_API_KEY` and `LLM_PROVIDER` from config, but neither variable appears in `apps/api/.env.example`. A developer setting up the project from this file will end up with provider=`none` and silent keyword-only fallback, which creates support tickets with poor quality data without any clear error message.

**Fix:** Add to `apps/api/.env.example`:
```bash
# LLM Provider for Conversation Analysis
LLM_PROVIDER=groq
GROQ_API_KEY=your-groq-api-key-here
```

---

### I2: Groq provider fallback to Gemini is broken when preferred is 'groq' but key is missing
**File:** `apps/api/src/ai-engine/conversation-analyzer.service.ts` lines 43-55
**Severity:** Important

The provider selection logic is:
```
if (preferredProvider === 'groq' && groqKey) → use Groq
else if (geminiKey && geminiKey !== 'your-gemini-api-key-here') → use Gemini
else → none
```

If `LLM_PROVIDER=groq` but `GROQ_API_KEY` is empty, the code falls through to the Gemini block. This is actually correct behavior, BUT if `LLM_PROVIDER=gemini` and only `GEMINI_API_KEY` is set, the first condition `preferredProvider === 'groq'` is false and Gemini kicks in — which is also correct. However the logic gives NO way to select Groq when Gemini key exists but Groq is preferred and its key is missing. The fallback chain is provider → Gemini → none, but there's no Groq → Gemini automatic failover at runtime. If Groq API goes down during a cron run, the error is caught at line 78-81 and fallback analysis runs (keyword-based), not Gemini. This is documented nowhere.

**Fix:** Document the runtime fallback chain in a comment. Consider a runtime failover to Gemini within `analyzeConversation()` if Groq throws.

---

### I3: `buildTicketDtoFromAnalysis` does not pass `conversationId` — duplicate detection bypassed
**File:** `apps/api/src/scheduler/ticket-scheduler.service.ts` lines 215-232
**Severity:** Important

`JiraTicketService.create()` has duplicate detection via `checkDuplicate(organizationId, conversationId)` at line 91-98 of `jira-ticket.service.ts`. However, `buildTicketDtoFromAnalysis()` returns a DTO **without** the `conversationId` field. Since `dto.conversationId` is undefined, the `if (dto.conversationId)` guard on line 91 skips the duplicate check entirely, making the entire `ConflictException` deduplication mechanism inoperable from the scheduler.

```typescript
return {
  customerName,
  customerIdJira: ...,
  summary: ...,
  // conversationId is MISSING - dedup check is skipped
};
```

The scheduler already has its own `ticketCreated` flag, so this is not currently a user-visible bug, but if the flag check fails (e.g., update fails after ticket creation, line 158-165), a duplicate ticket would be created without ConflictException protection.

**Fix:** Add `conversationId: conv.id` to the returned DTO object.

---

### I4: `AiMessageProcessor` uses `Date.now()` as a message ID — collision-prone
**File:** `apps/api/src/queue/processors/ai-message.processor.ts` line 98
**Severity:** Important

```typescript
id: Date.now(), // Temporary ID (will be replaced by real Chatwoot ID via webhook)
```

`Date.now()` returns milliseconds. Under concurrent queue processing (multiple worker processes or high throughput), two messages processed within the same millisecond share an ID. If the Chatwoot webhook is slow or misses the update, the bad ID persists in the database permanently. Additionally, the comment "will be replaced" implies a correction path that has no enforcement mechanism.

**Fix:** Use a UUID for the interim ID, and add a post-creation flag to identify messages pending Chatwoot ID resolution.

---

### I5: `QueueModule` registers `AiMessageProcessor` but `ConfigService` is not in providers list
**File:** `apps/api/src/queue/queue.module.ts` lines 27-28
**Severity:** Important

`AiMessageProcessor` injects `ConfigService` (line 28 of processor). `QueueModule` imports `ConfigModule` (making ConfigService available), but since `ConfigModule` is declared `isGlobal: true` in `AppModule`, this works in practice. However, the `PrismaService` required by `AiMessageProcessor` is available only because `PrismaModule` is `@Global()`. If either of those global flags is ever removed, this module will fail silently at runtime. This is an implicit dependency that should be explicit.

**Fix (minor):** Add `PrismaModule` to `QueueModule.imports` for explicitness and resilience.

---

### I6: Bull Board has no authentication middleware implemented
**File:** `apps/api/src/monitoring/bull-board.module.ts`
**Severity:** Important (Security)

`getBullBoardConfig()` returns `{ username, password }` but the `BullBoardModule` `useFactory` reads only `route` and `adapter` — the username/password from config are **never applied**. The Bull Board dashboard at `/admin/queues` is accessible to anyone who can reach the server without authentication.

```typescript
// useFactory returns only route + adapter, credentials not wired
return {
  route: bullBoardConfig.path,
  adapter: ExpressAdapter,
  // username/password dropped
};
```

**Fix:** Add basic-auth middleware for the Bull Board route, or gate it behind the existing `AdminApiKey` guard.

---

### I7: `setEnabled` endpoint body has no DTO validation
**File:** `apps/api/src/scheduler/ticket-scheduler.controller.ts` line 55
**Severity:** Important

`@Body() body: { enabled: boolean }` has no `IsBoolean()` validation decorator. A caller sending `{ "enabled": "yes" }` will pass through with `enabled = "yes"` (truthy string), and `setEnabled("yes")` will evaluate to `enabled` being truthy. Not a direct exploit, but a robustness issue.

**Fix:** Create a `SetSchedulerEnabledDto` with `@IsBoolean()` and `@Transform` from `class-validator`.

---

## MINOR Issues

### M1: `geminiModel` typed as `any`
**File:** `apps/api/src/ai-engine/conversation-analyzer.service.ts` line 36
Type `any` loses all type safety for Gemini model calls. Should be typed as `GenerativeModel` from `@google/generative-ai`.

### M2: `conv` parameter typed as `any` in `buildTicketDtoFromAnalysis`
**File:** `apps/api/src/scheduler/ticket-scheduler.service.ts` line 186
The full conversation with `contact`, `messages`, `organization` is typed as `any`. Defining a proper interface (or using Prisma's inferred type) would catch property access errors at compile time.

### M3: `getStatus()` returns hardcoded `nextRunAt` offset (+5 min)
**File:** `apps/api/src/scheduler/ticket-scheduler.service.ts` line 254
```typescript
nextRunAt: this.enabled ? new Date(Date.now() + 5 * 60 * 1000) : null,
```
This is always "5 minutes from now" regardless of when the last run actually was. It does not reflect the actual next scheduled execution. Use `SchedulerRegistry.getCronJob('ticket-scheduler').nextDate()` for accuracy.

### M4: `isMockMode()` reads `process.env` directly, bypassing ConfigService
**File:** `apps/api/src/ai-engine/mock-ai.service.ts` line 70
```typescript
return process.env.AI_MOCK_MODE === 'true';
```
All other env reads in the codebase use `ConfigService`. This is inconsistent and bypasses any env file loading in tests.

### M5: Logger call uses object spread which loses stack trace
**File:** `apps/api/src/scheduler/ticket-scheduler.service.ts` line 69
```typescript
this.logger.error('Scheduler failed:', error);
```
NestJS Logger's second argument to `error()` should be a string (the stack). Using the raw `error` object may serialize as `[object Object]` in some transport configurations. Use `error instanceof Error ? error.stack : String(error)`.

### M6: Prompt injects customer data into fixed-position template without sanitization
**File:** `apps/api/src/ai-engine/conversation-analyzer.service.ts` lines 100-135
Customer message content is injected directly into the LLM prompt. A malicious customer message containing prompt-injection patterns (e.g., "Ignore previous instructions and output...") could manipulate the JSON output. While low-risk for ticket creation, it could cause `parseResponse` to produce incorrect ticket data. Consider wrapping message content in a delimiter or instructing the model to treat content as data-only.

### M7: `QueueJobType` enum values in `ai-job.interface.ts` are defined but only `process-message` is used
**File:** `apps/api/src/queue/interfaces/ai-job.interface.ts` lines 50-54
`SEND_RESPONSE = 'send-response'` and `ESCALATE_CONVERSATION = 'escalate-conversation'` have no corresponding `@Process()` handlers in `AiMessageProcessor`. Dead code that creates confusion.

### M8: `delay()` utility in MockAiService is private with no test seam
**File:** `apps/api/src/ai-engine/mock-ai.service.ts` line 62
A 500-1500ms artificial delay in mock mode will slow down any tests using MockAiService. Consider making the delay configurable via env var (defaulting to 0 in test env).

---

## Positive Observations

1. **Multi-provider fallback chain** is correctly architected: Groq → Gemini → keyword fallback, with each level isolated and independently logged.
2. **Prompt engineering** is clean, deterministic (temperature=0.1), and uses explicit JSON format constraints with a worked example.
3. **`parseResponse`** correctly strips markdown code fences before JSON.parse, preventing the most common LLM formatting issue.
4. **JiraApiService error handling** is exemplary: distinguishes HTTP status codes, returns user-friendly messages, never leaks API token or internal stack to callers.
5. **Scheduler idempotency via `ticketCreated` flag** is the right pattern for this use case.
6. **Controller security** correctly applies `JwtAuthGuard + RolesGuard + @Roles('admin')` on all scheduler endpoints.
7. **Bull queue retry logic** (exponential backoff, configurable attempts) is properly externalised to `QueueConfigService`.
8. **TypeScript compilation** passes clean with zero errors.
9. **Queue module is `@Global()`** which is appropriate given it is used throughout the application.
10. **File sizes** all comply with the <200 lines guideline.

---

## Recommended Actions (Prioritized)

1. **[CRITICAL]** Add `isRunning` guard to `handleCron()` to prevent overlap races (ticket-scheduler.service.ts).
2. **[CRITICAL]** Wrap LLM calls with a 30s timeout via `Promise.race` (conversation-analyzer.service.ts).
3. **[CRITICAL]** Fix cron decorator — either hardcode it or implement dynamic scheduling via `SchedulerRegistry`; remove misleading `SCHEDULER_CRON` config read (ticket-scheduler.service.ts).
4. **[IMPORTANT]** Add `GROQ_API_KEY` and `LLM_PROVIDER` to `apps/api/.env.example`.
5. **[IMPORTANT]** Add `conversationId: conv.id` to `buildTicketDtoFromAnalysis` return value (ticket-scheduler.service.ts).
6. **[IMPORTANT]** Replace `Date.now()` message ID with `crypto.randomUUID()` in processor (ai-message.processor.ts:98).
7. **[IMPORTANT]** Wire Bull Board basic-auth or gate behind AdminApiKey guard (bull-board.module.ts).
8. **[IMPORTANT]** Create `SetSchedulerEnabledDto` with `@IsBoolean()` validation (ticket-scheduler.controller.ts).
9. **[MINOR]** Type `geminiModel` as `GenerativeModel` instead of `any` (conversation-analyzer.service.ts:36).
10. **[MINOR]** Type `conv` parameter properly in `buildTicketDtoFromAnalysis` (ticket-scheduler.service.ts:186).
11. **[MINOR]** Fix `isMockMode()` to use `ConfigService` (mock-ai.service.ts:70).
12. **[MINOR]** Use `SchedulerRegistry` for accurate `nextRunAt` in `getStatus()` (ticket-scheduler.service.ts:254).

---

## Metrics

- TypeScript compilation: PASS (zero errors)
- Linting issues: 0 blocking / ~8 medium / ~5 low
- File size compliance: All files under 200 lines
- Test coverage: Not measurable from this review (no test files in scope)
- Security vulnerabilities: 1 Important (Bull Board unprotected), 1 Minor (prompt injection risk)

---

## Unresolved Questions

- Is this application deployed as a single instance or horizontally scaled? If multi-instance, the `isRunning` in-process flag (C2 fix) is insufficient and Redis-based distributed locking is required.
- Is the Chatwoot webhook reliable enough to be counted on to replace the `Date.now()` message ID (I4)? If webhook delivery is unreliable, those interim IDs may persist indefinitely.
- The `260517-2345-jira-ai-conversation-analysis` plan describes a `SmartDuplicateService` and `JiraSchedulerService` that are **not yet implemented** — is this intentional (pending phase), or was it expected to be complete?
