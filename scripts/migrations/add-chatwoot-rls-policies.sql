-- Chatwoot RLS policies.
-- ⚠️ DEPRECATED / PARTIAL — superseded by docs/rls-design.md (Phase 1 comprehensive migration).
-- GUC unified to `app.current_org` (was app.current_org). Do NOT hand-apply in prod.
-- Enable RLS on Chatwoot tables
ALTER TABLE chatwoot_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE chatwoot_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE chatwoot_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;

-- ============================================
-- RLS POLICIES: chatwoot_contacts
-- ============================================

-- SELECT policy
CREATE POLICY chatwoot_contacts_tenant_isolation ON chatwoot_contacts
  FOR SELECT
  USING (organization_id::text = current_setting('app.current_org', true));

-- INSERT policy
CREATE POLICY chatwoot_contacts_insert ON chatwoot_contacts
  FOR INSERT
  WITH CHECK (organization_id::text = current_setting('app.current_org', true));

-- UPDATE policy
CREATE POLICY chatwoot_contacts_update ON chatwoot_contacts
  FOR UPDATE
  USING (organization_id::text = current_setting('app.current_org', true))
  WITH CHECK (organization_id::text = current_setting('app.current_org', true));

-- DELETE policy
CREATE POLICY chatwoot_contacts_delete ON chatwoot_contacts
  FOR DELETE
  USING (organization_id::text = current_setting('app.current_org', true));

-- ============================================
-- RLS POLICIES: chatwoot_conversations
-- ============================================

-- SELECT policy
CREATE POLICY chatwoot_conversations_tenant_isolation ON chatwoot_conversations
  FOR SELECT
  USING (organization_id::text = current_setting('app.current_org', true));

-- INSERT policy
CREATE POLICY chatwoot_conversations_insert ON chatwoot_conversations
  FOR INSERT
  WITH CHECK (organization_id::text = current_setting('app.current_org', true));

-- UPDATE policy
CREATE POLICY chatwoot_conversations_update ON chatwoot_conversations
  FOR UPDATE
  USING (organization_id::text = current_setting('app.current_org', true))
  WITH CHECK (organization_id::text = current_setting('app.current_org', true));

-- DELETE policy
CREATE POLICY chatwoot_conversations_delete ON chatwoot_conversations
  FOR DELETE
  USING (organization_id::text = current_setting('app.current_org', true));

-- ============================================
-- RLS POLICIES: chatwoot_messages
-- ============================================

-- SELECT policy (via conversation's organization_id)
CREATE POLICY chatwoot_messages_tenant_isolation ON chatwoot_messages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM chatwoot_conversations
      WHERE chatwoot_conversations.id = chatwoot_messages.conversation_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );

-- INSERT policy
CREATE POLICY chatwoot_messages_insert ON chatwoot_messages
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM chatwoot_conversations
      WHERE chatwoot_conversations.id = chatwoot_messages.conversation_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );

-- UPDATE policy
CREATE POLICY chatwoot_messages_update ON chatwoot_messages
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM chatwoot_conversations
      WHERE chatwoot_conversations.id = chatwoot_messages.conversation_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM chatwoot_conversations
      WHERE chatwoot_conversations.id = chatwoot_messages.conversation_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );

-- DELETE policy
CREATE POLICY chatwoot_messages_delete ON chatwoot_messages
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM chatwoot_conversations
      WHERE chatwoot_conversations.id = chatwoot_messages.conversation_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );

-- ============================================
-- RLS POLICIES: attachments
-- ============================================

-- SELECT policy (via message's conversation's organization_id)
CREATE POLICY attachments_tenant_isolation ON attachments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM chatwoot_messages
      JOIN chatwoot_conversations ON chatwoot_conversations.id = chatwoot_messages.conversation_id
      WHERE chatwoot_messages.id = attachments.message_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );

-- INSERT policy
CREATE POLICY attachments_insert ON attachments
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM chatwoot_messages
      JOIN chatwoot_conversations ON chatwoot_conversations.id = chatwoot_messages.conversation_id
      WHERE chatwoot_messages.id = attachments.message_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );

-- UPDATE policy
CREATE POLICY attachments_update ON attachments
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM chatwoot_messages
      JOIN chatwoot_conversations ON chatwoot_conversations.id = chatwoot_messages.conversation_id
      WHERE chatwoot_messages.id = attachments.message_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM chatwoot_messages
      JOIN chatwoot_conversations ON chatwoot_conversations.id = chatwoot_messages.conversation_id
      WHERE chatwoot_messages.id = attachments.message_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );

-- DELETE policy
CREATE POLICY attachments_delete ON attachments
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM chatwoot_messages
      JOIN chatwoot_conversations ON chatwoot_conversations.id = chatwoot_messages.conversation_id
      WHERE chatwoot_messages.id = attachments.message_id
        AND chatwoot_conversations.organization_id::text = current_setting('app.current_org', true)
    )
  );
