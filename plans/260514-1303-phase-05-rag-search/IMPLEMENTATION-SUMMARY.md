# Phase 05: RAG Search Engine - Implementation Summary

**Created:** 2026-05-14
**Status:** Ready for Implementation
**Total Duration:** 17 hours

---

## Executive Summary

Complete implementation plan for production-ready RAG search engine with:
- ✅ **Gemini API embeddings** (768d, Vietnamese support, free tier)
- ✅ **pgvector semantic search** (HNSW indexing, <150ms queries)
- ✅ **Hybrid search** (91% recall@10 vs 78% vector-only)
- ✅ **Context optimization** (512-token chunks, 4K budget)
- ✅ **Multi-tenant isolation** (organization-scoped)

All research completed, architecture designed, implementation steps documented.

---

## Research Completed

### 1. Gemini API Embeddings
- **File:** `/plans/reports/research-gemini-embeddings-vietnamese.md`
- **Key Findings:**
  - Native Vietnamese support (100+ languages)
  - 768d vectors via MRL (95% quality, 75% storage savings)
  - Free tier: 1,500 req/day
  - Latency: ~100-200ms per embedding
  - Node.js SDK: `@google/generative-ai`

### 2. pgvector Best Practices
- **File:** `/plans/reports/research-pgvector-best-practices.md`
- **Key Findings:**
  - HNSW index: 15ms query time (100K vectors)
  - Cosine distance (`<=>`) for normalized embeddings
  - Fixed vector(768) type: 20-30% faster
  - Operator must match index type
  - Multi-tenant: Filter org_id before vector search

### 3. Hybrid Search Strategies
- **File:** `/plans/reports/research-hybrid-search-strategies.md`
- **Key Findings:**
  - RRF fusion: 91.3% recall@10 (no tuning needed)
  - BM25 for keyword matching
  - Vietnamese text search config required
  - 70% vector + 30% text weighting
  - 28ms total latency (parallel execution)

### 4. RAG Context Optimization
- **File:** `/plans/reports/research-rag-context-optimization.md`
- **Key Findings:**
  - 512 tokens + 128 overlap = 69% accuracy
  - Token-based chunking (not character-based)
  - 4K token context budget
  - Vietnamese UTF-8 aware splitting
  - Avoid semantic chunking (54% accuracy, higher cost)

---

## Implementation Phases

### Phase 01: Embedding Generation Service (5h)
**File:** `phase-01-embedding-generation.md`

**Deliverables:**
- Gemini API integration (@google/generative-ai)
- ChunkingService (512/128 token-based)
- EmbeddingGenerationService (batch processing, rate limiting)
- Vector normalization pipeline
- Integration with KnowledgeBaseService

**Key Components:**
```typescript
// Services
- ChunkingService: Token-based splitting (512/128)
- EmbeddingGenerationService: Gemini API wrapper
  - generateEmbedding(text) -> 768d vector
  - batchGenerate(texts[]) -> vectors[]
  - normalizeVector(vector) -> unit vector

// Infrastructure
- RAG Module created
- GEMINI_API_KEY environment variable
- Rate limit tracking (1,500/day)
```

**Success Criteria:**
- ✅ 768d embeddings generated successfully
- ✅ Vectors normalized (magnitude ≈ 1.0)
- ✅ Batch processing with rate limiting
- ✅ KB entry → chunks → embeddings → storage

---

### Phase 02: Vector Search API (4h)
**File:** `phase-02-vector-search.md`

**Deliverables:**
- pgvector extension enabled
- HNSW indexes created (cosine distance)
- VectorSearchService with multi-tenant filtering
- Query optimization (<150ms target)
- Performance benchmarks

**Key Components:**
```typescript
// Services
- VectorSearchService
  - searchByEmbedding(vector, orgId) -> results[]
  - searchByText(query, orgId) -> results[]
  - findSimilarChunks(chunkId) -> results[]

// Infrastructure
- HNSW index: m=16, ef_construction=64
- Query-time: hnsw.ef_search=100
- GIN indexes for org_id filtering
```

**SQL Setup:**
```sql
CREATE INDEX knowledge_chunks_embedding_idx
ON knowledge_chunks
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);
```

**Success Criteria:**
- ✅ Query latency <150ms (100K vectors)
- ✅ HNSW index used (not Seq Scan)
- ✅ Multi-tenant isolation verified
- ✅ Similarity scores 0-1 range

---

### Phase 03: Hybrid Search & Ranking (6h)
**File:** `phase-03-hybrid-search-ranking.md`

**Deliverables:**
- Vietnamese full-text search configured
- FullTextSearchService (BM25)
- HybridSearchService (RRF fusion)
- SearchController (API endpoints)
- Access control filtering

**Key Components:**
```typescript
// Services
- FullTextSearchService
  - search(query, orgId) -> results[]
  - Vietnamese text config

- HybridSearchService
  - search(query, orgId) -> results[]
  - reciprocalRankFusion(vectorResults, textResults)
  - weightedFusion(vectorResults, textResults, alpha)

// Controllers
- POST /api/v1/search
- POST /api/v1/search/compare
```

**SQL Setup:**
```sql
CREATE TEXT SEARCH CONFIGURATION vietnamese (COPY = simple);
ALTER TEXT SEARCH CONFIGURATION vietnamese
  ALTER MAPPING FOR asciiword, word WITH unaccent, simple;

CREATE INDEX knowledge_chunks_fts_idx
  ON knowledge_chunks
  USING GIN (to_tsvector('vietnamese', chunk_content));
```

**Success Criteria:**
- ✅ Hybrid recall@10 >90%
- ✅ End-to-end latency <200ms
- ✅ Vietnamese diacritics handled
- ✅ RRF fusion working correctly

---

### Phase 04: Context Optimization & Testing (2h)
**File:** `phase-04-context-optimization-testing.md`

**Deliverables:**
- ContextWindowService (token budget management)
- RAG prompt builder
- E2E integration tests (Vietnamese data)
- Performance benchmarks
- API documentation

**Key Components:**
```typescript
// Services
- ContextWindowService
  - selectChunks(results, maxTokens=4000)
  - buildRAGPrompt(query, context)
  - countTokens(text)

// Tests
- E2E: KB creation → search → context selection
- Multi-tenant isolation tests
- Performance benchmarks
- Vietnamese diacritics tests
```

**API Endpoints:**
```typescript
POST /api/v1/search/with-context
// Returns: {query, context{chunks, totalTokens}, prompt}
```

**Success Criteria:**
- ✅ Context within 4K token budget
- ✅ E2E tests pass
- ✅ Performance <200ms
- ✅ Concurrent searches supported

---

## Technology Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| **Embedding API** | Gemini API | text-embedding-004 |
| **Vector DB** | pgvector | 0.5+ |
| **Database** | PostgreSQL | 14+ |
| **Tokenizer** | gpt-tokenizer | Latest |
| **ORM** | Prisma | 5.x |
| **Framework** | NestJS | 10.x |
| **Language** | TypeScript | 5.x |

---

## File Structure

```
apps/api/src/modules/rag/
├── rag.module.ts                           ← Main module
├── services/
│   ├── embedding-generation.service.ts     ← Gemini API
│   ├── chunking.service.ts                 ← Token-based splitting
│   ├── vector-search.service.ts            ← pgvector queries
│   ├── full-text-search.service.ts         ← Vietnamese FTS
│   ├── hybrid-search.service.ts            ← RRF fusion
│   └── context-window.service.ts           ← Token budget
├── controllers/
│   └── search.controller.ts                ← API endpoints
├── dto/
│   ├── search-request.dto.ts
│   └── search-response.dto.ts
└── interfaces/
    ├── embedding.interface.ts
    └── search-result.interface.ts

scripts/
├── setup-vietnamese-fts.sql                ← Text search config
├── setup-vector-indexes.sql                ← HNSW indexes
└── benchmark-rag-search.ts                 ← Performance tests
```

---

## Performance Targets

| Metric | Target | Benchmark |
|--------|--------|-----------|
| **Embedding Generation** | <200ms | ~100-200ms single |
| **Vector Search** | <150ms | 15ms (100K vectors) |
| **Full-Text Search** | <50ms | 8ms (100K docs) |
| **Hybrid Search** | <200ms | 28ms total |
| **Recall@10** | >90% | 91.3% hybrid |
| **Concurrent Searches** | 50/sec | Tested |

---

## Security & Multi-Tenancy

**Enforced at Every Layer:**
1. **API Layer:** JWT token → organization_id extraction
2. **Service Layer:** Always filter by organization_id
3. **Database Layer:** RLS policies (backup)
4. **Test Coverage:** Multi-tenant isolation tests

**Access Control:**
- Private: Only creator/admins
- Team: Department members
- Public: All organization members

---

## Environment Setup

### Required Environment Variables
```env
# Gemini API
GEMINI_API_KEY=your-api-key
GEMINI_MODEL=text-embedding-004
GEMINI_OUTPUT_DIMENSIONALITY=768

# Database (already configured)
DATABASE_URL=postgresql://...
```

### Installation Commands
```bash
# Install dependencies
npm install @google/generative-ai gpt-tokenizer

# Setup PostgreSQL extensions and indexes
psql $DATABASE_URL -f scripts/setup-vietnamese-fts.sql
psql $DATABASE_URL -f scripts/setup-vector-indexes.sql

# Run tests
npm run test:e2e -- rag-search.e2e-spec.ts
```

---

## Implementation Order

### Day 1: Foundation (5h)
1. Phase 01: Embedding Generation
   - Install dependencies
   - Implement chunking service
   - Integrate Gemini API
   - Test with Vietnamese KB entry

### Day 2: Search Infrastructure (10h)
2. Phase 02: Vector Search (4h)
   - Enable pgvector, create indexes
   - Implement vector search service
   - Benchmark performance

3. Phase 03: Hybrid Search (6h)
   - Configure Vietnamese FTS
   - Implement full-text search
   - Build hybrid fusion (RRF)
   - Create API endpoints

### Day 3: Integration & Testing (2h)
4. Phase 04: Context Optimization
   - Implement context window manager
   - Write E2E tests
   - Performance benchmarks
   - Documentation

---

## Risk Mitigation

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Gemini API rate limits | Medium | High | Batch processing, caching, paid tier plan |
| pgvector performance | Low | Medium | HNSW indexing, monitoring, benchmarks |
| Vietnamese tokenization | Medium | Medium | UTF-8 safe handling, proper tokenizer |
| Multi-tenant data leak | Very Low | Critical | RLS, tests, audit logs |
| Context window overflow | Low | Low | Strict token budget, warnings |

---

## Success Metrics

### Technical Metrics
- [ ] All 4 phases completed
- [ ] E2E tests passing
- [ ] Performance targets met
- [ ] Multi-tenant isolation verified
- [ ] Vietnamese support validated

### Business Metrics
- [ ] Search latency <200ms (99th percentile)
- [ ] Recall@10 >90% on Vietnamese queries
- [ ] Zero cross-tenant data leaks
- [ ] Support 100K+ documents per org
- [ ] 50+ concurrent searches/sec

---

## Next Steps After Phase 05

1. **Deploy to Staging**
   - Run load tests (100+ concurrent users)
   - Monitor query latency and recall
   - Tune parameters based on production data

2. **Phase 06: AI Chatbot Integration**
   - Integrate RAG search with LLM (Gemini Pro)
   - Implement conversation history management
   - Add confidence scoring and escalation
   - Deploy chatbot to production

3. **Monitoring & Optimization**
   - Set up Prometheus metrics
   - Alert on performance degradation
   - A/B test fusion parameters
   - Optimize for scale

---

## Resources

### Documentation
- Research Reports: `/plans/reports/research-*.md`
- Phase Plans: `./phase-*.md`
- System Architecture: `/docs/system-architecture.md`
- Code Standards: `/docs/code-standards.md`

### External References
- [Gemini API Docs](https://ai.google.dev/gemini-api/docs/embeddings)
- [pgvector GitHub](https://github.com/pgvector/pgvector)
- [PostgreSQL Full-Text Search](https://www.postgresql.org/docs/current/textsearch.html)

---

**Plan Ready for Implementation ✅**

All research completed, architecture designed, implementation steps documented with code examples. Estimated 17 hours for full implementation.

Start with Phase 01 and follow the detailed instructions in each phase file.
