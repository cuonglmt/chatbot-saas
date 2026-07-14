# Research Report: Existing KB & RAG Infrastructure

**Date:** 2026-05-19
**Researcher:** Claude Code
**Status:** Complete

---

## Executive Summary

Knowledge Base and RAG infrastructure is **95% complete** with solid foundations for bulk import. Core services exist but lack batch/bulk import optimizations. Chunking + embedding generation + vector search all functional. Main gaps: no dedicated bulk import controller, no rate limiting for batch operations, no import progress tracking.

---

## 1. KnowledgeBase Service

**File:** `src/modules/knowledge-base/knowledge-base.service.ts`

### Key Methods
- `create(orgId, dto, createdBy)` - Creates KB doc + auto-chunks + generates embeddings
  - Creates DB record (processingStatus: 'draft')
  - Chunks content (512 tokens, 128 overlap)
  - Batch generates embeddings via `EmbeddingGenerationService.batchGenerate()`
  - Stores chunks via `KnowledgeChunkService.createMany()`
  - Updates status to 'indexed' or 'processing'
- `list(orgId, userId, query)` - With visibility filtering + pagination
- `findOne(orgId, userId, id)` - Single KB with all chunks, access control
- `update(orgId, userId, id, dto)` - Updates fields + audit logging
- `remove(orgId, userId, id)` - Soft delete + audit
- `updateStatus(orgId, id, status, errorMessage)` - Internal status updates

### Flow
1. Creates KB record with status='draft'
2. Chunks content using `ChunkingService.chunkContent()` (512 tokens, 128 overlap)
3. Batch generates embeddings (10 items/batch, 100ms delay between batches)
4. Filters failed embeddings, stores successful chunks
5. Updates status to 'indexed'

### Audit Logging
Every CRUD operation logged via `AuditLogService.log()` with before/after snapshots.

---

## 2. Knowledge Chunk Service

**File:** `src/modules/knowledge-base/knowledge-chunk.service.ts`

### Key Methods
- `create(orgId, dto)` - Single chunk (validates KB exists in org)
- `createMany(orgId, chunks[])` - **Bulk create**, transactional
  - Validates all KB IDs belong to org
  - Creates chunks in transaction (all-or-nothing)
  - Supports embedding field (optional)
- `findByKnowledgeBase(orgId, kbId)` - List chunks ordered by index
- `deleteByKnowledgeBase(orgId, kbId)` - Delete all chunks for KB

### Data Structure
```typescript
{
  knowledgeBaseId: UUID
  organizationId: UUID
  content: string
  chunkIndex: int
  startOffset: int
  endOffset: int
  tokenCount: int
  metadata: JSON (optional)
  embedding: vector (optional)  // pgvector type
}
```

### Strength
`createMany()` is transactional and accepts pre-computed embeddings—designed for bulk operations.

---

## 3. Embedding Generation Service

**File:** `src/modules/rag/services/embedding-generation.service.ts`

### Key Methods
- `generateEmbedding(text, options)` - Single embedding
  - API: Gemini text-embedding-004 (or configurable)
  - Validates input (max 8192 tokens)
  - **3-retry exponential backoff** (2^attempt * 1000ms)
  - Returns: `{embedding, tokenCount, taskType}`
  - Normalizes vector to unit length

- `batchGenerate(texts[], options)` - **Batch embeddings**
  - Processes in batches of 10 (BATCH_SIZE)
  - 100ms delay between batches
  - Uses `Promise.allSettled()` (partial success OK)
  - Returns failed indices separately
  - Returns: `{embeddings[], totalTokens, failedIndices[]}`

### Configuration
- Model: `GEMINI_EMBEDDING_MODEL` (default: text-embedding-004)
- Dimensions: `GEMINI_OUTPUT_DIMENSIONALITY` (default: 768)
- Daily limit: 1500 requests (tracked, throws error at limit)
- Rate limit status: `getRateLimitStatus()` method

### Limitations
- **Daily limit of 1500 requests** (not per-batch, hard ceiling)
- Max 8192 tokens per text
- No queue/async processing (blocking waits)

---

## 4. Vector Search Service

**File:** `src/modules/rag/services/vector-search.service.ts`

### Key Methods
- `searchByText(orgId, queryText, options)` - Generate query embedding + search
- `searchByEmbedding(orgId, embedding[], options)` - Raw vector search
- `getSimilarChunks(orgId, chunkId, topK)` - Find similar chunks

### Search Query
Uses **HNSW index** on pgvector:
```sql
SELECT ... FROM knowledge_chunks kc
INNER JOIN knowledge_base kb
WHERE ... AND (kc.embedding <=> queryEmbedding::vector) < distanceThreshold
ORDER BY kc.embedding <=> queryEmbedding::vector
LIMIT topK
```

### Similarity Calculation
- **Cosine distance** (1 - cosine_similarity)
- Converts minSimilarity threshold to distance: `1 - minSimilarity`
- Filters: departmentId, category, isActive=true, processingStatus='indexed'

### Options
- `topK` (default 10)
- `minSimilarity` (default 0.7)
- `departmentId` (optional filter)
- `category` (optional filter)

---

## 5. RAG Module Structure

**File:** `src/modules/rag/rag.module.ts`

### Services Exported
1. `EmbeddingGenerationService` - Embedding generation
2. `ChunkingService` - Text chunking (512 tokens, 128 overlap)
3. `VectorSearchService` - Vector similarity search
4. `FullTextSearchService` - PostgreSQL FTS (separate from vector)
5. `HybridSearchService` - Combines vector + FTS

### Dependencies
- `ConfigModule` - For env vars (GEMINI_API_KEY, etc.)
- `PrismaModule` - Database access

---

## 6. Gaps for Bulk Import

### Missing Components
1. **No dedicated bulk import controller/endpoint**
   - Cannot import multiple KBs or multiple files in one operation
   - Currently only single-document creation supported

2. **No async/queue processing**
   - Embedding generation is blocking
   - Large batch requests will timeout
   - Daily rate limit (1500) can be exceeded without queue management

3. **No import progress tracking**
   - No job status tracking (queued, processing, completed, failed)
   - No webhook/polling for import completion
   - No partial success reporting

4. **No error recovery**
   - Failed embeddings skip silently (failedIndices array not acted on)
   - No retry logic for failed KB documents
   - No rollback mechanism

5. **No batch optimization**
   - EmbeddingGenerationService.batchGenerate processes sequentially (Promise.allSettled)
   - Could parallelize more aggressively
   - No request pooling or connection reuse

6. **No rate limit management**
   - Service tracks daily limit but no queue/throttling
   - No adaptive backoff based on quota remaining
   - No multi-org quota sharing

---

## Key Strengths

✅ Chunking + embedding + vector search fully integrated
✅ Batch embedding generation (10-item batches)
✅ Transactional chunk creation (KnowledgeChunkService.createMany)
✅ HNSW vector index for fast similarity search
✅ Comprehensive audit logging
✅ Visibility/permission filtering on all reads
✅ Configurable embedding model + dimensions

---

## Recommendations for Bulk Import

1. Create `BulkImportService` orchestrating KB + chunk creation
2. Add async job queue (Bull/BullMQ) for embedding generation
3. Implement import job tracking (status, progress %, failed items)
4. Add rate limit aware queuing (respect daily 1500 limit)
5. Create bulk import controller endpoint (multipart file upload)
6. Add import status polling endpoint + webhooks

