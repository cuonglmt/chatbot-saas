import { MessageSquare, CheckCircle2, AlertTriangle, Zap, Clock, ArrowUpRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn, num } from "@/lib/utils";

function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0s";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return s > 0 ? `${m}m ${s}s` : `${m}m`;
  }
  if (seconds < 86400) {
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(seconds / 86400);
  const h = Math.round((seconds % 86400) / 3600);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

interface KpiItemProps {
  label: string;
  value: string | number;
  changePct?: number;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
  invertDelta?: boolean;
}

function KpiItem({ label, value, changePct, icon: Icon, iconBg, iconColor, invertDelta }: KpiItemProps) {
  const hasDelta = changePct !== undefined && changePct !== null && !isNaN(changePct);
  const isPositive = (changePct ?? 0) >= 0;
  const isGood = invertDelta ? !isPositive : isPositive;

  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-start justify-between">
          <div className="space-y-1 flex-1 min-w-0">
            <p className="text-xs text-muted-foreground truncate">{label}</p>
            <p className="text-2xl font-bold tracking-tight tabular-nums">{String(value)}</p>
            {hasDelta && (
              <span className={cn("inline-flex items-center text-xs font-medium", isGood ? "text-emerald-600" : "text-rose-600")}>
                {isPositive ? "+" : ""}{changePct?.toFixed(1)}%
              </span>
            )}
          </div>
          <div className={cn("ml-3 rounded-lg p-2", iconBg)}>
            <Icon className={cn("h-5 w-5", iconColor)} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface SlaKpiCardsProps {
  data: Record<string, unknown> | undefined;
}

export function SlaKpiCards({ data }: SlaKpiCardsProps) {
  const d = data ?? {};

  const totalConv = num((d.totalConversations as Record<string, unknown>)?.count ?? d.totalConversations);
  const totalPct = num((d.totalConversations as Record<string, unknown>)?.changePct);

  // pct is null when no ticket completed in-window → show "—", not a fabricated 0%.
  const compObj = d.slaComplianceRate as Record<string, unknown> | number | null | undefined;
  const compRateRaw = compObj && typeof compObj === "object" ? compObj.pct : compObj;
  const hasComp = compRateRaw != null;
  const compRate = num(compRateRaw);
  const compPct = num((d.slaComplianceRate as Record<string, unknown>)?.changePct);

  const breached = num((d.slaBreached as Record<string, unknown>)?.count ?? d.slaBreached);
  const breachedPct = num((d.slaBreached as Record<string, unknown>)?.changePct);

  const avgFrtSec = num((d.avgFrt as Record<string, unknown>)?.seconds ?? d.avgFrt);
  const avgFrtPct = num((d.avgFrt as Record<string, unknown>)?.changePct);

  const avgRtSec = num((d.avgRt as Record<string, unknown>)?.seconds ?? d.avgRt);
  const avgRtPct = num((d.avgRt as Record<string, unknown>)?.changePct);

  const escalated = num((d.escalated as Record<string, unknown>)?.count ?? d.escalated);
  const escalatedPct = num((d.escalated as Record<string, unknown>)?.changePct);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <KpiItem
        label="Tổng conversations"
        value={totalConv}
        changePct={totalPct}
        icon={MessageSquare}
        iconBg="bg-blue-500/10"
        iconColor="text-blue-500"
      />
      <KpiItem
        label="Tỷ lệ đúng SLA"
        value={hasComp ? `${compRate.toFixed(1)}%` : "—"}
        changePct={hasComp ? compPct : undefined}
        icon={CheckCircle2}
        iconBg="bg-emerald-500/10"
        iconColor="text-emerald-500"
      />
      <KpiItem
        label="Trễ SLA"
        value={breached}
        changePct={breachedPct}
        icon={AlertTriangle}
        iconBg="bg-red-500/10"
        iconColor="text-red-500"
        invertDelta
      />
      <KpiItem
        label="Avg First Response"
        value={avgFrtSec > 0 ? formatDuration(avgFrtSec) : "—"}
        changePct={avgFrtPct}
        icon={Zap}
        iconBg="bg-amber-500/10"
        iconColor="text-amber-500"
        invertDelta
      />
      <KpiItem
        label="Avg Resolution Time"
        value={avgRtSec > 0 ? formatDuration(avgRtSec) : "—"}
        changePct={avgRtPct}
        icon={Clock}
        iconBg="bg-violet-500/10"
        iconColor="text-violet-500"
        invertDelta
      />
      <KpiItem
        label="Escalated"
        value={escalated}
        changePct={escalatedPct}
        icon={ArrowUpRight}
        iconBg="bg-orange-500/10"
        iconColor="text-orange-500"
        invertDelta
      />
    </div>
  );
}
