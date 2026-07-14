# Code Review Report — Knowledge Base, RAG, Departments, SLA Policies

**Date:** 2026-05-18
**Reviewer:** code-reviewer agent
**Branch:** master

---

## Code Review Summary

### Scope
- Files reviewed: 35 files (services, controllers, modules, DTOs, interfaces, tests, schema)
- Lines of code analyzed: ~2,500 (excluding schema)
- Review focus: Full codebase review of 4 modules
- Updated plans: `plans/260513-1815-phase-04-knowledge-base-v2/plan.md`

**Modules covered:**
- `apps/api/src/modules/knowledge-base/` (12 files)
- `apps/api/src/modules/rag/` (13 files)
- `apps/api/src/modules/departments/` (9 files)
- `apps/api/src/modules/sla-policies/` (7 files)

### Overall Assessment

The codebase is well-structured and follows NestJS conventions consistently. TypeScript type check passes with zero errors. All 33 unit tests pass (14.6s). Security patterns are largely sound with multi-tenant isolation via `organizationId` on all queries. The RAG pipeline (chunking → embedding → hybrid search with RRF) is correctly implemented. Key concerns are: one persistent known security issue (`findMany()` missing visibility filter), file size violations (service files exceeding 200-line limit), an in-memory rate-limit counter that resets on restart, and SQL injection risk from interpolated `TEXT_CONFIG` constant in raw queries.

---

## CRITICAL Issues

### 1. `findMany()` Missing Visibility Filter (KNOWN, UNRESOLVED)
**File:** `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`, lines 283–351
**Severity:** CRITICAL — data leakage across visibility boundaries

`findMany()` is marked `@deprecated` but the deprecation warning is log-only; it remains callable and returns all organization documents ignoring `private`/`department` visibility rules. Any caller (internal service, future endpoint) can bypass visibility checks.

The plan's own review (2026-05-17) flagged this as a "Must Fix Before Merge" item, but it is still unresolved.

**Suggested fix — option A (remove the method entirely since no controller uses it):**
Delete `findMany()` if no external callers exist. Verify with:
```bash
grep -r "findMany\b" apps/api/src/modules/knowledge-base/
```

**Option B (add visibility filter if callers need it):**
```typescript
async findMany(organizationId: string, userId: string, query: QueryKnowledgeBaseDto) {
  const context = await this.getUserContext(organizationId, userId);
  const visibilityWhere = VisibilityFilter.buildWhere(context);
  const where = { ...visibilityWhere, ...buildFilters(query) };
  // ...
}
```

---

### 2. SQL Injection Risk via Interpolated `TEXT_CONFIG` Constant
**File:** `apps/api/src/modules/rag/services/full-text-search.service.ts`, lines 79–90
**Severity:** CRITICAL (low exploitability since constant is hardcoded, but the pattern is dangerous)

`this.TEXT_CONFIG` is interpolated directly into the raw SQL string:
```typescript
to_tsvector('${this.TEXT_CONFIG}', kc.content)
plainto_tsquery('${this.TEXT_CONFIG}', ${queryParam})
```

If `TEXT_CONFIG` is ever made configurable (e.g., via per-organization language settings), this becomes a direct SQL injection vector. The `queryText` itself is correctly parameterized, but the config interpolation sets a dangerous precedent.

**Fix:** Use a whitelisted constant validation or move to a static value:
```typescript
private readonly SAFE_TEXT_CONFIGS = ['vietnamese', 'english', 'simple'] as const;
// validate before interpolation, or cast the config as a verified enum
```

---

## IMPORTANT Issues

### 3. In-Memory Rate Limit Counter Resets on Restart
**File:** `apps/api/src/modules/rag/services/embedding-generation.service.ts`, lines 19–21
**Severity:** HIGH — daily Gemini quota can be exceeded in multi-instance or restart scenarios

```typescript
private requestCount = 0;
private readonly DAILY_LIMIT = 1500;
```

A service restart resets the counter. Under load or after a crash/redeploy, the full 1,500 request quota could be consumed multiple times per day.

**Fix:** Use Redis or a DB-backed counter keyed by date:
```typescript
const today = new Date().toISOString().split('T')[0];
const key = `embedding:rate:${today}`;
const count = await this.redis.incr(key);
await this.redis.expire(key, 86400);
```

### 4. `batchGenerate()` Embedding Index Misalignment
**File:** `apps/api/src/modules/rag/services/embedding-generation.service.ts`, lines 105–149
**Severity:** HIGH — chunks saved with wrong content

When batch embeddings are generated and some fail, `embeddings[]` is compacted (successful-only), but `failedIndices` tracks original positions. In `knowledge-base.service.ts` lines 146–157, the mapping logic:

```typescript
const successfulChunks = chunks
  .map((chunk, idx) => ({
    ...
    embedding: embeddingResult.embeddings[idx], // <-- idx into original array
  }))
  .filter((chunk) => chunk.embedding !== undefined);
```

`embeddingResult.embeddings[idx]` uses the **original** index but `embeddings` is a compact array of successful results only. If chunk index 2 fails, chunks 3, 4... will be paired with `embeddings[3]`, `embeddings[4]`... which are actually the embeddings of chunks 4, 5.... This means **wrong embeddings are stored for wrong chunks**.

**Fix:** `batchGenerate` should return a sparse array or a map:
```typescript
// In BatchEmbeddingResult, use a Map<originalIndex, number[]>
// Or return embeddings as sparse array with undefined at failed positions
embeddings: texts.map((_, i) => failedIndices.includes(i) ? undefined : embeddings[successIdx++])
```

### 5. Hardcoded 768-Dimension Check in Vector Search
**File:** `apps/api/src/modules/rag/services/vector-search.service.ts`, line 65
**Severity:** HIGH — breaks if embedding dimension changes

```typescript
if (queryEmbedding.length !== 768) {
  throw new Error(`Invalid embedding dimension: ${queryEmbedding.length} (expected: 768)`);
}
```

Dimension is also set via `GEMINI_OUTPUT_DIMENSIONALITY` env var in `EmbeddingGenerationService`. If the dimension changes in config, `VectorSearchService` will reject all queries without a code change. This coupling is fragile.

**Fix:** Inject a shared config value or have `VectorSearchService` read the same env var:
```typescript
private readonly expectedDimension = this.configService.get<number>('GEMINI_OUTPUT_DIMENSIONALITY') ?? 768;
```
`VectorSearchService` currently does not inject `ConfigService` — add it to constructor.

### 6. `createMany()` Assumes All Chunks Belong to Same KB
**File:** `apps/api/src/modules/knowledge-base/knowledge-chunk.service.ts`, lines 53–55

```typescript
const knowledgeBaseId = chunks[0].knowledgeBaseId;
const kb = await this.prisma.knowledgeBase.findFirst({
  where: { id: knowledgeBaseId, organizationId },
});
```

Only the first chunk's `knowledgeBaseId` is verified. If `chunks` contains items with different `knowledgeBaseId` values (e.g., from a malformed API call to `POST /knowledge-base/:id/chunks`), the second KB is never validated against the organization, creating a potential cross-tenant write.

**Fix:**
```typescript
const kbIds = [...new Set(chunks.map(c => c.knowledgeBaseId))];
const validKbs = await this.prisma.knowledgeBase.count({
  where: { id: { in: kbIds }, organizationId },
});
if (validKbs !== kbIds.length) throw new NotFoundException('...');
```

### 7. `update()` in `DepartmentsService` Passes Full DTO to Prisma
**File:** `apps/api/src/modules/departments/departments.service.ts`, line 184

```typescript
const updated = await this.prisma.department.update({
  where: { id: departmentId },
  data: dto,  // <-- raw DTO passed directly
  ...
});
```

`UpdateDepartmentDto` fields are all optional, so this is functionally safe currently. However, if a future field is added to the DTO that should not be directly mapped (e.g., `organizationId`), it would be silently accepted. This is a pattern risk.

**Fix:** Spread explicitly or use `Prisma.DepartmentUpdateInput`:
```typescript
data: {
  ...(dto.name && { name: dto.name }),
  ...(dto.slug && { slug: dto.slug }),
  ...(dto.settings !== undefined && { settings: dto.settings }),
  ...(dto.canAccessSharedKb !== undefined && { canAccessSharedKb: dto.canAccessSharedKb }),
},
```

### 8. SLA `setDefault()` is Not Atomic (Race Condition)
**File:** `apps/api/src/modules/sla-policies/sla-policies.service.ts`, lines 151–162
**Severity:** MEDIUM-HIGH

Two separate `updateMany` + `update` calls:
```typescript
await this.prisma.slaPolicy.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } });
await this.prisma.slaPolicy.update({ where: { id }, data: { isDefault: true } });
```

Under concurrent requests, two policies could be set as default simultaneously. Same pattern exists in `create()` lines 47–51 and `update()` lines 98–103.

**Fix:** Wrap in `prisma.$transaction()`:
```typescript
await this.prisma.$transaction([
  this.prisma.slaPolicy.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } }),
  this.prisma.slaPolicy.update({ where: { id }, data: { isDefault: true } }),
]);
```

### 9. `KnowledgeBaseModule` Missing `PrismaModule` Import
**File:** `apps/api/src/modules/knowledge-base/knowledge-base.module.ts`
**Severity:** MEDIUM-HIGH

`KnowledgeBaseModule` imports only `RagModule` but uses `PrismaService` directly (via `KnowledgeBaseService` and `KnowledgeChunkService`). This works only because `PrismaModule` is likely globally registered, but it is not explicitly declared as a dependency. If global scope is removed or the module is tested in isolation, it will fail.

**Fix:**
```typescript
imports: [RagModule, PrismaModule],
```

### 10. `departments.service.ts` and `sla-policies.service.ts` Exceed 200-Line Limit
**Files:**
- `departments.service.ts`: 236 lines
- `sla-policies.service.ts`: 220 lines
- `knowledge-base.service.ts`: 485 lines (241% over)

Per project standards, files must be under 200 lines. The KB service is the most severe violation at nearly 2.5x the limit.

---

## MINOR Issues

### 11. `VisibilityContext` Interface Duplicated
**Files:**
- `apps/api/src/modules/knowledge-base/interfaces/knowledge-base.interface.ts`, lines 13–18
- `apps/api/src/modules/knowledge-base/utils/visibility-filter.ts`, lines 3–8

`VisibilityContext` is defined in both files with identical shape. The interface in `knowledge-base.interface.ts` is unused (the service imports from `visibility-filter.ts` directly at line 16).

**Fix:** Remove duplicate from `knowledge-base.interface.ts` and update the import.

### 12. `PaginatedKnowledgeBase` Uses `KnowledgeBase[]` (Includes Deprecated Fields)
**File:** `apps/api/src/modules/knowledge-base/interfaces/knowledge-base.interface.ts`, line 4

```typescript
data: KnowledgeBase[];
```

The Prisma `KnowledgeBase` model includes `contentChunks` and `embedding` marked as deprecated in the schema. Returning the raw Prisma model exposes these fields to API consumers. A response DTO with `@Exclude()` decorators would be cleaner.

### 13. `ListDepartmentsQueryDto` Missing `@IsInt()` Decorator
**File:** `apps/api/src/modules/departments/dto/list-departments-query.dto.ts`, lines 6–14

```typescript
@IsOptional()
@Type(() => Number)
@Min(1)
page?: number = 1;
```

`@IsInt()` is missing. A float value (e.g., `?page=1.5`) would pass validation and be converted to a float. Contrast with `ListKnowledgeBaseDto` which correctly uses `@IsInt()`.

**Fix:** Add `@IsInt()` to both `page` and `pageSize` fields.

### 14. `CreateKnowledgeChunkDto` Missing `@IsNumber({ each: true })` on Embedding
**File:** `apps/api/src/modules/knowledge-base/dto/create-knowledge-chunk.dto.ts`, lines 38–45

```typescript
@IsOptional()
@IsArray()
embedding?: number[];
```

`IsArray()` alone does not validate array element types. A client could pass `["a", "b"]` as embedding values.

**Fix:**
```typescript
@IsOptional()
@IsArray()
@IsNumber({}, { each: true })
embedding?: number[];
```

### 15. Error Swallowing in `KnowledgeBaseService.create()`
**File:** `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`, lines 180–183

```typescript
} catch (error: any) {
  this.logger.error(`Failed to create knowledge base: ${error.message}`, error.stack);
  throw new BadRequestException('Failed to create knowledge base document');
}
```

The outer `try/catch` wraps the entire create flow including the KB record creation. If a `BadRequestException` (e.g., "Failed to generate embeddings") is thrown internally at line 161, it is caught and re-thrown as a generic `BadRequestException` losing the original message. Also, if the KB record is created but embedding fails, the record stays in `draft` status permanently — there is no cleanup on failure.

**Fix:** Separate the DB creation from the embedding pipeline with distinct error handlers, and add cleanup on embedding failure.

### 16. Hybrid Search Timing Measurement is Incorrect
**File:** `apps/api/src/modules/rag/services/hybrid-search.service.ts`, lines 58–75

```typescript
const vectorStart = Date.now();
const vectorPromise = this.vectorSearchService.searchByText(...);  // Promise created, not awaited yet

const fullTextStart = Date.now();
const fullTextPromise = this.fullTextSearchService.search(...);

const [vectorResults, fullTextResults] = await Promise.all([vectorPromise, fullTextPromise]);

const vectorMs = Date.now() - vectorStart;  // Measures wall time, not vector-only time
const fullTextMs = Date.now() - fullTextStart;  // Same issue
```

Both `vectorMs` and `fullTextMs` measure approximately the same value (wall time from each start to both promises completing). The individual breakdown is misleading.

**Minor fix:** Move the `await` timing inside the settled promises if individual timings matter, or note in comments that the times represent wall time from start.

### 17. `SlaPolicy.getTargets()` Does Not Verify `organizationId`
**File:** `apps/api/src/modules/sla-policies/sla-policies.service.ts`, lines 164–185

```typescript
async getTargets(policyId: string, priority: ...): Promise<{ frt: number; rt: number }> {
  const policy = await this.prisma.slaPolicy.findUnique({ where: { id: policyId } });
```

`findUnique` only uses `id` without `organizationId`. This is an internal method, but if called with an external ID (e.g., from another organization's data), it will return that organization's SLA targets. Should use `findFirst` with `organizationId` as a parameter.

### 18. No Input Length Validation on `content` in `CreateKnowledgeBaseDto`
**File:** `apps/api/src/modules/knowledge-base/dto/create-knowledge-base.dto.ts`, line 29

```typescript
@IsString()
content!: string;
```

No `@MaxLength()` constraint. A client could submit arbitrarily large content (multi-MB), which would be tokenized, chunked, and sent to the Gemini API potentially exhausting both memory and rate limits in one request.

**Fix:** Add `@MaxLength(500000)` or similar reasonable limit, and validate on the service layer before embedding generation.

### 19. `DepartmentsController` Missing Swagger `@ApiTags` and `@ApiBearerAuth`
**File:** `apps/api/src/modules/departments/departments.controller.ts`

No `@ApiTags()`, `@ApiBearerAuth()`, or `@ApiOperation()` decorators. Contrast with `KnowledgeBaseController` which has full Swagger coverage. This leaves the Departments API undocumented in Swagger UI.

### 20. `SlaPoliciesController` Uses Hardcoded Full Path Prefix
**File:** `apps/api/src/modules/sla-policies/sla-policies.controller.ts`, line 20

```typescript
@Controller('api/v1/sla-policies')
```

All other controllers use relative paths (e.g., `@Controller('departments')`). The global prefix `api/v1` is likely set in `main.ts`. This hardcoded prefix means the SLA routes would be double-prefixed if global prefix is applied: `api/v1/api/v1/sla-policies`. Needs verification against `main.ts` setup.

---

## Positive Observations

1. **Multi-tenant isolation is solid**: Every Prisma query in all 4 modules includes `organizationId` in the `where` clause. No cross-tenant data leakage patterns found (except the noted `findMany()` and `getTargets()` issues).

2. **RRF implementation is correct**: The Reciprocal Rank Fusion algorithm in `hybrid-search.service.ts` correctly handles overlapping results from vector and full-text search, assigns higher scores to chunks appearing in both result sets, and properly handles chunks appearing in only one source.

3. **Chunking strategy is reasonable**: Token-based chunking with 512/128 overlap is appropriate for the Gemini embedding model's token limits, and the `gpt-tokenizer` provides consistent tokenization.

4. **Retry logic with exponential backoff** in `EmbeddingGenerationService` is correctly implemented (2^attempt * 1000ms delays).

5. **Soft delete pattern** is consistent — `isActive: false` used across KB, never hard-deletes.

6. **Audit logging** covers all KB and Department mutations with before/after tracking. The `AuditLogEntry` action type union is well-typed.

7. **Visibility filter design** (`VisibilityFilter.buildWhere()`, `.canAccess()`, `.canUpdate()`, `.canDelete()`) is clean and testable. The admin bypass is correctly placed before visibility rules.

8. **Transaction usage** in `KnowledgeChunkService.createMany()` ensures atomicity for bulk chunk creation.

9. **All 33 unit tests pass** with proper mocking and no use of real external services in tests.

10. **Zero TypeScript compilation errors** — full type check passes cleanly.

---

## Recommended Actions

Priority order:

1. **[CRITICAL]** Fix `batchGenerate()` index misalignment (Issue 4) — chunks are being stored with incorrect embeddings, corrupting the vector search index.
2. **[CRITICAL]** Fix or remove `findMany()` visibility bypass (Issue 1) — pre-existing known issue flagged by prior review.
3. **[IMPORTANT]** Add `PrismaModule` to `KnowledgeBaseModule` imports (Issue 9).
4. **[IMPORTANT]** Fix `createMany()` to validate all KB IDs, not just first (Issue 6).
5. **[IMPORTANT]** Wrap `setDefault()` / `create()` / `update()` in `$transaction()` for SLA atomicity (Issue 8).
6. **[IMPORTANT]** Use `ConfigService` for dimension in `VectorSearchService` instead of hardcoded 768 (Issue 5).
7. **[IMPORTANT]** Fix `DepartmentsService.update()` to not pass raw DTO to Prisma (Issue 7).
8. **[MEDIUM]** Replace in-memory rate limit counter with Redis or DB-backed counter (Issue 3).
9. **[MEDIUM]** Add `@IsInt()` to `ListDepartmentsQueryDto.page/pageSize` (Issue 13).
10. **[MEDIUM]** Add `@IsNumber({ each: true })` to embedding field in `CreateKnowledgeChunkDto` (Issue 14).
11. **[MEDIUM]** Validate `content` max length in `CreateKnowledgeBaseDto` (Issue 18).
12. **[MEDIUM]** Remove duplicate `VisibilityContext` interface (Issue 11).
13. **[LOW]** Add SQL injection guard for `TEXT_CONFIG` interpolation (Issue 2) — low risk now but dangerous pattern.
14. **[LOW]** Add Swagger decorators to `DepartmentsController` (Issue 19).
15. **[LOW]** Verify and fix `SlaPoliciesController` prefix duplication (Issue 20).
16. **[LOW]** Split `knowledge-base.service.ts` (485 lines) to comply with 200-line limit.

---

## Metrics

- **TypeScript Errors:** 0
- **Test Suites:** 4 passed, 4 total (RAG module)
- **Tests:** 33 passed, 33 total
- **Linting Issues:** 0 blocking errors
- **File Size Violations:** 3 files over 200 lines (`knowledge-base.service.ts` at 485, `departments.service.ts` at 236, `sla-policies.service.ts` at 220)
- **Known Unresolved Issues from Prior Review:** 2 (findMany visibility filter, E2E test environment)

---

## Plan Status Update

`plans/260513-1815-phase-04-knowledge-base-v2/plan.md` — updated:
- Phase 03 remains `Partial` — E2E test environment issues still block verification
- `findMany()` security issue still unresolved (Next Steps item 2 remains open)
- New critical finding: batchGenerate() index misalignment (Issue 4 above) — must fix before production use

---

## Unresolved Questions

1. Is `findMany()` called by any other module? (Run `grep -r "\.findMany\b" apps/api/src/` to confirm it is dead code and can be removed.)
2. Does `main.ts` apply a global `api/v1` prefix? If yes, `SlaPoliciesController`'s hardcoded prefix will cause double-prefix routes.
3. Are there plans to make `TEXT_CONFIG` (`'vietnamese'`) configurable per-organization (for multi-language KB)? If yes, Issue 2 becomes a critical SQL injection risk.
4. Is `EmbeddingGenerationService` running as a singleton in a single process? If clustered/multi-instance, the in-memory rate limit counter is non-functional.
