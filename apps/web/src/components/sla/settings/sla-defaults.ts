import type { SlaAlertConfig, SlaPolicy, SlaPriorityKey, SlaStateKey } from "@/lib/api-types";

// Mirrors apps/api/src/modules/sla-risk/alert-config.util.ts so the live preview matches
// exactly what the backend will compute. Defaults reproduce the legacy engine
// (at_risk ≤120 min remaining, every priority respects business hours); admins opt into
// percent thresholds / 24-7 per priority.
export const DEFAULT_ALERT_CONFIG: SlaAlertConfig = {
  thresholds: {
    critical: { mode: "minutes", warnAt: 120 },
    high: { mode: "minutes", warnAt: 120 },
    medium: { mode: "minutes", warnAt: 120 },
    low: { mode: "minutes", warnAt: 120 },
  },
  states: {
    on_track: { label: "Đúng hạn", color: "#22c55e" },
    at_risk: { label: "Sắp vi phạm", color: "#f59e0b" },
    breached: { label: "Đã vi phạm", color: "#ef4444" },
  },
  notifyOn: ["at_risk", "breached"],
  channels: { inApp: true, email: false, slack: false },
  count247: [],
};

// After-hours target set (contract Bảng 2 defaults): Urgent RT 16h, Normal/Low FRT
// "Trong ngày tiếp theo". Mirrors apps/api/src/modules/sla-risk/after-hours.util.ts.
export type AfterHoursTargets = Record<
  SlaPriorityKey,
  { frt: number | "next_business_day"; rt: number }
>;

export const DEFAULT_AFTER_HOURS: AfterHoursTargets = {
  critical: { frt: 5, rt: 240 },
  high: { frt: 15, rt: 960 },
  medium: { frt: "next_business_day", rt: 2160 },
  low: { frt: "next_business_day", rt: 28800 },
};

/** Stored (possibly partial/empty) afterHoursTargets → editable draft + enabled flag. */
export function resolveAfterHours(raw: SlaPolicy["afterHoursTargets"]): {
  enabled: boolean;
  targets: AfterHoursTargets;
} {
  const obj = raw ?? {};
  const enabled = PRIORITY_KEYS.some((k) => obj[k]);
  return {
    enabled,
    targets: {
      critical: obj.critical ?? DEFAULT_AFTER_HOURS.critical,
      high: obj.high ?? DEFAULT_AFTER_HOURS.high,
      medium: obj.medium ?? DEFAULT_AFTER_HOURS.medium,
      low: obj.low ?? DEFAULT_AFTER_HOURS.low,
    },
  };
}

const PRIORITY_KEYS: SlaPriorityKey[] = ["critical", "high", "medium", "low"];

export const PRIORITIES: { key: SlaPriorityKey; label: string; dot: string }[] = [
  { key: "critical", label: "Critical · Rất khẩn", dot: "#ef4444" },
  { key: "high", label: "High · Khẩn cấp", dot: "#f59e0b" },
  { key: "medium", label: "Medium · Bình thường", dot: "#eab308" },
  { key: "low", label: "Low · Thấp", dot: "#22c55e" },
];

export const STATE_ORDER: SlaStateKey[] = ["on_track", "at_risk", "breached"];

export const WEEKDAYS: { key: string; label: string }[] = [
  { key: "monday", label: "Thứ 2" },
  { key: "tuesday", label: "Thứ 3" },
  { key: "wednesday", label: "Thứ 4" },
  { key: "thursday", label: "Thứ 5" },
  { key: "friday", label: "Thứ 6" },
  { key: "saturday", label: "Thứ 7" },
  { key: "sunday", label: "Chủ nhật" },
];

/** Deep-merge a stored (possibly partial) alertConfig over the defaults. */
export function resolveAlertConfig(raw: SlaPolicy["alertConfig"]): SlaAlertConfig {
  const obj = (raw ?? {}) as Partial<SlaAlertConfig>;
  const d = DEFAULT_ALERT_CONFIG;
  return {
    thresholds: {
      critical: { ...d.thresholds.critical, ...obj.thresholds?.critical },
      high: { ...d.thresholds.high, ...obj.thresholds?.high },
      medium: { ...d.thresholds.medium, ...obj.thresholds?.medium },
      low: { ...d.thresholds.low, ...obj.thresholds?.low },
    },
    states: {
      on_track: { ...d.states.on_track, ...obj.states?.on_track },
      at_risk: { ...d.states.at_risk, ...obj.states?.at_risk },
      breached: { ...d.states.breached, ...obj.states?.breached },
    },
    notifyOn: obj.notifyOn ?? [...d.notifyOn],
    channels: { ...d.channels, ...obj.channels },
    count247: obj.count247 ?? [...d.count247],
  };
}

export const RT_FIELD: Record<SlaPriorityKey, keyof SlaPolicy> = {
  critical: "rtCritical",
  high: "rtHigh",
  medium: "rtMedium",
  low: "rtLow",
};

export const FRT_FIELD: Record<SlaPriorityKey, keyof SlaPolicy> = {
  critical: "frtCritical",
  high: "frtHigh",
  medium: "frtMedium",
  low: "frtLow",
};

/** Client mirror of SlaRiskService.resolveState — used by the live preview. */
export function resolveState(
  minutesRemaining: number,
  rtBudget: number,
  threshold: { mode: "percent" | "minutes"; warnAt: number },
): SlaStateKey {
  if (minutesRemaining < 0) return "breached";
  const warn =
    threshold.mode === "percent" ? rtBudget * (1 - threshold.warnAt / 100) : threshold.warnAt;
  return minutesRemaining <= warn ? "at_risk" : "on_track";
}

export function formatMinutes(mins: number): string {
  if (mins < 0) {
    return `quá hạn ${formatMinutes(-mins)}`;
  }
  if (mins < 60) return `${Math.round(mins)} phút`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  if (h < 24) return m ? `${h}h${m}′` : `${h} giờ`;
  const d = Math.floor(h / 24);
  return `${d} ngày ${h % 24}h`;
}
