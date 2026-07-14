import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Info, Download } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsApi, slaRiskApi } from "@/lib/api";
import { SlaKpiCards } from "@/components/sla/sla-kpi-cards";
import { ComplianceTrendChart } from "@/components/sla/compliance-trend-chart";
import { FrtModuleChart } from "@/components/sla/frt-module-chart";
import { SlaRiskPanel } from "@/components/sla/sla-risk-panel";
import { CustomerGroupTable } from "@/components/sla/customer-group-table";
import { AsmTable } from "@/components/sla/asm-table";
import { SlaHeatmap } from "@/components/sla/sla-heatmap";

export const Route = createFileRoute("/_authenticated/sla")({ component: SlaPage });

function SlaPage() {
  const [days, setDays] = useState(7);

  const { data: slaKpi, isLoading: kpiLoading } = useQuery({
    queryKey: ["sla-kpi", days],
    queryFn: () => analyticsApi.slaKpi({ days }),
  });
  const { data: trend = [] } = useQuery({
    queryKey: ["compliance-trend", days],
    queryFn: () => analyticsApi.complianceTrend({ days }),
  });
  const { data: byGroup = [] } = useQuery({
    queryKey: ["sla-by-group", days],
    queryFn: () => analyticsApi.byCustomerGroup({ days }),
  });
  const { data: byAsm = [] } = useQuery({
    queryKey: ["sla-by-asm", days],
    queryFn: () => analyticsApi.byAsm({ days }),
  });
  const { data: frtModules = [] } = useQuery({
    queryKey: ["frt-module", days],
    queryFn: () => analyticsApi.frtByModule({ days }),
  });
  const { data: riskCounts } = useQuery({
    queryKey: ["sla-risk-counts"],
    queryFn: () => slaRiskApi.counts(),
  });
  const { data: pendingAging } = useQuery({
    queryKey: ["pending-aging"],
    queryFn: () => slaRiskApi.pendingAging(),
  });
  const { data: heatmap } = useQuery({
    queryKey: ["sla-heatmap"],
    queryFn: () => analyticsApi.slaHeatmap(),
  });

  const dateRange = (() => {
    const end = new Date();
    const start = new Date(Date.now() - days * 86400000);
    const fmt = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
    return `${fmt(start)} - ${fmt(end)}`;
  })();

  return (
    <TooltipProvider>
      <div className="mx-auto max-w-7xl space-y-6 p-6">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">SLA Analytics</h1>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-4 w-4 text-muted-foreground cursor-help" />
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs max-w-xs">Theo dõi hiệu suất SLA, thời gian phản hồi và chất lượng xử lý trong toàn bộ hệ thống</p>
                </TooltipContent>
              </Tooltip>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              Theo dõi hiệu suất SLA, thời gian phản hồi &amp; chất lượng xử lý trong toàn bộ hệ thống
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground whitespace-nowrap">{dateRange}</span>
            <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
              <SelectTrigger className="h-9 w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">7 ngày</SelectItem>
                <SelectItem value="14">14 ngày</SelectItem>
                <SelectItem value="30">30 ngày</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" className="gap-1.5">
              <Download className="h-4 w-4" />
              Xuất báo cáo
            </Button>
          </div>
        </div>

        {/* KPI Cards */}
        {kpiLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
          </div>
        ) : (
          <SlaKpiCards data={slaKpi as Record<string, unknown>} />
        )}

        {/* Filter bar placeholder */}
        <div className="flex flex-wrap gap-2 items-center">
          {["Trạng thái SLA", "ASM", "Customer", "Module", "Ưu tiên", "Loại SLA"].map((label) => (
            <Select key={label}>
              <SelectTrigger className="h-8 w-auto min-w-[130px] text-xs">
                <SelectValue placeholder={label} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
              </SelectContent>
            </Select>
          ))}
        </div>

        {/* Charts row: trend + FRT charts + risk panel */}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-4">
            <ComplianceTrendChart data={trend} />
            <FrtModuleChart data={frtModules} title="First Response Time (Median) theo Module" />
          </div>
          <SlaRiskPanel riskCounts={riskCounts} pendingAging={pendingAging} />
        </div>

        {/* Tables row: customer group + ASM */}
        <div className="grid gap-4 lg:grid-cols-2">
          <CustomerGroupTable data={byGroup} />
          <AsmTable data={byAsm} />
        </div>

        {/* Heatmap */}
        <SlaHeatmap data={heatmap ?? []} />
      </div>
    </TooltipProvider>
  );
}
