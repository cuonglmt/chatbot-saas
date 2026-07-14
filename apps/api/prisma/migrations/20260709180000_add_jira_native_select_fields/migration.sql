-- Mirror three Jira native select fields onto the ticket for display: Team PIC,
-- Category, and "Phân loại Ticket (NEW)". These are distinct from the AI-set
-- module/issueCategory/issueSubCategory columns; they hold the raw Jira option text
-- synced from the issue webhook. Nullable, display-only.
ALTER TABLE "jira_tickets"
  ADD COLUMN "team_pic"         TEXT,
  ADD COLUMN "jira_category"    TEXT,
  ADD COLUMN "jira_ticket_type" TEXT;
