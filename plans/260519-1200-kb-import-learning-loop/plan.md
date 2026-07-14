---
title: "Knowledge Base Import & Agent Learning Loop"
description: "Bulk import 107 Notion KB docs, Notion sync, agent feedback capture, and RAG search enhancement"
status: pending
priority: P1
effort: 15h
branch: master
tags: [knowledge-base, rag, notion, learning-loop, bulk-import]
created: 2026-05-19
---

# Knowledge Base Import & Agent Learning Loop

## Overview

Four-phase plan to populate the KB with 107 Notion markdown docs, keep them in sync, capture agent-corrected answers as pending knowledge for review, and enhance RAG search with system-aware routing.

## Research

- [Existing Infrastructure](research/researcher-01-existing-infra.md)
- [Data Analysis](research/researcher-02-data-analysis.md)

## Phases

| # | Phase | Priority | Effort | Status |
|---|-------|----------|--------|--------|
| 1 | [Bulk Import Script](phase-01-bulk-import.md) | HIGH | 4h | pending |
| 2 | [Notion Sync Service](phase-02-notion-sync.md) | MEDIUM | 3h | pending |
| 3 | [Agent Learning Loop](phase-03-agent-learning-loop.md) | MEDIUM | 5h | pending |
| 4 | [RAG Search Enhancement](phase-04-rag-search-enhancement.md) | HIGH | 3h | pending |

## Key Dependencies

- Phases 1 & 4 are independent and can run in parallel
- Phase 2 depends on Phase 1 (same KB model + chunking logic)
- Phase 3 depends on Phase 4 (uses VectorSearchService for duplicate detection)
- Gemini embedding 1500/day limit: Phase 1 must batch across multiple days (~950-1200 chunks = 1-2 days)

## Critical Constraints

- `EmbeddingGenerationService`: 1500 req/day ceiling — import script must check quota before each batch
- `KnowledgeBase.tags[]` used for system tag (COS/STM/SWM); `category` field for FAQ/Standard/Custom/Training
- `sourceFilePath` uniqueness used for resume/dedup in import script
- No `system` column in schema — use `tags` array (`["STM"]`) and `metadata.system` for filtering
