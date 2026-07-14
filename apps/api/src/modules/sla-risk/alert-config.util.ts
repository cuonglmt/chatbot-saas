/**
 * SLA Alert Config — customizable, per-priority alert thresholds + state presentation.
 *
 * Stored on SlaPolicy.alertConfig (JSON). Pure parsing/normalization here, mirroring
 * the defensive style of parseBusinessHoursConfig: any malformed/missing field falls
 * back to a sane default so an org without explicit config behaves exactly like before
 * (low priority "at_risk" when ≤120 minutes remaining).
 */

export type SlaPriority = 'critical' | 'high' | 'medium' | 'low';
export type SlaState = 'on_track' | 'at_risk' | 'breached';
export type ThresholdMode = 'percent' | 'minutes';

export interface PriorityThreshold {
  /** 'percent' → warn when ≥ warnAt% of the RT budget is consumed.
   *  'minutes' → warn when ≤ warnAt minutes remain. */
  mode: ThresholdMode;
  warnAt: number;
}

export interface StateStyle {
  label: string;
  color: string; // hex
}

export interface ResolvedAlertConfig {
  thresholds: Record<SlaPriority, PriorityThreshold>;
  states: Record<SlaState, StateStyle>;
  /** Which states trigger a notification. */
  notifyOn: SlaState[];
  channels: { inApp: boolean; email: boolean; slack: boolean };
  /** Priorities measured 24/7 (wall-clock) instead of business minutes — e.g. critical. */
  count247: SlaPriority[];
}

const PRIORITIES: SlaPriority[] = ['critical', 'high', 'medium', 'low'];
const STATES: SlaState[] = ['on_track', 'at_risk', 'breached'];

// Defaults reproduce the legacy engine EXACTLY ("at_risk when ≤120 minutes remain",
// for every priority) so an org that never configured alerts sees identical behaviour
// after this change. Admins opt into percent-of-budget thresholds (e.g. critical 50%)
// per priority via the SLA settings UI.
export const DEFAULT_THRESHOLDS: Record<SlaPriority, PriorityThreshold> = {
  critical: { mode: 'minutes', warnAt: 120 },
  high: { mode: 'minutes', warnAt: 120 },
  medium: { mode: 'minutes', warnAt: 120 },
  low: { mode: 'minutes', warnAt: 120 },
};

export const DEFAULT_STATES: Record<SlaState, StateStyle> = {
  on_track: { label: 'Đúng hạn', color: '#22c55e' },
  at_risk: { label: 'Sắp vi phạm', color: '#f59e0b' },
  breached: { label: 'Đã vi phạm', color: '#ef4444' },
};

export const DEFAULT_ALERT_CONFIG: ResolvedAlertConfig = {
  thresholds: DEFAULT_THRESHOLDS,
  states: DEFAULT_STATES,
  notifyOn: ['at_risk', 'breached'],
  channels: { inApp: true, email: false, slack: false },
  // Empty by default: every priority respects business hours (legacy behaviour).
  // Admins opt critical (etc.) into 24/7 measurement via the SLA settings UI.
  count247: [],
};

function clampWarnAt(mode: ThresholdMode, value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : NaN;
  if (Number.isNaN(n)) return mode === 'percent' ? 75 : 120;
  if (mode === 'percent') return Math.min(99, Math.max(1, Math.round(n)));
  return Math.max(1, Math.round(n)); // minutes
}

function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v);
}

/**
 * Normalize a raw alertConfig JSON into a fully-populated ResolvedAlertConfig.
 * Always returns a complete object; never throws.
 */
export function parseAlertConfig(raw: unknown): ResolvedAlertConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};

  // Thresholds
  const thresholds = {} as Record<SlaPriority, PriorityThreshold>;
  for (const p of PRIORITIES) {
    const t = obj.thresholds?.[p];
    const mode: ThresholdMode = t?.mode === 'minutes' ? 'minutes' : t?.mode === 'percent' ? 'percent' : DEFAULT_THRESHOLDS[p].mode;
    thresholds[p] = t
      ? { mode, warnAt: clampWarnAt(mode, t.warnAt) }
      : { ...DEFAULT_THRESHOLDS[p] };
  }

  // States (label + color)
  const states = {} as Record<SlaState, StateStyle>;
  for (const s of STATES) {
    const st = obj.states?.[s];
    states[s] = {
      label: typeof st?.label === 'string' && st.label.trim() ? st.label.trim() : DEFAULT_STATES[s].label,
      color: isHexColor(st?.color) ? st.color : DEFAULT_STATES[s].color,
    };
  }

  // notifyOn
  const notifyOn = Array.isArray(obj.notifyOn)
    ? (obj.notifyOn.filter((s: unknown): s is SlaState => STATES.includes(s as SlaState)) as SlaState[])
    : [...DEFAULT_ALERT_CONFIG.notifyOn];

  // channels
  const channels = {
    inApp: obj.channels?.inApp !== false, // default true
    email: obj.channels?.email === true,
    slack: obj.channels?.slack === true,
  };

  // count247
  const count247 = Array.isArray(obj.count247)
    ? (obj.count247.filter((p: unknown): p is SlaPriority => PRIORITIES.includes(p as SlaPriority)) as SlaPriority[])
    : [...DEFAULT_ALERT_CONFIG.count247];

  return { thresholds, states, notifyOn, channels, count247 };
}

/**
 * Validate a partial alertConfig coming from an API request. Throws a human-readable
 * message on invalid input (used by SlaPoliciesService before persisting).
 */
export function validateAlertConfig(raw: unknown): void {
  if (raw == null) return;
  if (typeof raw !== 'object') throw new Error('alertConfig must be an object');
  const obj = raw as Record<string, any>;

  if (obj.thresholds) {
    for (const p of PRIORITIES) {
      const t = obj.thresholds[p];
      if (!t) continue;
      if (t.mode && t.mode !== 'percent' && t.mode !== 'minutes') {
        throw new Error(`alertConfig.thresholds.${p}.mode must be 'percent' or 'minutes'`);
      }
      if (t.warnAt != null) {
        if (typeof t.warnAt !== 'number' || !Number.isFinite(t.warnAt)) {
          throw new Error(`alertConfig.thresholds.${p}.warnAt must be a number`);
        }
        if (t.mode === 'percent' && (t.warnAt < 1 || t.warnAt > 99)) {
          throw new Error(`alertConfig.thresholds.${p}.warnAt (percent) must be between 1 and 99`);
        }
        if (t.mode === 'minutes' && t.warnAt < 1) {
          throw new Error(`alertConfig.thresholds.${p}.warnAt (minutes) must be ≥ 1`);
        }
      }
    }
  }

  if (obj.states) {
    for (const s of STATES) {
      const st = obj.states[s];
      if (st?.color != null && !isHexColor(st.color)) {
        throw new Error(`alertConfig.states.${s}.color must be a hex color`);
      }
    }
  }

  if (obj.notifyOn != null) {
    if (!Array.isArray(obj.notifyOn) || obj.notifyOn.some((s: unknown) => !STATES.includes(s as SlaState))) {
      throw new Error(`alertConfig.notifyOn must be an array of: ${STATES.join(', ')}`);
    }
  }

  if (obj.count247 != null) {
    if (
      !Array.isArray(obj.count247) ||
      obj.count247.some((p: unknown) => !PRIORITIES.includes(p as SlaPriority))
    ) {
      throw new Error(`alertConfig.count247 must be an array of: ${PRIORITIES.join(', ')}`);
    }
  }

  if (obj.channels != null) {
    if (typeof obj.channels !== 'object') {
      throw new Error('alertConfig.channels must be an object');
    }
    for (const k of ['inApp', 'email', 'slack'] as const) {
      if (obj.channels[k] != null && typeof obj.channels[k] !== 'boolean') {
        throw new Error(`alertConfig.channels.${k} must be a boolean`);
      }
    }
  }
}
