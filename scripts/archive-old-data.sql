-- Data Archival Strategy for Multi-tenant AI Chatbot
-- Archive conversations older than 6 months to save space (keep under 500 MB)

-- ============================================
-- Create Archive Tables
-- ============================================

-- Archive conversations (same structure as main table)
CREATE TABLE IF NOT EXISTS conversations_archive (
  LIKE conversations INCLUDING ALL
);

-- Archive messages (same structure as main table)
CREATE TABLE IF NOT EXISTS messages_archive (
  LIKE messages INCLUDING ALL
);

-- Archive SLA tracking (same structure as main table)
CREATE TABLE IF NOT EXISTS sla_tracking_archive (
  LIKE sla_tracking INCLUDING ALL
);

COMMENT ON TABLE conversations_archive IS 'Archived conversations older than 6 months';
COMMENT ON TABLE messages_archive IS 'Archived messages older than 6 months';
COMMENT ON TABLE sla_tracking_archive IS 'Archived SLA tracking older than 6 months';

-- ============================================
-- Archive Function
-- ============================================

CREATE OR REPLACE FUNCTION archive_old_conversations(
  retention_months INTEGER DEFAULT 6
)
RETURNS TABLE (
  archived_conversations INTEGER,
  archived_messages INTEGER,
  archived_sla_tracking INTEGER,
  freed_space_mb NUMERIC
) AS $$
DECLARE
  cutoff_date TIMESTAMP;
  space_before BIGINT;
  space_after BIGINT;
BEGIN
  -- Calculate cutoff date
  cutoff_date := NOW() - (retention_months || ' months')::INTERVAL;

  -- Measure space before
  SELECT pg_database_size(current_database()) INTO space_before;

  -- Archive conversations
  INSERT INTO conversations_archive
  SELECT * FROM conversations
  WHERE resolved_at < cutoff_date
    AND resolved_at IS NOT NULL;

  GET DIAGNOSTICS archived_conversations = ROW_COUNT;

  -- Archive related messages
  INSERT INTO messages_archive
  SELECT m.* FROM messages m
  INNER JOIN conversations c ON m.conversation_id = c.id
  WHERE c.resolved_at < cutoff_date
    AND c.resolved_at IS NOT NULL;

  GET DIAGNOSTICS archived_messages = ROW_COUNT;

  -- Archive related SLA tracking
  INSERT INTO sla_tracking_archive
  SELECT s.* FROM sla_tracking s
  INNER JOIN conversations c ON s.conversation_id = c.id
  WHERE c.resolved_at < cutoff_date
    AND c.resolved_at IS NOT NULL;

  GET DIAGNOSTICS archived_sla_tracking = ROW_COUNT;

  -- Delete from main tables (in reverse order of dependencies)
  DELETE FROM sla_tracking
  WHERE conversation_id IN (
    SELECT id FROM conversations
    WHERE resolved_at < cutoff_date
      AND resolved_at IS NOT NULL
  );

  DELETE FROM messages
  WHERE conversation_id IN (
    SELECT id FROM conversations
    WHERE resolved_at < cutoff_date
      AND resolved_at IS NOT NULL
  );

  DELETE FROM conversations
  WHERE resolved_at < cutoff_date
    AND resolved_at IS NOT NULL;

  -- Measure space after
  SELECT pg_database_size(current_database()) INTO space_after;

  -- Calculate freed space (approximate, as VACUUM is needed for actual reclaim)
  freed_space_mb := (space_before - space_after) / 1024.0 / 1024.0;

  RETURN QUERY SELECT
    archived_conversations,
    archived_messages,
    archived_sla_tracking,
    freed_space_mb;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION archive_old_conversations IS 'Archive resolved conversations older than specified months (default 6)';

-- ============================================
-- Vacuum Function (Reclaim Space)
-- ============================================

CREATE OR REPLACE FUNCTION vacuum_tables()
RETURNS void AS $$
BEGIN
  -- Vacuum main tables to reclaim space
  VACUUM FULL conversations;
  VACUUM FULL messages;
  VACUUM FULL sla_tracking;

  -- Analyze for query planner
  ANALYZE conversations;
  ANALYZE messages;
  ANALYZE sla_tracking;

  RAISE NOTICE 'Vacuum completed. Run REINDEX if needed.';
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION vacuum_tables IS 'Vacuum and analyze tables after archival to reclaim space';

-- ============================================
-- Database Size Report
-- ============================================

CREATE OR REPLACE FUNCTION database_size_report()
RETURNS TABLE (
  category TEXT,
  table_name TEXT,
  row_count BIGINT,
  total_size TEXT,
  size_mb NUMERIC
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    CASE
      WHEN t.table_name LIKE '%archive%' THEN 'Archive'
      WHEN t.table_name IN ('conversations', 'messages', 'sla_tracking') THEN 'Active Data'
      WHEN t.table_name IN ('organizations', 'departments', 'users') THEN 'Tenant Data'
      WHEN t.table_name IN ('knowledge_base', 'learned_responses') THEN 'Knowledge Base'
      ELSE 'Other'
    END as category,
    t.table_name,
    t.n_live_tup as row_count,
    pg_size_pretty(pg_total_relation_size(quote_ident(t.table_name)::regclass)) as total_size,
    ROUND(pg_total_relation_size(quote_ident(t.table_name)::regclass) / 1024.0 / 1024.0, 2) as size_mb
  FROM pg_stat_user_tables t
  WHERE t.schemaname = 'public'
  ORDER BY pg_total_relation_size(quote_ident(t.table_name)::regclass) DESC;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION database_size_report IS 'Generate detailed database size report by table';

-- ============================================
-- Cleanup Learned Responses (Low Quality)
-- ============================================

CREATE OR REPLACE FUNCTION cleanup_low_quality_learned_responses(
  min_quality_score INTEGER DEFAULT 50
)
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  -- Delete learned responses with quality score below threshold
  DELETE FROM learned_responses
  WHERE quality_score IS NOT NULL
    AND quality_score < min_quality_score
    AND status = 'rejected';

  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION cleanup_low_quality_learned_responses IS 'Delete rejected learned responses with low quality scores';

-- ============================================
-- Cleanup Notion Sync Logs (Old Logs)
-- ============================================

CREATE OR REPLACE FUNCTION cleanup_old_notion_logs(
  retention_days INTEGER DEFAULT 90
)
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM notion_sync_logs
  WHERE completed_at < NOW() - (retention_days || ' days')::INTERVAL;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION cleanup_old_notion_logs IS 'Delete Notion sync logs older than specified days (default 90)';

-- ============================================
-- Usage Examples
-- ============================================

/*
-- Archive conversations older than 6 months
SELECT * FROM archive_old_conversations(6);

-- Archive conversations older than 3 months (more aggressive)
SELECT * FROM archive_old_conversations(3);

-- Vacuum tables to reclaim space
SELECT vacuum_tables();

-- View database size report
SELECT * FROM database_size_report();

-- Cleanup low quality learned responses
SELECT cleanup_low_quality_learned_responses(50);

-- Cleanup old Notion sync logs
SELECT cleanup_old_notion_logs(90);

-- Check current database size
SELECT
  pg_size_pretty(pg_database_size(current_database())) as current_size,
  ROUND(pg_database_size(current_database()) / 1024.0 / 1024.0, 2) as size_mb;

-- Schedule monthly archival (via NestJS scheduler or cron):
-- 0 0 1 * * SELECT * FROM archive_old_conversations(6);
-- 0 2 1 * * SELECT vacuum_tables();
*/

-- ============================================
-- Success Message
-- ============================================

DO $$
BEGIN
  RAISE NOTICE '✓ Archival functions created successfully';
  RAISE NOTICE '';
  RAISE NOTICE 'Available functions:';
  RAISE NOTICE '  - archive_old_conversations(months): Archive old conversations';
  RAISE NOTICE '  - vacuum_tables(): Reclaim space after archival';
  RAISE NOTICE '  - database_size_report(): View table sizes';
  RAISE NOTICE '  - cleanup_low_quality_learned_responses(score): Delete low quality responses';
  RAISE NOTICE '  - cleanup_old_notion_logs(days): Delete old Notion logs';
  RAISE NOTICE '';
  RAISE NOTICE 'Schedule monthly:';
  RAISE NOTICE '  - Archive conversations older than 6 months';
  RAISE NOTICE '  - Vacuum tables to reclaim space';
  RAISE NOTICE '  - Cleanup low quality responses';
END $$;
