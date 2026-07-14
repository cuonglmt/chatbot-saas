-- Vector Indexes for Fast Similarity Search
-- HNSW (Hierarchical Navigable Small World) indexes for pgvector

-- ============================================
-- HNSW Index for Knowledge Base
-- ============================================

-- Drop existing indexes if any
DROP INDEX IF EXISTS idx_kb_embedding_hnsw;
DROP INDEX IF EXISTS idx_kb_content_fts;
DROP INDEX IF EXISTS knowledge_chunks_embedding_idx;

-- Create HNSW index for vector similarity search
-- Parameters:
--   m = 16: Max connections per layer (trade-off: higher = better recall, slower build)
--   ef_construction = 64: Size of dynamic candidate list (higher = better index quality, slower build)
CREATE INDEX idx_kb_embedding_hnsw
ON knowledge_base
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

COMMENT ON INDEX idx_kb_embedding_hnsw IS 'HNSW index for fast vector similarity search on knowledge base (cosine distance)';

-- Create full-text search index
CREATE INDEX idx_kb_content_fts
ON knowledge_base
USING gin(to_tsvector('english', content));

COMMENT ON INDEX idx_kb_content_fts IS 'GIN index for full-text search on knowledge base content';

-- ============================================
-- HNSW Index for Knowledge Chunks (Phase 05: RAG)
-- ============================================

CREATE INDEX knowledge_chunks_embedding_idx
ON knowledge_chunks
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

COMMENT ON INDEX knowledge_chunks_embedding_idx IS 'HNSW index for semantic search on knowledge chunks (768d embeddings)';

-- ============================================
-- HNSW Index for Learned Responses
-- ============================================

DROP INDEX IF EXISTS idx_learned_embedding_hnsw;

CREATE INDEX idx_learned_embedding_hnsw
ON learned_responses
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

COMMENT ON INDEX idx_learned_embedding_hnsw IS 'HNSW index for fast vector similarity search on learned responses';

-- ============================================
-- HNSW Index for Problems (orchestrator Phase 2: dedup/reopen)
-- ============================================

DROP INDEX IF EXISTS problems_embedding_idx;

CREATE INDEX problems_embedding_idx
ON problems
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

COMMENT ON INDEX problems_embedding_idx IS 'HNSW index for similarity-based problem dedup (768d embeddings)';

-- ============================================
-- Additional Performance Indexes
-- ============================================

-- Knowledge base: Organization + active filter (frequent query pattern)
CREATE INDEX IF NOT EXISTS idx_kb_org_active
ON knowledge_base (organization_id, is_active)
WHERE is_active = true;

-- Knowledge base: Department + active filter
CREATE INDEX IF NOT EXISTS idx_kb_dept_active
ON knowledge_base (department_id, is_active)
WHERE is_active = true AND department_id IS NOT NULL;

-- Conversations: Organization + status (for dashboard queries)
CREATE INDEX IF NOT EXISTS idx_conv_org_status
ON conversations (organization_id, status);

-- Messages: Conversation + created_at (for chat history)
CREATE INDEX IF NOT EXISTS idx_msg_conv_time
ON messages (conversation_id, created_at DESC);

-- SLA Tracking: Organization + breach status (for alerts)
CREATE INDEX IF NOT EXISTS idx_sla_org_breach
ON sla_tracking (organization_id, frt_status, rt_status)
WHERE frt_status = 'breached' OR rt_status = 'breached';

-- ============================================
-- Analyze tables for query planner
-- ============================================

ANALYZE knowledge_base;
ANALYZE knowledge_chunks;
ANALYZE learned_responses;
ANALYZE problems;
ANALYZE conversations;
ANALYZE messages;
ANALYZE sla_tracking;

-- ============================================
-- Performance verification
-- ============================================

DO $$
DECLARE
  kb_index_size TEXT;
  learned_index_size TEXT;
BEGIN
  -- Get index sizes
  SELECT pg_size_pretty(pg_relation_size('idx_kb_embedding_hnsw')) INTO kb_index_size;
  SELECT pg_size_pretty(pg_relation_size('idx_learned_embedding_hnsw')) INTO learned_index_size;

  RAISE NOTICE '✓ Vector indexes created successfully';
  RAISE NOTICE '  - Knowledge Base HNSW index: %', kb_index_size;
  RAISE NOTICE '  - Learned Responses HNSW index: %', learned_index_size;
  RAISE NOTICE '  - Full-text search index: created';
  RAISE NOTICE '  - Performance indexes: created';
  RAISE NOTICE '';
  RAISE NOTICE 'Index Parameters:';
  RAISE NOTICE '  - m = 16 (max connections per layer)';
  RAISE NOTICE '  - ef_construction = 64 (build quality)';
  RAISE NOTICE '  - Distance metric: cosine';
  RAISE NOTICE '';
  RAISE NOTICE 'Expected Performance:';
  RAISE NOTICE '  - Vector search: < 100ms (p95)';
  RAISE NOTICE '  - Full-text search: < 50ms';
  RAISE NOTICE '  - Hybrid search: < 150ms';
END $$;
