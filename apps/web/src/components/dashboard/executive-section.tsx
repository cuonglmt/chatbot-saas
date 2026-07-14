import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { slaRiskApi, schedulerApi, syncApi, asmWorkloadApi, healthApi } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

function HealthRow({ label, status, detail }: { label: string; status: "healthy" | "degraded"; detail?: string }) {
  const isHealthy = status === "healthy";
  return (
    <div className="flex items-center justify-between py-1.5 border-b last:border-0">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full shrink-0 ${isHealthy ? "bg-emerald-500" : "bg-amber-500"}`} />
        <span className="text-xs font-medium">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
        <Badge
          variant="outline"
          className={isHealthy
            ? "text-xs border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            : "text-xs border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"}
        >
          {isHealthy ? "Healthy" : "Degraded"}
        </Badge>
      </div>
    </div>
  );
}

export function ExecutiveSection() {
  const { data: riskCounts } = useQuery({
    queryKey: ["sla-risk-counts"],
    queryFn: slaRiskApi.counts,
  });
  const { data: scheduler } = useQuery({
    queryKey: ["scheduler-status"],
    queryFn: schedulerApi.status,
  });
  const { data: sync } = useQuery({
    queryKey: ["sync-status"],
    queryFn: syncApi.status,
  });
  const { data: health } = useQuery({
    queryKey: ["health"],
    queryFn: () => apiRequest<{ status: string; uptime: number }>("/api/v1/health", { auth: false }),
  });
  const { data: slaPerf = [] } = useQuery({
    queryKey: ["asm-sla-performance"],
    queryFn: () => asmWorkloadApi.slaPerformance(),
    staleTime: 5 * 60 * 1000,
  });
  const { data: healthDetail } = useQuery({
    queryKey: ["health-detail"],
    queryFn: healthApi.detail,
    staleTime: 30 * 1000,
  });

  const counts = riskCounts as Record<string, number> | undefined;
  const schedulerTs = (scheduler as unknown as Record<string, unknown>)?.ticketScheduler as Record<string, unknown> | undefined ?? scheduler as unknown as Record<string, unknown> | undefined;

  // Keys match /sla-risk/counts exactly: { on_track, at_risk, breached, pending_too_long }.
  const riskAlerts = [
    { label: "Vi phạm SLA", key: "breached", color: "text-rose-600" },
    { label: "Gần vi phạm (<2h)", key: "at_risk", color: "text-amber-600" },
    { label: "Pending quá lâu", key: "pending_too_long", color: "text-orange-600" },
    { label: "Đúng hạn", key: "on_track", color: "text-emerald-600" },
  ];

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide">6. Executive Overview</CardTitle>
        <Link to="/sla" className="text-xs text-blue-500 hover:underline">Xem chi tiết</Link>
      </CardHeader>
      <CardContent className="space-y-4 flex-1">
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">SLA Risk Alerts</p>
          <div className="grid grid-cols-2 gap-2">
            {riskAlerts.map((r) => (
              <div key={r.key} className="rounded-md bg-muted p-2 text-center">
                <div className={`text-xl font-bold ${r.color}`}>{counts?.[r.key] ?? 0}</div>
                <div className="text-xs text-muted-foreground leading-tight">{r.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">ASM cần chú ý hôm nay</p>
          <div className="space-y-1">
            {(slaPerf as Array<Record<string,unknown>>).slice(0, 3).map((a, i) => (
              <div key={i} className="flex items-center justify-between text-xs">
                <span className="truncate">{String(a.asmName ?? a.name ?? "—").split(" ").slice(-1)[0]}</span>
                <span className="text-rose-600 font-semibold">{Number(a.breachedCount ?? 0)} vi phạm</span>
              </div>
            ))}
            {(slaPerf as Array<Record<string,unknown>>).length === 0 && (
              <p className="text-xs text-muted-foreground">Chưa có dữ liệu.</p>
            )}
          </div>
        </div>

        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">System Health</p>
          <div>
            <HealthRow
              label="API Server"
              status={health?.status === "ok" || healthDetail ? "healthy" : "degraded"}
              detail={healthDetail ? `${Math.round(healthDetail.uptime / 60)}m uptime` : health ? `${Math.round((health.uptime ?? 0) / 60)}m uptime` : undefined}
            />
            <HealthRow
              label="Scheduler"
              status={schedulerTs?.enabled ? "healthy" : "degraded"}
              detail={schedulerTs?.enabled ? "Running" : "Disabled"}
            />
            <HealthRow
              label="Chatwoot Sync"
              status={sync ? "healthy" : "degraded"}
              detail={sync ? (sync.isRunning ? "Running" : "Idle") : "Unreachable"}
            />
            <HealthRow
              label="Database"
              status={healthDetail?.db?.ok !== false ? "healthy" : "degraded"}
              detail={healthDetail?.db?.latencyMs != null ? `${healthDetail.db.latencyMs}ms` : undefined}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
