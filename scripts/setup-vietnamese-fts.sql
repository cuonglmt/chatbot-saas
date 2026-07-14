-- Phase 03: Vietnamese Full-Text Search Configuration
-- Setup text search for Vietnamese language support

-- 1. Enable unaccent extension for diacritic removal
CREATE EXTENSION IF NOT EXISTS unaccent;

-- 2. Create Vietnamese text search configuration
DROP TEXT SEARCH CONFIGURATION IF EXISTS vietnamese CASCADE;
CREATE TEXT SEARCH CONFIGURATION vietnamese (COPY = simple);

-- 3. Configure mappings to handle Vietnamese diacritics
ALTER TEXT SEARCH CONFIGURATION vietnamese
  ALTER MAPPING FOR asciiword, word
  WITH unaccent, simple;

-- 4. Verify configuration
SELECT cfgname, array_agg(dictname)
FROM pg_ts_config_map m
JOIN pg_ts_config c ON m.mapcfg = c.oid
JOIN pg_ts_dict d ON m.mapdict = d.oid
WHERE cfgname = 'vietnamese'
GROUP BY cfgname;

-- 5. Test Vietnamese tokenization
SELECT to_tsvector('vietnamese', 'Đây là văn bản tiếng Việt có dấu');

-- 6. Drop existing FTS index if any
DROP INDEX IF EXISTS knowledge_chunks_fts_idx;
DROP INDEX IF EXISTS knowledge_chunks_content_fts_idx;

-- 7. Create GIN index for full-text search on knowledge_chunks
CREATE INDEX knowledge_chunks_content_fts_idx
  ON knowledge_chunks
  USING GIN (to_tsvector('vietnamese', content));

-- 8. Test full-text search performance
EXPLAIN ANALYZE
SELECT
  id,
  content,
  ts_rank_cd(
    to_tsvector('vietnamese', content),
    plainto_tsquery('vietnamese', 'chính sách')
  ) AS rank
FROM knowledge_chunks
WHERE to_tsvector('vietnamese', content) @@
      plainto_tsquery('vietnamese', 'chính sách')
ORDER BY rank DESC
LIMIT 10;

-- 9. Analyze table
ANALYZE knowledge_chunks;

-- 10. Success message
DO $$
BEGIN
  RAISE NOTICE '✓ Vietnamese full-text search configured successfully';
  RAISE NOTICE '  - unaccent extension enabled';
  RAISE NOTICE '  - vietnamese text search config created';
  RAISE NOTICE '  - GIN index on knowledge_chunks.content created';
  RAISE NOTICE '';
  RAISE NOTICE 'Usage Example:';
  RAISE NOTICE '  SELECT * FROM knowledge_chunks';
  RAISE NOTICE '  WHERE to_tsvector(''vietnamese'', content) @@';
  RAISE NOTICE '        plainto_tsquery(''vietnamese'', ''your query'');';
END $$;
