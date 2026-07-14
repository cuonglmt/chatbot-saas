-- SLA contract alignment (2026-07-10, docs/sla-implementation-plan-260710.md WS1):
-- 1) clock_mode: 'business' (legacy business-minutes accrual) | 'calendar' (wall-clock 24/7;
--    business hours only classify raise time + "next business day" FRT deadlines).
-- 2) after_hours_targets: per-priority {frt, rt} applied when the ticket is raised outside
--    business hours. frt may be the literal string 'next_business_day'.
ALTER TABLE "sla_policies" ADD COLUMN "clock_mode" TEXT NOT NULL DEFAULT 'business';
ALTER TABLE "sla_policies" ADD COLUMN "after_hours_targets" JSONB;

-- Backup the pre-migration target values of every default policy so the overwrite below is
-- reversible (restore with: UPDATE sla_policies p SET frt_critical = b.frt_critical, ...
-- FROM sla_policy_backup_20260710 b WHERE b.id = p.id).
CREATE TABLE IF NOT EXISTS "sla_policy_backup_20260710" AS
SELECT id, organization_id, name,
       frt_critical, frt_high, frt_medium, frt_low,
       rt_critical, rt_high, rt_medium, rt_low,
       business_hours, alert_config, now() AS backed_up_at
FROM "sla_policies"
WHERE "is_default" = true;

-- Data migration: switch default policies to the contracted STM-STD targets, measured in
-- calendar hours (decision G4). In-hours set (minutes): critical 5/240, high 15/480,
-- medium 240/2160 (36h), low 480/28800 (20 calendar days). After-hours per contract:
-- high RT 16h (960), medium/low FRT "next business day". slaMet already stamped on closed
-- tickets is intentionally NOT recomputed (historical outcomes stay as reported).
UPDATE "sla_policies"
SET "clock_mode" = 'calendar',
    "after_hours_targets" = '{"critical":{"frt":5,"rt":240},"high":{"frt":15,"rt":960},"medium":{"frt":"next_business_day","rt":2160},"low":{"frt":"next_business_day","rt":28800}}'::jsonb,
    "frt_critical" = 5,  "rt_critical" = 240,
    "frt_high"     = 15, "rt_high"     = 480,
    "frt_medium"   = 240, "rt_medium"  = 2160,
    "frt_low"      = 480, "rt_low"     = 28800
WHERE "is_default" = true;

-- Pause-unit conversion: total_paused_minutes on OPEN tickets was accumulated in BUSINESS
-- minutes (a Fri-18:00→Mon-08:30 pause recorded ~0'), but under calendar clock mode the
-- credit is subtracted from wall-clock elapsed — recompute it wall-clock from the completed
-- sla_pauses intervals. Active (un-resumed) pauses are left alone: SlaPauseService.resume()
-- will record them wall-clock when they end, because the policy is calendar by then.
UPDATE "jira_tickets" t
SET "total_paused_minutes" = p.mins
FROM (
  SELECT ticket_id,
         ROUND(SUM(EXTRACT(EPOCH FROM (resumed_at - paused_at))) / 60)::int AS mins
  FROM "sla_pauses"
  WHERE resumed_at IS NOT NULL
  GROUP BY ticket_id
) p
WHERE p.ticket_id = t.id
  AND t.status NOT IN ('done', 'closed');

-- Deploy runbook (review #7): set SLA_QUIET_UNTIL=<ISO, ~2h after deploy> in the prod .env
-- before restarting so the first re-scoring cron runs update dashboards WITHOUT firing a
-- notification/auto-escalation burst for previously-compliant tickets; remove it afterwards.
