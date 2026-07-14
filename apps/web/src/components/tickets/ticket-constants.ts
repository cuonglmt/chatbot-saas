import type { ReactNode } from "react";

export const JIRA_DOMAIN = "https://gosmartlog.atlassian.net";

export const JIRA_PROJECTS = [
  { key: "AM", name: "ASM Management", system: "default", color: "bg-slate-500" },
  { key: "STMS", name: "Smartlog TMS", system: "STM", color: "bg-blue-500" },
  { key: "SWM", name: "Smartlog WMS", system: "SWM", color: "bg-emerald-500" },
  { key: "AAM", name: "Helix Management", system: "COS", color: "bg-orange-500" },
] as const;

export const SYSTEM_COLORS: Record<string, { label: string; color: string; bg: string }> = {
  COS: { label: "COS", color: "text-orange-700 dark:text-orange-400", bg: "bg-orange-500/10 border-orange-500/30" },
  STM: { label: "STM", color: "text-blue-700 dark:text-blue-400", bg: "bg-blue-500/10 border-blue-500/30" },
  SWM: { label: "SWM", color: "text-emerald-700 dark:text-emerald-400", bg: "bg-emerald-500/10 border-emerald-500/30" },
  default: { label: "General", color: "text-slate-600 dark:text-slate-400", bg: "bg-slate-500/10 border-slate-500/20" },
};

export interface PriorityConfig {
  value: string;
  label: string;
  labelVi: string;
  icon: ReactNode;
  color: string;
}

// Used in detail sheet (array form with English labels)
export const PRIORITY_LIST: PriorityConfig[] = [
  { value: "Highest", label: "Highest", labelVi: "Rất cao", icon: null, color: "text-red-600" },
  { value: "High", label: "High", labelVi: "Cao", icon: null, color: "text-orange-500" },
  { value: "Medium", label: "Medium", labelVi: "Trung bình", icon: null, color: "text-amber-500" },
  { value: "Low", label: "Low", labelVi: "Thấp", icon: null, color: "text-blue-500" },
  { value: "Lowest", label: "Lowest", labelVi: "Rất thấp", icon: null, color: "text-slate-400" },
];

export function cleanSummary(summary: string): string {
  return summary.replace(/^\[Chatwoot\]\s*/i, "").replace(/^\[[^\]]*\]\s*/, "");
}

export function detectSystemFromKey(key: string): string {
  if (key.startsWith("STMS-")) return "STM";
  if (key.startsWith("SWM-")) return "SWM";
  if (key.startsWith("AAM-")) return "COS";
  return "default";
}

export function detectProjectFromKey(key: string): string {
  if (key.startsWith("STMS-")) return "STMS";
  if (key.startsWith("SWM-")) return "SWM";
  if (key.startsWith("AAM-")) return "AAM";
  if (key.startsWith("AM-")) return "AM";
  return key.split("-")[0] || "AM";
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "\u2014";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "\u2014";
  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "Vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.round(h / 24)} ngày trước`;
}
