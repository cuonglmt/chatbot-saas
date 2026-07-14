-- Vector (HNSW) + Vietnamese full-text (GIN) indexes.
--
-- Previously these lived only in scripts/setup-vector-indexes.sql + setup-vietnamese-fts.sql,
-- applied manually via psql, so freshly-migrated databases (CI/staging/prod via `prisma migrate
-- deploy`) were missing them — making vector/full-text search sequential-scan and breaking the
-- `to_tsvector('vietnamese', ...)` queries at runtime (config did not exist). This migration makes
-- them part of the schema history.
--
-- IDEMPOTENT + NON-DESTRUCTIVE: every index uses CREATE INDEX IF NOT EXISTS (no DROP), and the
-- text-search config is created only if missing. This is deliberate so that re-applying — or
-- applying where the manual scripts already ran — does NOT rebuild an existing populated index
-- (a DROP+CREATE would take a write-blocking lock and rebuild the whole HNSW index).
--
-- OPS NOTE for a LARGE, ALREADY-POPULATED database where these indexes do NOT yet exist:
-- a plain CREATE INDEX still takes a write-blocking ACCESS EXCLUSIVE lock and a slow HNSW build,
-- and Prisma runs each migration in a transaction (so CREATE INDEX CONCURRENTLY cannot be used
-- here). Pre-create the indexes out-of-band during a maintenance window with
-- `CREATE INDEX CONCURRENTLY IF NOT EXISTS ...` (see scripts/setup-vector-indexes.sql) BEFORE
-- running `prisma migrate deploy`; the IF NOT EXISTS statements below then become no-ops.

-- Required extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Vietnamese text-search configuration (diacritic-insensitive: simple + unaccent).
-- Created only if absent — avoids DROP ... CASCADE silently dropping dependent FTS indexes.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'vietnamese') THEN
    CREATE TEXT SEARCH CONFIGURATION vietnamese (COPY = simple);
    ALTER TEXT SEARCH CONFIGURATION vietnamese
      ALTER MAPPING FOR asciiword, word
      WITH unaccent, simple;
  END IF;
END $$;

-- HNSW vector indexes (cosine), m=16 / ef_construction=64
CREATE INDEX IF NOT EXISTS idx_kb_embedding_hnsw
  ON knowledge_base USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_learned_embedding_hnsw
  ON learned_responses USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS problems_embedding_idx
  ON problems USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- GIN full-text indexes (Vietnamese config — matches FullTextSearchService queries).
-- One-off reconciliation: an environment that ran the legacy setup-vector-indexes.sql created
-- idx_kb_content_fts with the 'english' config; drop only that specific stale index so the
-- Vietnamese one below replaces it. knowledge_base is small relative to knowledge_chunks.
DROP INDEX IF EXISTS idx_kb_content_fts;
CREATE INDEX IF NOT EXISTS idx_kb_content_fts
  ON knowledge_base USING gin (to_tsvector('vietnamese', content));

CREATE INDEX IF NOT EXISTS knowledge_chunks_content_fts_idx
  ON knowledge_chunks USING gin (to_tsvector('vietnamese', content));
