-- Switch embedding dimension 768 -> 1024 for bge-m3 (Vietnamese RAG).
-- pgvector cannot cast an existing vector(768) to vector(1024), so we NULL the old
-- vectors (they are re-embedded afterwards by apps/api/src/scripts/reembed-all.ts) and
-- rebuild the HNSW indexes. Data columns re-populated: knowledge_chunks, problems.
-- knowledge_base.embedding is deprecated and learned_responses is empty.
--
-- IMPORTANT: back up the DB before applying — this discards all existing embeddings.

-- 1) Drop the 4 embedding HNSW indexes (NOT the Vietnamese FTS GIN indexes).
DROP INDEX IF EXISTS idx_kb_embedding_hnsw;
DROP INDEX IF EXISTS knowledge_chunks_embedding_idx;
DROP INDEX IF EXISTS idx_learned_embedding_hnsw;
DROP INDEX IF EXISTS problems_embedding_idx;

-- 2) Widen the columns to 1024 dims, discarding the old 768-dim data.
ALTER TABLE "knowledge_base"    ALTER COLUMN "embedding" TYPE vector(1024) USING NULL;
ALTER TABLE "knowledge_chunks"  ALTER COLUMN "embedding" TYPE vector(1024) USING NULL;
ALTER TABLE "learned_responses" ALTER COLUMN "embedding" TYPE vector(1024) USING NULL;
ALTER TABLE "problems"          ALTER COLUMN "embedding" TYPE vector(1024) USING NULL;

-- 3) Rebuild the HNSW indexes (cosine, m=16, ef_construction=64) — matches
--    scripts/setup-vector-indexes.sql. They build empty and populate on re-embed.
CREATE INDEX idx_kb_embedding_hnsw
  ON "knowledge_base"    USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX knowledge_chunks_embedding_idx
  ON "knowledge_chunks"  USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX idx_learned_embedding_hnsw
  ON "learned_responses" USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX problems_embedding_idx
  ON "problems"          USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);
