# Phase 1: Backend — New DB Tables & Prisma Schema

## Context Links
- Research: [Backend Gap Analysis](./research/researcher-01-backend-gaps.md)
- Schema: `apps/api/prisma/schema.prisma`
- Next phase: [Phase 2 — Analytics Endpoints](./phase-02-backend-analytics-endpoints.md)

## Overview

**Priority:** P1 — blocks Phase 2
**Effort:** 30min
**Status:** completed

Add two append-only event log tables required for AI monitoring and KB usage analytics:
- `AiRequestLog` — tracks per-LLM-call provider, latency, success
- `KbQueryLog` — tracks RAG search queries, hit rate, top score

## Key Insights

- `ChatwootConversation` already has `aiHandledCount`, `aiConfidenceAvg`, `humanTakeoverCount` — sufficient for high-level AI KPIs without `AiRequestLog`. Provider-level latency stats require the new table.
- `GET /rag/stats` exists but returns static counts (no per-query logging). `KbQueryLog` is needed for hit-rate and per-article usage.
- Both tables are multi-tenant via `organizationId` — follow existing pattern.
- No relations to other models needed (append-only log, no cascades required for core feature).

## Requirements

- `AiRequestLog`: provider (string), model (string), latencyMs (int), success (bool), errorCode (string?), conversationId (uuid?), organizationId (uuid), createdAt
- `KbQueryLog`: kbId (uuid?), query (string), resultsCount (int), topScore (float?), userId (uuid?), organizationId (uuid), createdAt
- Both tables: no `updatedAt` (append-only)
- Prisma model names: `AiRequestLog`, `KbQueryLog`

## Implementation Steps

1. Add `AiRequestLog` model to Prisma schema with required fields
2. Add `KbQueryLog` model to Prisma schema with required fields
3. Create migration: `npx prisma migrate dev --name add_analytics_logs`
4. Verify schema compiles: `npx tsc --noEmit`

## Todo List

- [x] Add `AiRequestLog` model
- [x] Add `KbQueryLog` model
- [x] Create and apply migration
- [x] Verify schema compiles

## Success Criteria

- Both models added to schema.prisma
- Migration applies without errors
- Schema validation passes
- Phase 2 can start using new models

## Next Steps

- Phase 2: Create analytics services using these tables
