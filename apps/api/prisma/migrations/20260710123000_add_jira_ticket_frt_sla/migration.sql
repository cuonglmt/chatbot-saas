-- FRT (response-time) SLA — PR2 of docs/sla-implementation-plan-260710.md.
-- frt_deadline is stamped at ticket creation from the org policy (in/after-hours FRT,
-- possibly "next business day"); frt_met once when time_response lands (false when the
-- ticket closes without a response); frt_risk is the live flag for open unresponded tickets.
ALTER TABLE "jira_tickets" ADD COLUMN "frt_deadline" TIMESTAMPTZ;
ALTER TABLE "jira_tickets" ADD COLUMN "frt_met" BOOLEAN;
ALTER TABLE "jira_tickets" ADD COLUMN "frt_risk" TEXT;

-- Historical backfill of frt_met for tickets that already have a response milestone is done
-- by scripts/backfill-frt-met.ts (needs the org policy engine, not expressible in SQL).
