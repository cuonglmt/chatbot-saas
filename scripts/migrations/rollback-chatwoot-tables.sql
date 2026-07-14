-- Rollback script for Chatwoot tables migration
-- Run this if you need to revert the changes

BEGIN;

-- Drop helper functions
DROP FUNCTION IF EXISTS get_or_create_chatwoot_contact CASCADE;
DROP FUNCTION IF EXISTS get_or_create_chatwoot_conversation CASCADE;
DROP FUNCTION IF EXISTS update_conversation_ai_metrics CASCADE;
DROP FUNCTION IF EXISTS update_conversation_human_takeover CASCADE;
DROP FUNCTION IF EXISTS get_conversation_history CASCADE;
DROP FUNCTION IF EXISTS calculate_attachment_storage_size CASCADE;

-- Drop tables in reverse dependency order
DROP TABLE IF EXISTS attachments CASCADE;
DROP TABLE IF EXISTS chatwoot_messages CASCADE;
DROP TABLE IF EXISTS chatwoot_conversations CASCADE;
DROP TABLE IF EXISTS chatwoot_contacts CASCADE;

-- Remove relations from Organization model (handled by Prisma schema revert)
-- No SQL needed for this - just revert the Prisma schema changes

COMMIT;

-- Verify tables dropped
SELECT 'Rollback completed. Verify with: \dt chatwoot_*' as status;
