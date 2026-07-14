import {
  Tag,
  Circle,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Users,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { TicketStats } from "@/lib/api-types";

interface StatCardProps {
  label: string;
  value: number;
  pct?: string;
  icon: React.ReactNode;
  iconBg: string;
  active?: boolean;
  onClick?: () => void;
}

function StatCard({ label, value, pct, icon, iconBg, active, onClick }: StatCardProps) {
  return (
    <Card
      role="button"
      tabIndex={0}
      className={`cursor-pointer transition-all hover:shadow-md ${active ? "ring-2 ring-primary" : ""}`}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick?.(); } }}
    >
      <CardContent className="flex items-center gap-3 p-4">
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${iconBg}`}>
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-2xl font-bold tabular-nums leading-tight">{value}</p>
          {pct && <p className="text-[11px] text-muted-foreground">{pct}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

interface TicketStatCardsProps {
  stats: TicketStats;
  activeFilter?: string;
  onFilterClick: (filter: string) => void;
}

export function TicketStatCards({ stats, activeFilter, onFilterClick }: TicketStatCardsProps) {
  const total = stats.total || 1;
  const pct = (v: number) => `${((v / total) * 100).toFixed(1)}%`;

  const cards = [
    {
      key: "all",
      label: "Tổng ticket",
      value: stats.total,
      pct: "100%",
      icon: <Tag className="h-5 w-5 text-slate-600" />,
      iconBg: "bg-slate-100 dark:bg-slate-800",
    },
    {
      key: "open",
      label: "To Do",
      value: stats.open,
      pct: pct(stats.open),
      icon: <Circle className="h-5 w-5 text-red-500" />,
      iconBg: "bg-red-50 dark:bg-red-950",
    },
    {
      key: "in progress",
      label: "In Progress",
      value: stats.inProgress,
      pct: pct(stats.inProgress),
      icon: <Loader2 className="h-5 w-5 text-amber-500" />,
      iconBg: "bg-amber-50 dark:bg-amber-950",
    },
    {
      key: "waiting",
      label: "On Hold",
      value: stats.waitingCustomer ?? 0,
      pct: pct(stats.waitingCustomer ?? 0),
      icon: <Users className="h-5 w-5 text-blue-500" />,
      iconBg: "bg-blue-50 dark:bg-blue-950",
    },
    {
      key: "sla_risk",
      label: "SLA Risk",
      value: stats.slaRisk ?? 0,
      pct: pct(stats.slaRisk ?? 0),
      icon: <AlertTriangle className="h-5 w-5 text-red-500" />,
      iconBg: "bg-red-50 dark:bg-red-950",
    },
    {
      key: "done",
      label: "Done",
      value: stats.completed,
      pct: pct(stats.completed),
      icon: <CheckCircle2 className="h-5 w-5 text-emerald-500" />,
      iconBg: "bg-emerald-50 dark:bg-emerald-950",
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-3 xl:grid-cols-6">
      {cards.map((c) => (
        <StatCard
          key={c.key}
          label={c.label}
          value={c.value}
          pct={c.pct}
          icon={c.icon}
          iconBg={c.iconBg}
          active={activeFilter === c.key}
          onClick={() => onFilterClick(c.key)}
        />
      ))}
    </div>
  );
}
