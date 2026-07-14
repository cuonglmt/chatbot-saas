/**
 * Single source of truth for ticket status vocabulary + the mapping to the real
 * Jira workflow (project AM) status names. Both sync directions go through here:
 *
 *  - web -> Jira: `resolveTransition()` turns a canonical status into the Jira
 *    transition that lands on the matching workflow status. If no transition
 *    leads there we return null so the caller can fail loudly instead of letting
 *    the DB drift out of sync with Jira.
 *  - Jira -> web: `normalizeStatus()` folds the raw Jira status name (and every
 *    legacy DB spelling) back onto one canonical slug the app stores + displays.
 *
 * Real AM workflow statuses (issuetype Task):
 *   To Do · In Progress · INDEV · Chuyển DEV · ON HOLD · Done · Close
 * plus `escalated`, an internal-only lifecycle status with no Jira equivalent.
 */

export const CANONICAL_STATUSES = [
  'to_do',
  'in_progress',
  'indev',
  'transfer_dev',
  'on_hold',
  'done',
  'closed',
  'escalated',
] as const;

export type CanonicalStatus = (typeof CANONICAL_STATUSES)[number];

/** Canonical slug -> exact Jira workflow status name (transition target). */
const CANONICAL_TO_JIRA: Record<Exclude<CanonicalStatus, 'escalated'>, string> = {
  to_do: 'To Do',
  in_progress: 'In Progress',
  indev: 'INDEV',
  transfer_dev: 'Chuyển DEV',
  on_hold: 'ON HOLD',
  done: 'Done',
  closed: 'Close',
};

/**
 * Every spelling we might receive -> canonical slug. Covers Jira status names,
 * legacy DB values ("open", "in progress", "waiting_customer"), and frontend keys.
 * Keys are compared lowercased/trimmed.
 */
const STATUS_ALIASES: Record<string, CanonicalStatus> = {
  // to_do
  'to do': 'to_do',
  todo: 'to_do',
  to_do: 'to_do',
  open: 'to_do',
  // in_progress
  'in progress': 'in_progress',
  in_progress: 'in_progress',
  inprogress: 'in_progress',
  // indev
  indev: 'indev',
  'in dev': 'indev',
  // transfer_dev
  'chuyển dev': 'transfer_dev',
  'chuyen dev': 'transfer_dev',
  transfer_dev: 'transfer_dev',
  // on_hold
  'on hold': 'on_hold',
  on_hold: 'on_hold',
  onhold: 'on_hold',
  waiting_customer: 'on_hold',
  'waiting customer': 'on_hold',
  // done
  done: 'done',
  resolved: 'done',
  // closed
  close: 'closed',
  closed: 'closed',
  // escalated
  escalated: 'escalated',
};

/**
 * Fold any raw status (Jira name / legacy DB value / frontend key) onto a canonical
 * slug. Unknown values pass through lowercased so a future workflow status is never
 * silently rewritten to the wrong bucket.
 */
export function normalizeStatus(raw: string | null | undefined): string {
  if (!raw) return 'to_do';
  const key = raw.trim().toLowerCase();
  return STATUS_ALIASES[key] ?? key;
}

/** Canonical slug -> Jira workflow status name, or null for internal-only statuses. */
export function jiraStatusNameFor(status: string): string | null {
  const canonical = normalizeStatus(status);
  return canonical in CANONICAL_TO_JIRA
    ? CANONICAL_TO_JIRA[canonical as Exclude<CanonicalStatus, 'escalated'>]
    : null;
}

/** Canonical statuses that count as "the work is finished". */
export const COMPLETED_STATUSES: readonly string[] = ['done', 'closed'];

export function isCompletedStatus(status: string): boolean {
  return COMPLETED_STATUSES.includes(normalizeStatus(status));
}

/** Canonical statuses that mean "not started yet" (ticket still awaiting pickup). */
export const INITIAL_STATUSES: readonly string[] = ['to_do'];

export function isInitialStatus(status: string): boolean {
  return INITIAL_STATUSES.includes(normalizeStatus(status));
}

/**
 * Find the Jira transition whose target status equals `target` (canonical).
 * Returns null when the workflow offers no transition to that status — the caller
 * must treat this as a hard failure, not a silent DB-only update.
 */
export function resolveTransition<T extends { to: { name: string } }>(
  transitions: T[],
  target: string,
): T | null {
  const canonical = normalizeStatus(target);
  const jiraName = jiraStatusNameFor(canonical);
  if (!jiraName) return null;
  const wanted = jiraName.trim().toLowerCase();
  return (
    transitions.find((t) => t.to.name.trim().toLowerCase() === wanted) ??
    // tolerate minor name drift by canonicalizing the transition target too
    transitions.find((t) => normalizeStatus(t.to.name) === canonical) ??
    null
  );
}
