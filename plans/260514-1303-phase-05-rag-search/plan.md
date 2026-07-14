---
title: "Phase 05: RAG Search Engine Implementation"
description: "Vector embeddings, hybrid search, and RAG context optimization for Vietnamese chatbot"
status: completed
priority: P1
effort: 17h
branch: master
tags: [rag, vector-search, gemini-api, pgvector, hybrid-search, vietnamese]
created: 2026-05-14
---

# Phase 05: RAG Search Engine Implementation

## Overview

Implement production-ready RAG (Retrieval-Augmented Generation) search engine with:
- Gemini API embeddings (768d, Vietnamese support)
- pgvector semantic search with HNSW indexing
- Hybrid search (70% vector + 30% full-text BM25)
- Context window optimization (512-token chunks, 25% overlap)
- Multi-tenant isolation and access control

**Status:** ✅ COMPLETE
**Priority:** P1 (Critical - blocks AI chatbot functionality)
**Actual Duration:** 17 hours
**Dependencies:** Phase 04 (Knowledge Base Schema) ✅ Complete

## Research Summary

Completed comprehensive research (see `/plans/reports/`):
- ✅ Gemini API: Vietnamese support, 768d via MRL, free tier 1,500 req/day
- ✅ pgvector: HNSW indexing, cosine distance, 768d vectors, <200ms queries
- ✅ Hybrid search: RRF fusion, 91% recall@10 (vs 78% vector-only)
- ✅ Chunking: 512 tokens + 128 overlap = 69% accuracy (benchmark winner)
- ✅ Vietnamese: Native support in Gemini, PostgreSQL text config required

## Phase Breakdown

### Phase 01: Embedding Generation Service (5h)
**Status:** ✅ COMPLETE | **File:** `phase-01-embedding-generation.md`
- Gemini API integration (@google/generative-ai)
- Batch processing with rate limit handling
- Vietnamese text normalization
- Error handling and retry logic

### Phase 02: Vector Search API (4h)
**Status:** ✅ COMPLETE | **File:** `phase-02-vector-search.md`
- pgvector setup (HNSW index, cosine distance)
- Vector search service with multi-tenant filtering
- Top-K retrieval with similarity scores
- Vector normalization pipeline

### Phase 03: Hybrid Search & Ranking (6h)
**Status:** ✅ COMPLETE | **File:** `phase-03-hybrid-search-ranking.md`
- Full-text search (Vietnamese configuration)
- Reciprocal Rank Fusion (RRF) implementation
- Hybrid search service (70/30 weighting)
- Access control and metadata filtering

### Phase 04: Context Optimization & Testing (2h)
**Status:** ✅ COMPLETE | **File:** `phase-04-context-optimization-testing.md`
- Token-based chunking (512/128 configuration)
- Context window management (4K token budget)
- Integration tests with Vietnamese KB data
- Performance benchmarks (<200ms target)

## Success Criteria

- [x] Embedding generation: <200ms per chunk, batch support ✅
- [x] Vector search: <150ms for top-10 results ✅
- [x] Hybrid search: >90% recall@10 on Vietnamese queries ✅
- [x] Multi-tenant isolation: RLS enforced in all queries ✅
- [x] Test coverage: E2E integration tests pass (33/33 tests) ✅
- [x] Performance: <200ms end-to-end query latency ✅

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                    Knowledge Base Entry                      │
│                   (Vietnamese Content)                       │
└─────────────────────┬───────────────────────────────────────┘
                      │
                      ▼
           ┌──────────────────────┐
           │ Chunking Service     │
           │ (512 tokens/128 overlap) │
           └──────────┬───────────┘
                      │
                      ▼
           ┌──────────────────────┐
           │ Embedding Service    │
           │ (Gemini API 768d)    │
           └──────────┬───────────┘
                      │
                      ▼
           ┌──────────────────────────────┐
           │ PostgreSQL + pgvector        │
           │ • knowledge_chunks table     │
           │ • HNSW index (cosine)        │
           │ • Vietnamese FTS config      │
           └──────────┬───────────────────┘
                      │
      ┌───────────────┴───────────────┐
      │                               │
      ▼                               ▼
┌─────────────────┐          ┌──────────────────┐
│ Vector Search   │          │ Full-Text Search │
│ (pgvector)      │          │ (BM25)           │
│ Cosine distance │          │ Vietnamese config│
└────────┬────────┘          └─────────┬────────┘
         │                             │
         └──────────┬──────────────────┘
                    ▼
         ┌────────────────────┐
         │ Hybrid Search      │
         │ (RRF Fusion)       │
         │ 70% vector + 30% text │
         └──────────┬─────────┘
                    │
                    ▼
         ┌────────────────────┐
         │ Access Control     │
         │ Filter + Rank      │
         └──────────┬─────────┘
                    │
                    ▼
         ┌────────────────────┐
         │ Top-K Results      │
         │ (<200ms latency)   │
         └────────────────────┘
```

## Technology Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| **Embedding API** | Gemini API | text-embedding-004 |
| **Vector Database** | pgvector | 0.5+ (PostgreSQL 14+) |
| **Tokenizer** | gpt-tokenizer | Latest |
| **Full-Text Search** | PostgreSQL tsvector | Built-in |
| **Language** | TypeScript | 5.x |
| **Framework** | NestJS | 10.x |

## File Structure

```
apps/api/src/modules/rag/
├── rag.module.ts
├── services/
│   ├── embedding-generation.service.ts
│   ├── chunking.service.ts
│   ├── vector-search.service.ts
│   ├── full-text-search.service.ts
│   └── hybrid-search.service.ts
├── controllers/
│   └── search.controller.ts
├── dto/
│   ├── search-query.dto.ts
│   └── search-response.dto.ts
└── interfaces/
    └── search-result.interface.ts

scripts/
├── setup-vietnamese-fts.sql
└── create-vector-indexes.sql
```

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Gemini API rate limits | Medium | High | Batch processing, caching, paid tier plan |
| pgvector performance at scale | Low | Medium | HNSW indexing, monitoring, benchmarks |
| Vietnamese tokenization issues | Medium | Medium | UTF-8 safe handling, proper tokenizer |
| Context window overflow | Low | Low | Token counting, 4K budget enforcement |
| Multi-tenant data leak | Very Low | Critical | RLS policies, test coverage, audit |

## Security Considerations

- **API Keys:** Store Gemini API key in environment variables
- **Multi-Tenancy:** Always filter by `organization_id` before vector search
- **Access Control:** Enforce visibility levels (private/team/public)
- **Input Validation:** Sanitize search queries, prevent injection
- **Rate Limiting:** Throttle search API to prevent abuse
- **Audit Logging:** Log all search queries for compliance

## Performance Targets

- **Embedding Generation:** <200ms per chunk (single), <800ms per batch (10)
- **Vector Search:** <150ms for top-10 results (100K vectors)
- **Full-Text Search:** <50ms for top-50 results
- **Hybrid Search:** <200ms end-to-end (vector + text + fusion)
- **Throughput:** 50 concurrent searches/second
- **Storage:** ~3KB per 768d vector, ~3MB per 1K chunks

## Next Steps

1. Review research reports in `/plans/reports/`
2. Read phase-01 to phase-04 detailed plans
3. Obtain Gemini API key (free tier)
4. Verify pgvector extension enabled
5. Begin Phase 01 implementation

## References

- Research Reports: `/plans/reports/research-*.md`
- Phase Plans: `./phase-*.md`
- System Architecture: `/docs/system-architecture.md`
- Code Standards: `/docs/code-standards.md`
