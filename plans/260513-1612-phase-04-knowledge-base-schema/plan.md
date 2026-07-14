---
title: "Phase 04: Knowledge Base Schema Implementation"
description: "Prepare database schema and basic CRUD operations for Knowledge Base with RAG integration support"
status: pending
priority: P1
effort: 3h
branch: master
tags: [database, schema, knowledge-base, rag, phase-04]
created: 2026-05-13
---

# Phase 04: Knowledge Base Schema Implementation

## Overview

Implement database schema and basic CRUD operations for Knowledge Base system to prepare for Phase 05 RAG Engine integration. Focus on text content storage, chunking infrastructure, and vector embedding placeholders.

**Priority:** P1 (High)
**Status:** Pending
**Estimated Effort:** 3 hours
**Dependencies:** Phase 03 (Multi-tenant Core) COMPLETE

## Objectives

1. Refine existing KnowledgeBase schema for RAG requirements
2. Implement chunking strategy with separate KnowledgeChunk table
3. Prepare vector embedding infrastructure (placeholder)
4. Build basic CRUD module with NestJS service layer
5. Create minimal API endpoints for document management
6. Ensure multi-tenant isolation with RLS policies

## Phases Summary

| Phase | Description | Status | Duration |
|-------|-------------|--------|----------|
| Phase 1 | Schema Design & Migration | Pending | 45 min |
| Phase 2 | CRUD Service Layer | Pending | 1h |
| Phase 3 | API Endpoints | Pending | 45 min |
| Phase 4 | Testing & Integration | Pending | 30 min |

**Total:** 3 hours

## Related Files

### Existing Schema
- `/Users/thuclesy/chatbot-saas/apps/api/prisma/schema.prisma` (KnowledgeBase model exists)

### To Create
- `prisma/migrations/XXXXXX_enhance_knowledge_base_schema/migration.sql`
- `src/modules/knowledge-base/knowledge-base.module.ts`
- `src/modules/knowledge-base/knowledge-base.service.ts`
- `src/modules/knowledge-base/knowledge-base.controller.ts`
- `src/modules/knowledge-base/dto/create-knowledge-base.dto.ts`
- `src/modules/knowledge-base/dto/update-knowledge-base.dto.ts`
- `src/modules/knowledge-base/dto/query-knowledge-base.dto.ts`

## Current Schema Analysis

Existing KnowledgeBase model (line 135-180):
```prisma
model KnowledgeBase {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  departmentId   String?  @map("department_id") @db.Uuid

  // Content
  title         String
  content       String
  contentChunks String[] @map("content_chunks")

  // Vector embedding (768 dimensions for vietnamese-embedding)
  embedding     Unsupported("vector(768)")?

  // Categorization
  category String?
  tags     String[]

  // Source tracking
  sourceType       String   @map("source_type") // 'notion', 'learned', 'manual'
  notionPageId     String?  @map("notion_page_id")
  notionDatabaseId String?  @map("notion_database_id")

  // Access control
  visibility   String   @default("organization") // 'organization', 'department', 'private'
  allowedRoles String[] @map("allowed_roles")

  // Metadata
  notionUpdatedAt DateTime? @map("notion_updated_at") @db.Timestamptz
  syncedAt        DateTime? @map("synced_at") @db.Timestamptz
  createdBy       String?   @map("created_by") @db.Uuid
  metadata        Json      @default("{}")

  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz
  isActive  Boolean  @default(true) @map("is_active")

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  department   Department?  @relation(fields: [departmentId], references: [id], onDelete: SetNull)

  @@index([organizationId])
  @@index([departmentId])
  @@index([category])
  @@index([tags], type: Gin)
  @@index([sourceType])
  @@map("knowledge_base")
}
```

**Issues with current schema:**
- contentChunks as String[] - inefficient for RAG, lacks chunk metadata
- No document type field (file, url, text)
- No processing status tracking
- No versioning support
- No separate chunk management

## Success Criteria

- [ ] Schema migration applied successfully
- [ ] KnowledgeChunk table created with proper relations
- [ ] CRUD service implements all basic operations
- [ ] API endpoints functional for document management
- [ ] Multi-tenant isolation enforced via RLS
- [ ] Unit tests pass with >80% coverage
- [ ] Integration ready for Phase 05 RAG Engine
- [ ] Documentation updated

## Architecture Decisions

### YAGNI Principles Applied
- **NO** advanced features: collaborative editing, rich media preview, file upload UI
- **NO** complex versioning: simple created/updated timestamps only
- **NO** full-text search yet: prepare schema, implement in Phase 05
- **NO** embedding generation: placeholder only, actual implementation in Phase 05

### KISS Approach
- Simple CRUD operations only
- Basic document types: file, url, text
- Minimal status tracking: draft, processing, indexed, failed
- Standard NestJS module structure

### DRY Implementation
- Reuse existing PrismaService with RLS
- Follow established controller/service patterns
- Use existing DTO validation patterns

## Security Considerations

- RLS policies enforce organization_id isolation
- Visibility field controls department/private access
- allowedRoles array for role-based access
- Input validation on all DTOs
- File path sanitization (future file upload)

## Integration Points for Phase 05

1. **Vector Search:** embedding field ready for pgvector operations
2. **Chunking Strategy:** KnowledgeChunk table with overlap support
3. **Status Tracking:** processing_status field for async embedding jobs
4. **Metadata Storage:** flexible JSON field for RAG context

## Detailed Phase Breakdown

See individual phase files:
- [Phase 1: Schema Design & Migration](./phase-01-schema-design-migration.md)
- [Phase 2: CRUD Service Layer](./phase-02-crud-service-layer.md)
- [Phase 3: API Endpoints](./phase-03-api-endpoints.md)
- [Phase 4: Testing & Integration](./phase-04-testing-integration.md)

## Next Steps After Completion

1. Update development roadmap (mark Phase 4 as complete)
2. Update project changelog with schema changes
3. Notify team of new knowledge-base module availability
4. Begin Phase 05: RAG Engine Integration
