-- AlterTable: Add new columns to knowledge_base for RAG enhancements
ALTER TABLE "knowledge_base" ADD COLUMN IF NOT EXISTS "content_type" TEXT NOT NULL DEFAULT 'text';
ALTER TABLE "knowledge_base" ADD COLUMN IF NOT EXISTS "language" TEXT NOT NULL DEFAULT 'vi';
ALTER TABLE "knowledge_base" ADD COLUMN IF NOT EXISTS "source_url" TEXT;
ALTER TABLE "knowledge_base" ADD COLUMN IF NOT EXISTS "source_file_path" TEXT;
ALTER TABLE "knowledge_base" ADD COLUMN IF NOT EXISTS "processing_status" TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE "knowledge_base" ADD COLUMN IF NOT EXISTS "error_message" TEXT;

-- AlterTable: Update content column to TEXT type for large documents
ALTER TABLE "knowledge_base" ALTER COLUMN "content" TYPE TEXT;

-- AlterTable: Update allowedRoles default to empty array
ALTER TABLE "knowledge_base" ALTER COLUMN "allowed_roles" SET DEFAULT '{}';

-- CreateTable: knowledge_chunks for RAG vector search
CREATE TABLE "knowledge_chunks" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "knowledge_base_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "start_offset" INTEGER NOT NULL,
    "end_offset" INTEGER NOT NULL,
    "token_count" INTEGER,
    "embedding" vector(768),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "knowledge_chunks_knowledge_base_id_idx" ON "knowledge_chunks"("knowledge_base_id");
CREATE INDEX "knowledge_chunks_organization_id_idx" ON "knowledge_chunks"("organization_id");
CREATE INDEX "knowledge_chunks_chunk_index_idx" ON "knowledge_chunks"("chunk_index");
CREATE INDEX "knowledge_base_processing_status_idx" ON "knowledge_base"("processing_status");
CREATE INDEX "knowledge_base_content_type_idx" ON "knowledge_base"("content_type");

-- AddForeignKey
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_knowledge_base_id_fkey" FOREIGN KEY ("knowledge_base_id") REFERENCES "knowledge_base"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enable RLS for knowledge_chunks
ALTER TABLE "knowledge_chunks" ENABLE ROW LEVEL SECURITY;

-- RLS Policies for knowledge_chunks (tenant isolation)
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

-- Add table comments for documentation
COMMENT ON TABLE "knowledge_chunks" IS 'Text chunks for RAG vector search. Each chunk represents a portion of a KnowledgeBase document with its own embedding.';
COMMENT ON COLUMN "knowledge_base"."processing_status" IS 'Status: draft, processing, indexed, failed';
COMMENT ON COLUMN "knowledge_base"."content_type" IS 'Document type: text, file, url';
