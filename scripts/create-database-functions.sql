-- Database Functions for Multi-tenant AI Chatbot
-- Hybrid search, SLA calculations, and helper functions

-- ============================================
-- Hybrid Search: Vector similarity + Full-text search
-- ============================================

CREATE OR REPLACE FUNCTION search_kb_hybrid(
  org_id UUID,
  query_embedding vector(768),
  query_text TEXT,
  similarity_threshold FLOAT DEFAULT 0.7,
  match_count INT DEFAULT 5,
  dept_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  title TEXT,
  content TEXT,
  similarity FLOAT,
  category TEXT,
  source_type TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Input validation
  IF query_text IS NULL OR length(trim(query_text)) = 0 THEN
    RAISE EXCEPTION 'query_text cannot be empty';
  END IF;

  IF length(query_text) > 1000 THEN
    RAISE EXCEPTION 'query_text exceeds maximum length of 1000 characters';
  END IF;

  IF match_count < 1 OR match_count > 100 THEN
    RAISE EXCEPTION 'match_count must be between 1 and 100';
  END IF;

  IF similarity_threshold < 0 OR similarity_threshold > 1 THEN
    RAISE EXCEPTION 'similarity_threshold must be between 0 and 1';
  END IF;

  RETURN QUERY
  SELECT
    kb.id,
    kb.title,
    kb.content,
    -- Weighted hybrid score: 70% vector similarity, 30% text search
    (
      (1 - (kb.embedding <=> query_embedding)) * 0.7 +
      ts_rank_cd(
        to_tsvector('english', kb.content),
        -- plainto_tsquery is SQL-injection safe (escapes special chars)
        plainto_tsquery('english', query_text)
      ) * 0.3
    ) AS similarity,
    kb.category,
    kb.source_type
  FROM knowledge_base kb
  WHERE
    kb.organization_id = org_id
    AND kb.is_active = TRUE
    AND (
      dept_id IS NULL
      OR kb.department_id IS NULL
      OR kb.department_id = dept_id
    )
    AND (1 - (kb.embedding <=> query_embedding)) >= similarity_threshold
  ORDER BY similarity DESC
  LIMIT match_count;
END;
$$;

COMMENT ON FUNCTION search_kb_hybrid IS 'Hybrid search combining vector similarity (70%) and full-text search (30%)';

-- ============================================
-- SLA Calculation: First Response Time (FRT)
-- ============================================

CREATE OR REPLACE FUNCTION trigger_calculate_frt()
RETURNS TRIGGER AS $$
DECLARE
  sla_rec RECORD;
  frt_seconds INTEGER;
  target_seconds INTEGER;
BEGIN
  -- Only process bot/agent responses
  IF NEW.sender_type NOT IN ('bot', 'agent') THEN
    RETURN NEW;
  END IF;

  -- Get SLA tracking record for this conversation
  SELECT * INTO sla_rec
  FROM sla_tracking
  WHERE conversation_id = NEW.conversation_id;

  -- If no SLA tracking, skip
  IF sla_rec IS NULL THEN
    RETURN NEW;
  END IF;

  -- Calculate FRT only if this is the first response
  IF sla_rec.first_response_at IS NULL THEN
    -- Calculate FRT duration in seconds
    frt_seconds := EXTRACT(EPOCH FROM (NEW.created_at - sla_rec.created_at))::INTEGER;

    -- Get target from policy based on priority
    SELECT
      CASE sla_rec.priority
        WHEN 'critical' THEN sp.frt_critical
        WHEN 'high' THEN sp.frt_high
        WHEN 'medium' THEN sp.frt_medium
        WHEN 'low' THEN sp.frt_low
        ELSE sp.frt_medium
      END * 60 INTO target_seconds
    FROM sla_policies sp
    WHERE sp.id = sla_rec.sla_policy_id;

    -- Update SLA tracking
    UPDATE sla_tracking
    SET
      first_response_at = NEW.created_at,
      frt_duration = frt_seconds,
      frt_target = target_seconds,
      frt_status = CASE
        WHEN frt_seconds <= target_seconds THEN 'met'
        ELSE 'breached'
      END,
      frt_breach_time = CASE
        WHEN frt_seconds > target_seconds THEN NEW.created_at
        ELSE NULL
      END,
      updated_at = NOW()
    WHERE id = sla_rec.id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION trigger_calculate_frt IS 'Calculate First Response Time when bot/agent sends first message';

-- Attach trigger to messages table
DROP TRIGGER IF EXISTS calculate_frt_trigger ON messages;
CREATE TRIGGER calculate_frt_trigger
  AFTER INSERT ON messages
  FOR EACH ROW
  WHEN (NEW.sender_type IN ('bot', 'agent'))
  EXECUTE FUNCTION trigger_calculate_frt();

-- ============================================
-- SLA Calculation: Resolution Time (RT)
-- ============================================

CREATE OR REPLACE FUNCTION trigger_calculate_rt()
RETURNS TRIGGER AS $$
DECLARE
  sla_rec RECORD;
  rt_seconds INTEGER;
  target_seconds INTEGER;
BEGIN
  -- Only process when conversation is resolved
  IF NEW.status != 'resolved' OR OLD.status = 'resolved' THEN
    RETURN NEW;
  END IF;

  -- Get SLA tracking record
  SELECT * INTO sla_rec
  FROM sla_tracking
  WHERE conversation_id = NEW.id;

  IF sla_rec IS NULL THEN
    RETURN NEW;
  END IF;

  -- Calculate RT duration in seconds
  rt_seconds := EXTRACT(EPOCH FROM (NEW.resolved_at - sla_rec.created_at))::INTEGER;

  -- Get target from policy
  SELECT
    CASE sla_rec.priority
      WHEN 'critical' THEN sp.rt_critical
      WHEN 'high' THEN sp.rt_high
      WHEN 'medium' THEN sp.rt_medium
      WHEN 'low' THEN sp.rt_low
      ELSE sp.rt_medium
    END * 60 INTO target_seconds
  FROM sla_policies sp
  WHERE sp.id = sla_rec.sla_policy_id;

  -- Update SLA tracking
  UPDATE sla_tracking
  SET
    resolved_at = NEW.resolved_at,
    rt_duration = rt_seconds,
    rt_target = target_seconds,
    rt_status = CASE
      WHEN rt_seconds <= target_seconds THEN 'met'
      ELSE 'breached'
    END,
    rt_breach_time = CASE
      WHEN rt_seconds > target_seconds THEN NEW.resolved_at
      ELSE NULL
    END,
    updated_at = NOW()
  WHERE id = sla_rec.id;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION trigger_calculate_rt IS 'Calculate Resolution Time when conversation is resolved';

-- Attach trigger to conversations table
DROP TRIGGER IF EXISTS calculate_rt_trigger ON conversations;
CREATE TRIGGER calculate_rt_trigger
  AFTER UPDATE ON conversations
  FOR EACH ROW
  WHEN (NEW.status = 'resolved' AND OLD.status != 'resolved')
  EXECUTE FUNCTION trigger_calculate_rt();

-- ============================================
-- Helper: Get organization context
-- ============================================

CREATE OR REPLACE FUNCTION get_current_org_id()
RETURNS UUID AS $$
BEGIN
  RETURN current_setting('app.current_organization_id', true)::UUID;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION get_current_org_id IS 'Get current organization ID from session context';

-- ============================================
-- Helper: Get department context
-- ============================================

CREATE OR REPLACE FUNCTION get_current_dept_id()
RETURNS UUID AS $$
BEGIN
  RETURN current_setting('app.current_department_id', true)::UUID;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION get_current_dept_id IS 'Get current department ID from session context';

-- ============================================
-- Success message
-- ============================================

DO $$
BEGIN
  RAISE NOTICE '✓ Database functions created successfully';
  RAISE NOTICE '  - search_kb_hybrid: Hybrid vector + text search';
  RAISE NOTICE '  - trigger_calculate_frt: FRT calculation on message insert';
  RAISE NOTICE '  - trigger_calculate_rt: RT calculation on conversation resolve';
  RAISE NOTICE '  - get_current_org_id: Session organization context';
  RAISE NOTICE '  - get_current_dept_id: Session department context';
END $$;
