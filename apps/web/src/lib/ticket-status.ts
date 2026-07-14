/**
 * Canonical ticket status vocabulary — mirrors the backend
 * (apps/api/src/integrations/jira/jira-status.util.ts). The API stores and returns
 * these slugs; the dashboard sends them back on update. Keep the two in sync.
 *
 * Slugs map to the real Jira workflow (project AM):
 *   to_do=To Do · in_progress=In Progress · indev=INDEV · transfer_dev=Chuyển DEV
 *   · on_hold=ON HOLD · done=Done · closed=Close · escalated=(internal only)
 */

export type TicketStatus =
  | "to_do"
  | "in_progress"
  | "indev"
  | "transfer_dev"
  | "on_hold"
  | "done"
  | "closed"
  | "escalated";

export const STATUS_LABELS: Record<TicketStatus, string> = {
  to_do: "To Do",
  in_progress: "In Progress",
  indev: "INDEV",
  transfer_dev: "Chuyển DEV",
  on_hold: "On Hold",
  done: "Done",
  closed: "Closed",
  escalated: "Escalated",
};

const STATUS_ALIASES: Record<string, TicketStatus> = {
  "to do": "to_do",
  todo: "to_do",
  to_do: "to_do",
  open: "to_do",
  "in progress": "in_progress",
  in_progress: "in_progress",
  inprogress: "in_progress",
  indev: "indev",
  "in dev": "indev",
  "chuyển dev": "transfer_dev",
  "chuyen dev": "transfer_dev",
  transfer_dev: "transfer_dev",
  "on hold": "on_hold",
  on_hold: "on_hold",
  onhold: "on_hold",
  waiting_customer: "on_hold",
  "waiting customer": "on_hold",
  done: "done",
  resolved: "done",
  close: "closed",
  closed: "closed",
  escalated: "escalated",
};

/** Fold any raw status (canonical slug, legacy value, Jira name) onto a canonical slug. */
export function normalizeStatus(raw: string | null | undefined): TicketStatus {
  if (!raw) return "to_do";
  return STATUS_ALIASES[raw.trim().toLowerCase()] ?? "to_do";
}

export function statusLabel(raw: string | null | undefined): string {
  return STATUS_LABELS[normalizeStatus(raw)];
}

/** Statuses a user may set from the dashboard (escalated is system-only). */
export const STATUS_OPTIONS: { value: TicketStatus; label: string }[] = [
  { value: "to_do", label: STATUS_LABELS.to_do },
  { value: "in_progress", label: STATUS_LABELS.in_progress },
  { value: "indev", label: STATUS_LABELS.indev },
  { value: "transfer_dev", label: STATUS_LABELS.transfer_dev },
  { value: "on_hold", label: STATUS_LABELS.on_hold },
  { value: "done", label: STATUS_LABELS.done },
  { value: "closed", label: STATUS_LABELS.closed },
];
