/**
 * After-hours SLA targets — per-priority {frt, rt} applied when a ticket is RAISED
 * outside business hours (contract Bảng 2: e.g. Urgent RT 8h in-hours vs 16h after-hours,
 * Normal/Low FRT "Trong ngày tiếp theo").
 *
 * Stored on SlaPolicy.afterHoursTargets (JSON). Same defensive parsing style as
 * parseBusinessHoursConfig/parseAlertConfig: a malformed bucket falls back to null,
 * meaning "use the in-hours frt/rt column targets for that priority".
 */

import { SlaPriority } from './alert-config.util';

/** FRT target: minutes, or the contract's "Trong ngày tiếp theo" deadline. */
export type FrtTarget = number | 'next_business_day';

export interface AfterHoursBucket {
  frt: FrtTarget;
  rt: number; // minutes
}

export type AfterHoursTargets = Partial<Record<SlaPriority, AfterHoursBucket>>;

const PRIORITIES: SlaPriority[] = ['critical', 'high', 'medium', 'low'];

function parseBucket(raw: unknown): AfterHoursBucket | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const rt = obj.rt;
  if (typeof rt !== 'number' || !Number.isFinite(rt) || rt < 1) return null;

  const frt = obj.frt;
  if (frt === 'next_business_day') return { frt, rt: Math.round(rt) };
  if (typeof frt === 'number' && Number.isFinite(frt) && frt >= 1) {
    return { frt: Math.round(frt), rt: Math.round(rt) };
  }
  return null;
}

/**
 * Normalize a raw afterHoursTargets JSON. Returns null when nothing usable is
 * configured (→ in-hours targets apply to every ticket). Never throws.
 */
export function parseAfterHoursTargets(raw: unknown): AfterHoursTargets | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const result: AfterHoursTargets = {};
  let any = false;
  for (const p of PRIORITIES) {
    const bucket = parseBucket(obj[p]);
    if (bucket) {
      result[p] = bucket;
      any = true;
    }
  }
  return any ? result : null;
}

/**
 * Validate an afterHoursTargets payload from the API. Throws a human-readable message
 * on invalid input (used by SlaPoliciesService before persisting).
 */
export function validateAfterHoursTargets(raw: unknown): void {
  if (raw == null) return;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('afterHoursTargets must be an object keyed by priority');
  }
  const obj = raw as Record<string, unknown>;

  for (const key of Object.keys(obj)) {
    if (!PRIORITIES.includes(key as SlaPriority)) {
      throw new Error(`afterHoursTargets.${key}: unknown priority (expected ${PRIORITIES.join(', ')})`);
    }
    const bucket = obj[key];
    if (bucket == null) continue;
    if (typeof bucket !== 'object') {
      throw new Error(`afterHoursTargets.${key} must be an object { frt, rt }`);
    }
    const { frt, rt } = bucket as Record<string, unknown>;
    if (typeof rt !== 'number' || !Number.isFinite(rt) || rt < 1) {
      throw new Error(`afterHoursTargets.${key}.rt must be a number ≥ 1 (minutes)`);
    }
    const frtValid =
      frt === 'next_business_day' || (typeof frt === 'number' && Number.isFinite(frt) && frt >= 1);
    if (!frtValid) {
      throw new Error(
        `afterHoursTargets.${key}.frt must be a number ≥ 1 (minutes) or 'next_business_day'`,
      );
    }
    if (typeof frt === 'number' && frt >= rt) {
      throw new Error(`afterHoursTargets.${key}: FRT must be less than RT`);
    }
  }
}

/**
 * Pick the {frt, rt} pair for a ticket given its priority bucket and whether it was
 * raised inside business hours. Missing after-hours bucket → in-hours targets.
 */
export function pickTargets(
  inHours: { frt: number; rt: number },
  afterHours: AfterHoursTargets | null,
  priority: SlaPriority,
  raisedInBusinessHours: boolean,
): { frt: FrtTarget; rt: number } {
  if (raisedInBusinessHours || !afterHours?.[priority]) return inHours;
  return afterHours[priority]!;
}
