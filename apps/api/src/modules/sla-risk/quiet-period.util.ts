/**
 * SLA quiet period — deploy-transition guard.
 *
 * When the SLA semantics change (e.g. the 2026-07 business→calendar clock migration),
 * the first breach-updater runs re-score every open ticket under the new rules, which
 * would fire a burst of at-risk/breached notifications and auto-escalations for tickets
 * that were compliant under the rules in force when they were raised.
 *
 * Runbook: set SLA_QUIET_UNTIL to an ISO datetime (~2h after the deploy) in the prod
 * .env before restarting. While now < SLA_QUIET_UNTIL the breach-updater still recomputes
 * and persists slaRisk/frtRisk (dashboards stay truthful) but emits NO notifications, and
 * the auto-escalation cron skips entirely. Remove the variable afterwards.
 */
export function isSlaQuietPeriod(now: Date = new Date()): boolean {
  const raw = process.env.SLA_QUIET_UNTIL;
  if (!raw) return false;
  const until = Date.parse(raw);
  return !Number.isNaN(until) && now.getTime() < until;
}

/**
 * SLA alert cutoff — grandfather the pre-migration backlog.
 *
 * When SLA_ALERT_MIN_RAISED_AT is set (ISO datetime), auto-escalation and breach/FRT
 * notifications apply ONLY to tickets raised at/after this instant. Older open tickets still
 * get their risk fields recomputed each run (dashboards stay truthful) but never fire an
 * alert or auto-escalation. Introduced after the 2026-07 business→calendar clock switch, which
 * re-scored the entire open backlog as "breached" under the stricter 24/7 clock — mass-
 * escalating that historical backlog would be pure noise. Unset once the backlog is triaged.
 */
export function slaAlertMinRaisedAt(): Date | null {
  const raw = process.env.SLA_ALERT_MIN_RAISED_AT;
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : new Date(t);
}
