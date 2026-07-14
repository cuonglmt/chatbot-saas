# Phase 01: Schema Design & Migration

**Duration:** 45 minutes
**Priority:** P0 (Critical Path)
**Status:** Pending

## Context

Current KnowledgeBase model stores content chunks as String[] which is inefficient for RAG operations. Need separate chunk management with overlap support, proper metadata, and vector embeddings per chunk.

## Key Insights

1. **Chunking Strategy:** Separate table allows chunk-level metadata, embeddings, and search
2. **Document Types:** Support file, url, text for different content sources
3. **Status Tracking:** Enable async processing pipeline (upload → process → chunk → embed → index)
4. **Versioning:** Simple approach with created/updated timestamps, expandable later

## Requirements

### Functional Requirements
- Store documents with metadata (title, content, type)
- Support multiple document types (file, url, text)
- Track processing status for async pipelines
- Chunk documents with configurable overlap
- Store chunk-level embeddings for vector search
- Multi-tenant isolation

### Non-Functional Requirements
- Schema backward compatible with existing data
- Migration idempotent and reversible
- Index optimization for query performance
- RLS policies for tenant isolation

## Architecture

### Enhanced Schema Design

```prisma
// ============================================
// KNOWLEDGE BASE (Enhanced for RAG)
// ============================================

model KnowledgeBase {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  departmentId   String?  @map("department_id") @db.Uuid

  // Content
  title       String
  content     String   @db.Text  // Full document content
  contentType String   @map("content_type") // 'text', 'file', 'url'
  language    String   @default("vi") // 'vi', 'en' for language-specific processing

  // Source tracking
  sourceType       String   @map("source_type") // 'notion', 'learned', 'manual', 'upload'
  sourceUrl        String?  @map("source_url") // Original URL if type='url'
  sourceFilePath   String?  @map("source_file_path") // File path if type='file'
  notionPageId     String?  @map("notion_page_id")
  notionDatabaseId String?  @map("notion_database_id")

  // Processing status
  processingStatus String @default("draft") @map("processing_status")
  // Values: 'draft', 'processing', 'indexed', 'failed'

  errorMessage String? @map("error_message") // Error details if status='failed'

  // Categorization
  category String?
  tags     String[]

  // Access control
  visibility   String   @default("organization") // 'organization', 'department', 'private'
  allowedRoles String[] @default([]) @map("allowed_roles")

  // Metadata
  notionUpdatedAt DateTime? @map("notion_updated_at") @db.Timestamptz
  syncedAt        DateTime? @map("synced_at") @db.Timestamptz
  createdBy       String?   @map("created_by") @db.Uuid
  metadata        Json      @default("{}") // Flexible for RAG context

  // Timestamps
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz
  isActive  Boolean  @default(true) @map("is_active")

  // Relations
  organization Organization      @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  department   Department?       @relation(fields: [departmentId], references: [id], onDelete: SetNull)
  chunks       KnowledgeChunk[]

  @@index([organizationId])
  @@index([departmentId])
  @@index([category])
  @@index([tags], type: Gin)
  @@index([sourceType])
  @@index([processingStatus])
  @@index([contentType])
  @@map("knowledge_base")
}

model KnowledgeChunk {
  id               String @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  knowledgeBaseId  String @map("knowledge_base_id") @db.Uuid
  organizationId   String @map("organization_id") @db.Uuid

  // Chunk content
  content     String   @db.Text
  chunkIndex  Int      @map("chunk_index") // Position in document (0, 1, 2, ...)

  // Chunking metadata
  startOffset Int      @map("start_offset") // Character offset in original document
  endOffset   Int      @map("end_offset")
  tokenCount  Int?     @map("token_count") // Approximate token count

  // Vector embedding (768 dimensions for vietnamese-embedding)
  embedding Unsupported("vector(768)")?

  // Metadata
  metadata  Json     @default("{}") // RAG-specific metadata (e.g., section title, page number)

  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz

  // Relations
  knowledgeBase KnowledgeBase @relation(fields: [knowledgeBaseId], references: [id], onDelete: Cascade)

  @@index([knowledgeBaseId])
  @@index([organizationId])
  @@index([chunkIndex])
  @@map("knowledge_chunks")
}
```

### Migration Strategy

**Approach:** Additive migration (no data loss)

1. Add new columns to existing knowledge_base table
2. Create new knowledge_chunks table
3. Keep contentChunks and embedding fields temporarily (deprecated)
4. Future migration will remove deprecated fields after data migration

**Why this approach:**
- Zero downtime
- Existing data preserved
- Gradual migration path
- Rollback safety

## Implementation Steps

### Step 1: Create Migration File

```bash
cd /Users/thuclesy/chatbot-saas/apps/api
npx prisma migrate dev --name enhance_knowledge_base_for_rag --create-only
```

### Step 2: Update schema.prisma

**Location:** `/Users/thuclesy/chatbot-saas/apps/api/prisma/schema.prisma`

**Changes:**
1. Remove/deprecate contentChunks String[]
2. Remove/deprecate embedding at document level
3. Add new fields: contentType, language, sourceUrl, sourceFilePath, processingStatus, errorMessage
4. Add KnowledgeChunk model
5. Add relation: chunks KnowledgeChunk[]

### Step 3: Write Migration SQL

**File:** `prisma/migrations/XXXXXX_enhance_knowledge_base_for_rag/migration.sql`

```sql
-- Add new columns to knowledge_base
ALTER TABLE "knowledge_base" ADD COLUMN "content_type" TEXT NOT NULL DEFAULT 'text';
ALTER TABLE "knowledge_base" ADD COLUMN "language" TEXT NOT NULL DEFAULT 'vi';
ALTER TABLE "knowledge_base" ADD COLUMN "source_url" TEXT;
ALTER TABLE "knowledge_base" ADD COLUMN "source_file_path" TEXT;
ALTER TABLE "knowledge_base" ADD COLUMN "processing_status" TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE "knowledge_base" ADD COLUMN "error_message" TEXT;

-- Update content column to TEXT type (if not already)
ALTER TABLE "knowledge_base" ALTER COLUMN "content" TYPE TEXT;

-- Create knowledge_chunks table
CREATE TABLE "knowledge_chunks" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "knowledge_base_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "content" TEXT NOT NULL,
  "chunk_index" INTEGER NOT NULL,
  "start_offset" INTEGER NOT NULL,
  "end_offset" INTEGER NOT NULL,
  "token_count" INTEGER,
  "embedding" vector(768),
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Add foreign key constraint
ALTER TABLE "knowledge_chunks"
  ADD CONSTRAINT "knowledge_chunks_knowledge_base_id_fkey"
  FOREIGN KEY ("knowledge_base_id")
  REFERENCES "knowledge_base"("id")
  ON DELETE CASCADE;

-- Create indexes for performance
CREATE INDEX "knowledge_chunks_knowledge_base_id_idx" ON "knowledge_chunks"("knowledge_base_id");
CREATE INDEX "knowledge_chunks_organization_id_idx" ON "knowledge_chunks"("organization_id");
CREATE INDEX "knowledge_chunks_chunk_index_idx" ON "knowledge_chunks"("chunk_index");
CREATE INDEX "knowledge_base_processing_status_idx" ON "knowledge_base"("processing_status");
CREATE INDEX "knowledge_base_content_type_idx" ON "knowledge_base"("content_type");

-- RLS Policies for knowledge_chunks
ALTER TABLE "knowledge_chunks" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org_isolation_select" ON "knowledge_chunks"
  FOR SELECT
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY "org_isolation_insert" ON "knowledge_chunks"
  FOR INSERT
  WITH CHECK (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY "org_isolation_update" ON "knowledge_chunks"
  FOR UPDATE
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY "org_isolation_delete" ON "knowledge_chunks"
  FOR DELETE
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

-- Add comment for documentation
COMMENT ON TABLE "knowledge_chunks" IS 'Text chunks for RAG vector search. Each chunk represents a portion of a KnowledgeBase document with its own embedding.';
COMMENT ON COLUMN "knowledge_base"."processing_status" IS 'Status: draft, processing, indexed, failed';
```

### Step 4: Apply Migration

```bash
npx prisma migrate deploy
```

### Step 5: Generate Prisma Client

```bash
npx prisma generate
```

### Step 6: Verify Migration

```bash
# Connect to PostgreSQL
psql $DATABASE_URL

# Check tables
\dt knowledge*

# Check columns
\d knowledge_base
\d knowledge_chunks

# Verify RLS policies
\d+ knowledge_chunks
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/prisma/schema.prisma`
- `/Users/thuclesy/chatbot-saas/apps/api/prisma/migrations/`

## Todo List

- [ ] Backup existing schema
- [ ] Create migration with --create-only flag
- [ ] Update schema.prisma with new fields
- [ ] Add KnowledgeChunk model
- [ ] Write migration SQL with RLS policies
- [ ] Review migration SQL for safety
- [ ] Apply migration with prisma migrate deploy
- [ ] Generate Prisma client
- [ ] Verify tables and indexes created
- [ ] Test RLS policies with sample queries
- [ ] Update seed.ts with sample knowledge base data

## Success Criteria

- [ ] Migration applied without errors
- [ ] knowledge_base table has new columns
- [ ] knowledge_chunks table created with proper schema
- [ ] RLS policies active on knowledge_chunks
- [ ] Indexes created for query optimization
- [ ] Prisma client regenerated successfully
- [ ] No breaking changes to existing queries

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Schema change breaks existing code | High | Additive migration, keep deprecated fields |
| RLS policy syntax errors | Medium | Test policies with sample queries before deployment |
| Performance degradation | Low | Proper indexing on frequently queried columns |
| Data loss during migration | High | Backup database before migration |

## Security Considerations

- RLS policies enforce organization_id isolation on knowledge_chunks
- Existing knowledge_base RLS policies remain unchanged
- Foreign key cascade delete ensures orphan cleanup
- JSONB metadata field requires input sanitization

## Next Steps

After completion, proceed to:
- [Phase 02: CRUD Service Layer](./phase-02-crud-service-layer.md)
