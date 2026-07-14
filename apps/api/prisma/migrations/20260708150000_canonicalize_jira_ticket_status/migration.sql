-- Canonicalize existing jira_tickets.status onto the single shared vocabulary used
-- by both sync directions and every stat query:
--   to_do · in_progress · indev · transfer_dev · on_hold · done · closed · escalated
--
-- Before this, the column mixed frontend keys ("open", "in progress"), Jira raw
-- names, and internal markers, so status filters/counts silently missed rows and
-- web<->Jira sync compared apples to oranges. Data-only; no schema change.

UPDATE "jira_tickets" SET "status" = 'to_do'        WHERE lower("status") IN ('open', 'to do', 'todo');
UPDATE "jira_tickets" SET "status" = 'in_progress'  WHERE lower("status") IN ('in progress', 'inprogress');
UPDATE "jira_tickets" SET "status" = 'indev'        WHERE lower("status") IN ('indev', 'in dev');
UPDATE "jira_tickets" SET "status" = 'transfer_dev' WHERE lower("status") IN ('chuyển dev', 'chuyen dev');
UPDATE "jira_tickets" SET "status" = 'on_hold'      WHERE lower("status") IN ('on hold', 'onhold', 'waiting_customer', 'waiting customer');
UPDATE "jira_tickets" SET "status" = 'done'         WHERE lower("status") IN ('done', 'resolved');
UPDATE "jira_tickets" SET "status" = 'closed'       WHERE lower("status") IN ('close', 'closed');
-- 'escalated' and any already-canonical values are intentionally left as-is.
