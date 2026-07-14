import type { ReactNode } from "react";

export interface TierConfig {
  label: string;
  color: string;
  bg: string;
  icon: ReactNode;
}

export const SLA_TARGETS: Record<string, string> = {
  strategic: "4 giờ",
  key: "8 giờ",
  medium: "24 giờ",
  small: "72 giờ",
};

export const AVATAR_COLORS = [
  "bg-blue-500", "bg-emerald-500", "bg-purple-500", "bg-amber-500",
  "bg-rose-500", "bg-cyan-500", "bg-indigo-500", "bg-teal-500",
];

export function getInitials(name: string): string {
  return name.split(/\s+/).map(w => w[0]).join("").toUpperCase().slice(0, 2);
}

export function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}
