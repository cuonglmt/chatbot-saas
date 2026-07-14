# Phase 04 — RAG Search Enhancement

**Priority:** HIGH
**Effort:** 3h
**Status:** pending
**Depends on:** Phase 01 (KB data must be imported for meaningful tests)

## Context Links

- Research: [Existing Infrastructure](research/researcher-01-existing-infra.md)
- Vector Search: `apps/api/src/modules/rag/services/vector-search.service.ts`
- RAG Module: `apps/api/src/modules/rag/rag.module.ts`
- KB Controller: `apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`
- Chatwoot AI worker: `apps/api/src/integrations/chatwoot/chatwoot-webhook.service.ts` + `ConversationAnalyzerService`

---

## Overview

Extend `VectorSearchService` with system-tag filtering and a new public search endpoint. Integrate KB search into the Chatwoot AI pipeline: high-confidence KB hits answer directly, partial hits augment LLM context, no hits fall through to normal LLM flow. Enhance the frontend KB search page with similarity scores and source metadata.

---

## Key Insights

- `VectorSearchService` already supports `departmentId` and `category` filters — adding `system` (via `tags` array) is straightforward
- Current `searchByText` options interface: `{ topK, minSimilarity, departmentId, category }` — extend with `system?: string`
- SQL filter for system tag: `WHERE 'STM' = ANY(kb.tags)` (PostgreSQL array contains)
- Confidence tiers: `>0.75` = direct answer, `0.5-0.75` = context for LLM, `<0.5` = no match
- `HybridSearchService` already exists — could use for KB search (vector + full-text combined)
- The existing `ConversationAnalyzerService` determines customer system (COS/STM/SWM) from conversation — use to auto-filter KB search
- `minSimilarity` default is 0.7 in current service — lower to 0.5 for the new endpoint (broader recall)

---

## Requirements

### Functional

**VectorSearchService enhancement**
- Add `system?: string` to `VectorSearchOptions` interface
- Add SQL filter: `AND 'COS' = ANY(kb.tags)` when `system` provided
- Return `system` field in search results (from `kb.tags`)

**New search endpoint: `POST /rag/search`**
- Body: `{ query: string, system?: string, topK?: number (default 5), threshold?: number (default 0.5) }`
- Auth: `JwtAuthGuard`, `@Roles('admin', 'agent')`
- Response:
  ```json
  {
    "results": [
      {
        "chunkId": "uuid",
        "content": "...",
        "score": 0.82,
        "sourceTitle": "FAQ ver2 - Lỗi geo",
        "system": "STM",
        "category": "FAQ",
        "kbId": "uuid"
      }
    ],
    "confidence": "high|medium|none",
    "topScore": 0.82
  }
  ```
- `confidence` tier logic:
  - `high`: top score > 0.75
  - `medium`: top score 0.5-0.75
  - `none`: no results or top score < 0.5

**Chatwoot AI pipeline integration**
In `chatwoot-webhook.service.ts` / AI processing flow, before LLM call:
1. Extract system from conversation metadata (already done by `ConversationAnalyzerService`)
2. Call `VectorSearchService.searchByText(orgId, customerMessage, { system, topK:3, minSimilarity:0.5 })`
3. If `confidence='high'`: compose answer from chunk content + return (skip LLM)
4. If `confidence='medium'`: prepend chunks as context in LLM prompt
5. If `confidence='none'`: normal LLM flow

**Frontend KB search enhancement**
- Existing KB search page: add similarity score badge on results
- Add system filter dropdown (All / COS / STM / SWM)
- Show source metadata: category badge, system badge
- Show "Source: [KB title]" below each result snippet

### Non-functional
- Search latency target: < 200ms (embedding gen ~100ms + vector search ~50ms)
- System filter is optional — if not provided, search all systems for org
- New endpoint does not break existing `VectorSearchService.searchByText()` callers

---

## Architecture

```
POST /rag/search
  └── RagController (new or extend existing)
        └── VectorSearchService.searchByText(orgId, query, { system, topK, minSimilarity })
              ├── EmbeddingGenerationService.generateEmbedding(query)
              └── Prisma: SELECT kc.*, kb.title, kb.tags, kb.category
                         FROM knowledge_chunks kc
                         JOIN knowledge_base kb ON kc.knowledge_base_id = kb.id
                         WHERE kb.organization_id = $orgId
                           AND ($system IS NULL OR $system = ANY(kb.tags))
                           AND (kc.embedding <=> $vec) < (1 - $threshold)
                         ORDER BY kc.embedding <=> $vec
                         LIMIT $topK
```

AI pipeline integration:
```
handleMessageCreated
  └── processAiResponse()
        ├── [NEW] kbSearch = VectorSearchService.searchByText(orgId, msg, { system, topK:3 })
        ├── if kbSearch.confidence='high' → answer from KB chunk, store confidence=1.0
        ├── if kbSearch.confidence='medium' → augment LLM context with chunks
        └── else → normal LLM (Groq/Gemini)
```

---

## Related Code Files

### Files to Modify
- `apps/api/src/modules/rag/services/vector-search.service.ts` — add `system` filter to query + return type
- `apps/api/src/modules/rag/interfaces/search-result.interface.ts` — add `system`, `category`, `sourceTitle`, `score` to result type
- `apps/api/src/modules/rag/dto/vector-search-query.dto.ts` — add `system`, `threshold` fields

### Files to Create
- `apps/api/src/modules/rag/rag.controller.ts` — `POST /rag/search` endpoint
- `apps/api/src/modules/rag/dto/rag-search-query.dto.ts` — request DTO
- `apps/api/src/modules/rag/dto/rag-search-result.dto.ts` — response DTO

### Files to Modify (AI pipeline)
- `apps/api/src/integrations/chatwoot/chatwoot-webhook.service.ts` (or AI worker) — KB lookup before LLM
- `apps/api/src/ai-engine/conversation-analyzer.service.ts` — accept `kbContext` param for augmented prompts

### Frontend Files to Modify
- `apps/web/src/app/(dashboard)/knowledge-base/search/page.tsx` (or similar) — add score badges + system filter
- `apps/web/src/lib/api/rag.ts` — add `ragSearch(query, system?)` function

---

## Implementation Steps

1. **Extend `SearchResultInterface` in `search-result.interface.ts`**
   - Add: `system?: string`, `category?: string`, `sourceTitle?: string`, `kbId?: string`, `score: number`

2. **Update `VectorSearchService` raw SQL query**
   - Add `kb.tags`, `kb.category`, `kb.title` to SELECT
   - Add conditional WHERE clause: `AND ($4 IS NULL OR $4 = ANY(kb.tags))`
   - Add `system` to `VectorSearchOptions` interface
   - Map returned rows to extended result type with `score = 1 - distance`

3. **Create `rag-search-query.dto.ts`**
   ```typescript
   export class RagSearchQueryDto {
     @IsString() query: string;
     @IsOptional() @IsString() system?: string;
     @IsOptional() @IsInt() @Min(1) @Max(20) topK?: number = 5;
     @IsOptional() @IsNumber() @Min(0) @Max(1) threshold?: number = 0.5;
   }
   ```

4. **Create `rag.controller.ts`**
   - `POST /rag/search` — call `VectorSearchService.searchByText()`, compute confidence tier, return structured response
   - Guard: `JwtAuthGuard`, `@Roles('admin', 'agent')`
   - Register controller in `rag.module.ts`

5. **Add `confidenceTier()` helper**
   - In `rag.controller.ts` or shared util:
   ```typescript
   function confidenceTier(topScore?: number): 'high' | 'medium' | 'none' {
     if (!topScore || topScore < 0.5) return 'none';
     if (topScore >= 0.75) return 'high';
     return 'medium';
   }
   ```

6. **Integrate KB search into AI pipeline**
   - Locate the AI processing trigger in Chatwoot webhook flow
   - Inject `VectorSearchService` (or use `RagModule` import)
   - Add KB search call before LLM generation
   - For `high` confidence: format answer as "Based on our knowledge base: {chunk content}"
   - For `medium`: inject chunks into LLM system prompt as context
   - Store `metadata.kbAnswered=true` and `metadata.kbScore` on the response message for Phase 03 capture logic

7. **Update frontend KB search page**
   - Add `system` filter: dropdown before search input
   - On search result cards: add similarity % badge (`Math.round(score * 100)%`)
   - Add `category` chip and `system` badge on each result card
   - Show "Source document" link to KB detail page

8. **Update RAG module to export controller**
   ```typescript
   controllers: [RagController]
   ```

---

## Todo List

- [ ] Extend `SearchResultInterface` with `system`, `category`, `sourceTitle`, `score`
- [ ] Update `VectorSearchService` SQL query to include system filter + new return fields
- [ ] Create `rag-search-query.dto.ts` and `rag-search-result.dto.ts`
- [ ] Create `rag.controller.ts` with `POST /rag/search`
- [ ] Register controller in `rag.module.ts`
- [ ] Implement confidence tier logic
- [ ] Integrate KB search into Chatwoot AI pipeline (before LLM call)
- [ ] Test: query with `system='STM'` returns only STM chunks
- [ ] Test: high-confidence query bypasses LLM
- [ ] Test: medium-confidence query augments LLM context
- [ ] Frontend: add system filter + score badges to KB search page
- [ ] Run existing `vector-search.service.spec.ts` tests to confirm no regression

---

## Success Criteria

- `POST /rag/search?system=STM` returns only chunks from STM-tagged KB entries
- Confidence tiers correctly categorized: >0.75=high, 0.5-0.75=medium, <0.5=none
- AI pipeline: high-confidence KB hits return answer without LLM call (faster, measured)
- AI pipeline: medium-confidence hits include KB context in LLM prompt
- All existing `VectorSearchService` tests pass (no regression)
- Frontend search shows similarity score % on each result

---

## Risk Assessment

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| System filter returns 0 results (tags not populated until Phase 1 import) | HIGH | Run Phase 01 first; fall back to no-system-filter if tags empty |
| KB search adds latency to every Chatwoot message | MEDIUM | Cache query embedding for repeated messages; skip if message < 10 chars |
| Direct KB answer lacks conversational tone | LOW | Wrap chunk content: "Theo tài liệu: {content}" (Vietnamese natural language prefix) |
| `VectorSearchService` raw SQL breaks with new column additions | LOW | Test with existing spec file; add integration test for new filter |

---

## Security Considerations

- `POST /rag/search` requires JWT auth — no unauthenticated access
- `orgId` from JWT ensures cross-tenant data isolation
- LLM context injection: chunk content is from org's own KB, no cross-org data leakage

---

## Next Steps

- Phase 03 (Learning Loop) needs `metadata.aiHandled` + confidence score stored on bot messages — verify this is set by this phase's AI pipeline integration
- Future: hybrid search (vector + full-text) for Vietnamese queries with OOV (out-of-vocabulary) terms
