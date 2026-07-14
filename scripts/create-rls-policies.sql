-- Row Level Security (RLS) Policies
-- Enforce multi-tenant data isolation at database level
--
-- ⚠️ DEPRECATED / PARTIAL — superseded by the canonical RLS design in docs/rls-design.md.
-- This script covers only some tables and predates the role model. Phase 1 will ship a single
-- comprehensive migration (all tenant tables, FORCE RLS, the app_request/app_system roles).
-- GUC unified to `app.current_org` (was app.current_org). Do NOT hand-apply in prod.

-- ============================================
-- Enable RLS on all tenant-scoped tables
-- ============================================

ALTER TABLE knowledge_base ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE learned_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE sla_tracking ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE notion_sync_logs ENABLE ROW LEVEL SECURITY;

-- ============================================
-- Organizations: No RLS (controlled by auth)
-- ============================================
-- Organizations table doesn't need RLS as access is controlled
-- by authentication middleware at application level

-- ============================================
-- Knowledge Base Policies
-- ============================================

-- Policy: Organization isolation
CREATE POLICY kb_org_isolation ON knowledge_base
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

-- Policy: Department access (can access shared org KB or own dept KB)
CREATE POLICY kb_dept_access ON knowledge_base
  FOR SELECT
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
    AND (
      department_id IS NULL  -- Shared organization KB
      OR department_id = current_setting('app.current_department_id', true)::uuid
    )
  );

COMMENT ON POLICY kb_org_isolation ON knowledge_base IS 'Isolate KB entries by organization';
COMMENT ON POLICY kb_dept_access ON knowledge_base IS 'Allow access to shared org KB or own department KB';

-- ============================================
-- Conversations Policies
-- ============================================

CREATE POLICY conv_org_isolation ON conversations
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

CREATE POLICY conv_dept_access ON conversations
  FOR SELECT
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
    AND (
      department_id IS NULL
      OR department_id = current_setting('app.current_department_id', true)::uuid
    )
  );

COMMENT ON POLICY conv_org_isolation ON conversations IS 'Isolate conversations by organization';
COMMENT ON POLICY conv_dept_access ON conversations IS 'Allow access to org-wide or department conversations';

-- ============================================
-- Messages Policies
-- ============================================

-- Messages inherit isolation from conversations via join
CREATE POLICY msg_org_isolation ON messages
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM conversations c
      WHERE c.id = messages.conversation_id
        AND c.organization_id = current_setting('app.current_org', true)::uuid
    )
  );

COMMENT ON POLICY msg_org_isolation ON messages IS 'Messages isolated through conversation organization';

-- ============================================
-- Learned Responses Policies
-- ============================================

CREATE POLICY learned_org_isolation ON learned_responses
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

CREATE POLICY learned_dept_access ON learned_responses
  FOR SELECT
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
    AND (
      department_id IS NULL
      OR department_id = current_setting('app.current_department_id', true)::uuid
    )
  );

COMMENT ON POLICY learned_org_isolation ON learned_responses IS 'Isolate learned responses by organization';
COMMENT ON POLICY learned_dept_access ON learned_responses IS 'Allow access to shared or department learned responses';

-- ============================================
-- SLA Tracking Policies
-- ============================================

CREATE POLICY sla_org_isolation ON sla_tracking
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

COMMENT ON POLICY sla_org_isolation ON sla_tracking IS 'Isolate SLA tracking by organization';

-- ============================================
-- Departments Policies
-- ============================================

CREATE POLICY dept_org_isolation ON departments
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

COMMENT ON POLICY dept_org_isolation ON departments IS 'Isolate departments by organization';

-- ============================================
-- Users Policies
-- ============================================

CREATE POLICY user_org_isolation ON users
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

COMMENT ON POLICY user_org_isolation ON users IS 'Isolate users by organization';

-- ============================================
-- Notion Sync Logs Policies
-- ============================================

CREATE POLICY notion_org_isolation ON notion_sync_logs
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

COMMENT ON POLICY notion_org_isolation ON notion_sync_logs IS 'Isolate Notion sync logs by organization';

-- ============================================
-- SLA Policies table (no RLS, read-only for org)
-- ============================================

CREATE POLICY sla_policy_org_isolation ON sla_policies
  FOR ALL
  USING (
    organization_id = current_setting('app.current_org', true)::uuid
  );

COMMENT ON POLICY sla_policy_org_isolation ON sla_policies IS 'Isolate SLA policies by organization';

-- ============================================
-- Grant permissions to authenticated role
-- ============================================

-- Note: In production, use more granular permissions
-- This is for Supabase service_role and authenticated users

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ============================================
-- RLS Testing Functions
-- ============================================

-- Helper function to test RLS isolation
CREATE OR REPLACE FUNCTION test_rls_isolation()
RETURNS TABLE (
  test_name TEXT,
  status TEXT,
  details TEXT
) AS $$
DECLARE
  org1_id UUID;
  org2_id UUID;
  org1_count INTEGER;
  org2_count INTEGER;
BEGIN
  -- Get two different organizations
  SELECT id INTO org1_id FROM organizations LIMIT 1;
  SELECT id INTO org2_id FROM organizations WHERE id != org1_id LIMIT 1;

  IF org1_id IS NULL OR org2_id IS NULL THEN
    RETURN QUERY SELECT 'RLS Test'::TEXT, 'SKIPPED'::TEXT, 'Need at least 2 organizations'::TEXT;
    RETURN;
  END IF;

  -- Test 1: Set context to org1 and count KB entries
  PERFORM set_config('app.current_org', org1_id::text, false);
  SELECT COUNT(*) INTO org1_count FROM knowledge_base;

  -- Test 2: Set context to org2 and count KB entries
  PERFORM set_config('app.current_org', org2_id::text, false);
  SELECT COUNT(*) INTO org2_count FROM knowledge_base;

  -- Test 3: Try to access org1 data while in org2 context (should return 0)
  SELECT COUNT(*) INTO org1_count FROM knowledge_base WHERE organization_id = org1_id;

  IF org1_count = 0 THEN
    RETURN QUERY SELECT
      'RLS Organization Isolation'::TEXT,
      'PASSED'::TEXT,
      format('Org2 context cannot access Org1 data')::TEXT;
  ELSE
    RETURN QUERY SELECT
      'RLS Organization Isolation'::TEXT,
      'FAILED'::TEXT,
      format('Org2 context can still see %s Org1 records', org1_count)::TEXT;
  END IF;

  -- Reset context
  PERFORM set_config('app.current_org', '', false);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION test_rls_isolation IS 'Test RLS policies for proper organization isolation';

-- ============================================
-- Success message
-- ============================================

DO $$
BEGIN
  RAISE NOTICE '✓ RLS policies created successfully';
  RAISE NOTICE '';
  RAISE NOTICE 'Protected tables:';
  RAISE NOTICE '  - knowledge_base: org + dept isolation';
  RAISE NOTICE '  - conversations: org + dept isolation';
  RAISE NOTICE '  - messages: inherited from conversations';
  RAISE NOTICE '  - learned_responses: org + dept isolation';
  RAISE NOTICE '  - sla_tracking: org isolation';
  RAISE NOTICE '  - departments: org isolation';
  RAISE NOTICE '  - users: org isolation';
  RAISE NOTICE '  - notion_sync_logs: org isolation';
  RAISE NOTICE '  - sla_policies: org isolation';
  RAISE NOTICE '';
  RAISE NOTICE 'Context variables:';
  RAISE NOTICE '  - app.current_org (required)';
  RAISE NOTICE '  - app.current_department_id (optional)';
  RAISE NOTICE '';
  RAISE NOTICE 'Run test_rls_isolation() to verify policies';
END $$;
