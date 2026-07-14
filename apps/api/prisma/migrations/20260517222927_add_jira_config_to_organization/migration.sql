-- Add jiraConfig field to Organization
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS jira_config JSONB;
