-- ============================================
-- HELPER FUNCTIONS: Chatwoot Integration
-- ============================================

-- Function: Get or Create Chatwoot Contact
-- Purpose: Upsert contact by external_id (Zalo sender_id)
-- Returns: contact UUID
CREATE OR REPLACE FUNCTION get_or_create_chatwoot_contact(
  p_org_id UUID,
  p_external_id TEXT,
  p_chatwoot_contact_id TEXT,
  p_inbox_id TEXT,
  p_name TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_phone_number TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL,
  p_custom_attributes JSONB DEFAULT '{}'
) RETURNS UUID AS $$
DECLARE
  v_contact_id UUID;
BEGIN
  -- Try to find existing contact by external_id
  SELECT id INTO v_contact_id
  FROM chatwoot_contacts
  WHERE organization_id = p_org_id
    AND external_id = p_external_id;

  -- If exists, update and return
  IF v_contact_id IS NOT NULL THEN
    UPDATE chatwoot_contacts
    SET
      chatwoot_contact_id = p_chatwoot_contact_id,
      chatwoot_inbox_id = p_inbox_id,
      name = COALESCE(p_name, name),
      email = COALESCE(p_email, email),
      phone_number = COALESCE(p_phone_number, phone_number),
      avatar_url = COALESCE(p_avatar_url, avatar_url),
      custom_attributes = p_custom_attributes,
      updated_at = NOW()
    WHERE id = v_contact_id;

    RETURN v_contact_id;
  END IF;

  -- Create new contact
  INSERT INTO chatwoot_contacts (
    organization_id,
    external_id,
    chatwoot_contact_id,
    chatwoot_inbox_id,
    name,
    email,
    phone_number,
    avatar_url,
    custom_attributes
  ) VALUES (
    p_org_id,
    p_external_id,
    p_chatwoot_contact_id,
    p_inbox_id,
    p_name,
    p_email,
    p_phone_number,
    p_avatar_url,
    p_custom_attributes
  )
  ON CONFLICT (organization_id, external_id)
  DO UPDATE SET
    chatwoot_contact_id = EXCLUDED.chatwoot_contact_id,
    chatwoot_inbox_id = EXCLUDED.chatwoot_inbox_id,
    name = COALESCE(EXCLUDED.name, chatwoot_contacts.name),
    email = COALESCE(EXCLUDED.email, chatwoot_contacts.email),
    phone_number = COALESCE(EXCLUDED.phone_number, chatwoot_contacts.phone_number),
    avatar_url = COALESCE(EXCLUDED.avatar_url, chatwoot_contacts.avatar_url),
    custom_attributes = EXCLUDED.custom_attributes,
    updated_at = NOW()
  RETURNING id INTO v_contact_id;

  RETURN v_contact_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function: Get or Create Chatwoot Conversation
-- Purpose: Upsert conversation by chatwoot_conversation_id
-- Returns: conversation UUID
CREATE OR REPLACE FUNCTION get_or_create_chatwoot_conversation(
  p_org_id UUID,
  p_contact_id UUID,
  p_chatwoot_conversation_id TEXT,
  p_inbox_id TEXT,
  p_account_id TEXT,
  p_status TEXT DEFAULT 'open',
  p_priority TEXT DEFAULT NULL
) RETURNS UUID AS $$
DECLARE
  v_conversation_id UUID;
BEGIN
  -- Try to find existing conversation
  SELECT id INTO v_conversation_id
  FROM chatwoot_conversations
  WHERE chatwoot_conversation_id = p_chatwoot_conversation_id;

  -- If exists, update and return
  IF v_conversation_id IS NOT NULL THEN
    UPDATE chatwoot_conversations
    SET
      status = p_status,
      priority = COALESCE(p_priority, priority),
      last_message_at = NOW(),
      updated_at = NOW()
    WHERE id = v_conversation_id;

    RETURN v_conversation_id;
  END IF;

  -- Create new conversation
  INSERT INTO chatwoot_conversations (
    organization_id,
    contact_id,
    chatwoot_conversation_id,
    chatwoot_inbox_id,
    chatwoot_account_id,
    status,
    priority,
    first_message_at,
    last_message_at
  ) VALUES (
    p_org_id,
    p_contact_id,
    p_chatwoot_conversation_id,
    p_inbox_id,
    p_account_id,
    p_status,
    p_priority,
    NOW(),
    NOW()
  )
  RETURNING id INTO v_conversation_id;

  RETURN v_conversation_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function: Update Conversation AI Metrics
-- Purpose: Increment AI handled count and update confidence average
CREATE OR REPLACE FUNCTION update_conversation_ai_metrics(
  p_conversation_id UUID,
  p_ai_confidence FLOAT
) RETURNS VOID AS $$
BEGIN
  UPDATE chatwoot_conversations
  SET
    ai_handled_count = ai_handled_count + 1,
    ai_confidence_avg = CASE
      WHEN ai_confidence_avg IS NULL THEN p_ai_confidence
      ELSE (ai_confidence_avg * ai_handled_count + p_ai_confidence) / (ai_handled_count + 1)
    END,
    updated_at = NOW()
  WHERE id = p_conversation_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function: Update Conversation Human Takeover
-- Purpose: Increment human takeover count when agent takes over
CREATE OR REPLACE FUNCTION update_conversation_human_takeover(
  p_conversation_id UUID
) RETURNS VOID AS $$
BEGIN
  UPDATE chatwoot_conversations
  SET
    human_takeover_count = human_takeover_count + 1,
    updated_at = NOW()
  WHERE id = p_conversation_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function: Get Conversation History
-- Purpose: Retrieve last N messages for AI context
-- Returns: JSONB array of messages
CREATE OR REPLACE FUNCTION get_conversation_history(
  p_conversation_id UUID,
  p_limit INT DEFAULT 20
) RETURNS JSONB AS $$
DECLARE
  v_messages JSONB;
BEGIN
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', m.id,
      'content', m.content,
      'message_type', m.message_type,
      'sender_type', m.sender_type,
      'sender_name', m.sender_name,
      'ai_generated', m.ai_generated,
      'created_at', m.created_at
    )
    ORDER BY m.created_at ASC
  )
  INTO v_messages
  FROM (
    SELECT *
    FROM chatwoot_messages
    WHERE conversation_id = p_conversation_id
    ORDER BY created_at DESC
    LIMIT p_limit
  ) m;

  RETURN COALESCE(v_messages, '[]'::jsonb);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function: Calculate Attachment Storage Size
-- Purpose: Get total storage used by attachments for an organization
-- Returns: Size in bytes
CREATE OR REPLACE FUNCTION calculate_attachment_storage_size(
  p_org_id UUID
) RETURNS BIGINT AS $$
DECLARE
  v_total_size BIGINT;
BEGIN
  SELECT COALESCE(SUM(a.file_size), 0)
  INTO v_total_size
  FROM attachments a
  JOIN chatwoot_messages m ON m.id = a.message_id
  JOIN chatwoot_conversations c ON c.id = m.conversation_id
  WHERE c.organization_id = p_org_id;

  RETURN v_total_size;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permissions to PUBLIC (all authenticated users)
-- In production, replace PUBLIC with specific application role
GRANT EXECUTE ON FUNCTION get_or_create_chatwoot_contact TO PUBLIC;
GRANT EXECUTE ON FUNCTION get_or_create_chatwoot_conversation TO PUBLIC;
GRANT EXECUTE ON FUNCTION update_conversation_ai_metrics TO PUBLIC;
GRANT EXECUTE ON FUNCTION update_conversation_human_takeover TO PUBLIC;
GRANT EXECUTE ON FUNCTION get_conversation_history TO PUBLIC;
GRANT EXECUTE ON FUNCTION calculate_attachment_storage_size TO PUBLIC;
