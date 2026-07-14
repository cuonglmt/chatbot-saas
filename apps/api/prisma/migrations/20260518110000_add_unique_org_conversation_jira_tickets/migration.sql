-- Add unique constraint on (organization_id, conversation_id) to prevent duplicate Jira tickets
-- conversation_id is nullable, so we use a unique index instead of constraint
-- NULL values are treated as distinct by PostgreSQL, allowing multiple rows with NULL conversation_id

CREATE UNIQUE INDEX "unique_org_conversation" ON "jira_tickets"("organization_id", "conversation_id");
