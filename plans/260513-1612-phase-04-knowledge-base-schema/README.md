# Phase 04: Knowledge Base Schema Implementation

**Created:** 2026-05-13
**Status:** Ready for Implementation
**Priority:** P1 (High)
**Estimated Effort:** 3 hours

## Quick Start

This plan provides step-by-step implementation guide for Knowledge Base schema and CRUD operations to prepare for Phase 05 RAG Engine integration.

### Overview

Implement database schema enhancements, service layer, and API endpoints for Knowledge Base document management with chunking support.

### Plan Structure

```
260513-1612-phase-04-knowledge-base-schema/
├── README.md                              # This file (quick start)
├── plan.md                                # Overview and objectives
├── phase-01-schema-design-migration.md    # Schema design (45 min)
├── phase-02-crud-service-layer.md         # Service layer (1h)
├── phase-03-api-endpoints.md              # API endpoints (45 min)
├── phase-04-testing-integration.md        # Testing (30 min)
└── reports/                               # Implementation reports
```

## Implementation Sequence

Follow these phases in order:

### Phase 1: Schema Design & Migration (45 min)
**File:** [phase-01-schema-design-migration.md](./phase-01-schema-design-migration.md)

- Enhance KnowledgeBase model with new fields
- Create KnowledgeChunk model for text chunking
- Write migration SQL with RLS policies
- Apply migration and verify

**Key Deliverables:**
- Migration file applied
- knowledge_chunks table created
- RLS policies active

### Phase 2: CRUD Service Layer (1 hour)
**File:** [phase-02-crud-service-layer.md](./phase-02-crud-service-layer.md)

- Implement DTOs with validation
- Create KnowledgeBaseService
- Create KnowledgeChunkService
- Register module in AppModule

**Key Deliverables:**
- Complete service layer
- Input validation
- Error handling

### Phase 3: API Endpoints (45 min)
**File:** [phase-03-api-endpoints.md](./phase-03-api-endpoints.md)

- Implement KnowledgeBaseController
- Add authentication guards
- Create test scripts
- Manual endpoint testing

**Key Deliverables:**
- 7 REST endpoints
- JWT authentication
- API documentation

### Phase 4: Testing & Integration (30 min)
**File:** [phase-04-testing-integration.md](./phase-04-testing-integration.md)

- Write integration tests
- Verify RLS isolation
- Update documentation
- Create completion report

**Key Deliverables:**
- Integration tests passing
- >80% code coverage
- Documentation updated

## Key Features

### Schema Enhancements
- Document types: text, file, url
- Processing status tracking
- Language support (vi, en)
- Source tracking (notion, manual, learned, upload)

### Chunking Infrastructure
- Separate KnowledgeChunk table
- Chunk-level embeddings (vector 768-dim)
- Offset tracking for context
- Token count for optimization

### Multi-Tenant Support
- RLS policies on all tables
- Organization-level isolation
- Department visibility control
- Role-based access

### API Endpoints
```
POST   /api/v1/knowledge-base              Create document
GET    /api/v1/knowledge-base              List documents
GET    /api/v1/knowledge-base/:id          Get by ID
PATCH  /api/v1/knowledge-base/:id          Update document
DELETE /api/v1/knowledge-base/:id          Delete (soft)
POST   /api/v1/knowledge-base/:id/chunks   Create chunks
GET    /api/v1/knowledge-base/:id/chunks   List chunks
```

## Design Principles

### YAGNI (You Aren't Gonna Need It)
- NO advanced features: collaborative editing, rich media, file upload UI
- NO complex versioning: simple timestamps only
- NO full-text search yet: prepare schema, implement in Phase 05
- NO embedding generation: placeholder only

### KISS (Keep It Simple)
- Simple CRUD operations
- Basic document types
- Minimal status tracking
- Standard NestJS patterns

### DRY (Don't Repeat Yourself)
- Reuse PrismaService with RLS
- Follow established controller/service patterns
- Use existing DTO validation patterns

## Prerequisites

Before starting implementation:

- [ ] Phase 03 (Multi-tenant Core) COMPLETE
- [ ] PostgreSQL with pgvector extension
- [ ] Prisma CLI installed
- [ ] Development environment running
- [ ] JWT authentication working

## Success Criteria

- [ ] Schema migration applied successfully
- [ ] KnowledgeChunk table created with relations
- [ ] CRUD service implements all operations
- [ ] API endpoints functional
- [ ] Multi-tenant isolation enforced
- [ ] Unit tests pass with >80% coverage
- [ ] Integration ready for Phase 05 RAG
- [ ] Documentation updated

## Phase 05 Integration Points

This implementation prepares for RAG Engine integration:

1. **Vector Search:** embedding field ready for pgvector
2. **Chunking Strategy:** KnowledgeChunk table with overlap support
3. **Status Tracking:** processing_status for async jobs
4. **Metadata Storage:** JSON field for RAG context

## Quick Commands

```bash
# Navigate to API directory
cd /Users/thuclesy/chatbot-saas/apps/api

# Create migration
npx prisma migrate dev --name enhance_knowledge_base_for_rag --create-only

# Apply migration
npx prisma migrate deploy

# Generate Prisma client
npx prisma generate

# Run tests
npm run test:e2e

# Check coverage
npm run test:cov
```

## Troubleshooting

### Migration Fails
- Check PostgreSQL connection
- Verify pgvector extension installed
- Review migration SQL syntax

### RLS Not Working
- Check PrismaService middleware
- Verify organization_id in context
- Test with raw SQL queries

### Tests Failing
- Check authentication setup
- Verify test database clean
- Review RLS policies

## Next Steps After Completion

1. Mark Phase 04 as COMPLETE in roadmap
2. Update project changelog
3. Create completion report
4. Begin Phase 05: RAG Engine Integration

## Support

For questions or issues:
- Review detailed phase documentation
- Check existing Chatwoot integration patterns
- Reference system architecture docs
- Consult code standards guide

## Related Documentation

- [System Architecture](/Users/thuclesy/chatbot-saas/apps/api/docs/system-architecture.md)
- [Code Standards](/Users/thuclesy/chatbot-saas/apps/api/docs/code-standards.md)
- [Development Roadmap](/Users/thuclesy/chatbot-saas/apps/api/docs/development-roadmap.md)
- [Prisma Schema](/Users/thuclesy/chatbot-saas/apps/api/prisma/schema.prisma)
