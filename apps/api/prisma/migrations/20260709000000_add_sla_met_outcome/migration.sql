-- Historical SLA outcome, stamped once when a ticket first reaches a terminal status.
-- true = resolved within the RT budget, false = breached, NULL = not yet completed.
-- Backing column for compliance analytics (deterministic, replaces the empty sla_tracking source).
ALTER TABLE "jira_tickets" ADD COLUMN IF NOT EXISTS "sla_met" BOOLEAN;

-- Speeds up per-window compliance aggregation (org + raised-date, only scored rows).
CREATE INDEX IF NOT EXISTS "jira_tickets_org_time_raised_sla_met_idx"
  ON "jira_tickets" ("organization_id", "time_raised")
  WHERE "sla_met" IS NOT NULL;
