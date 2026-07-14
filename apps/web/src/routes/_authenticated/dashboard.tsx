import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { MessageSquare, Ticket, ShieldCheck, AlertOctagon, Clock, Bot } from "lucide-react";
import { analyticsApi, slaRiskApi } from "@/lib/api";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { SlaSection } from "@/components/dashboard/sla-section";
import { TicketSection } from "@/components/dashboard/ticket-section";
import { WorkloadSection } from "@/components/dashboard/workload-section";
import { AiSection } from "@/components/dashboard/ai-section";
import { KbSection } from "@/components/dashboard/kb-section";
import { ExecutiveSection } from "@/components/dashboard/executive-section";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardPage,
});

function formatLastUpdated() {
  const now = new Date();
  const hh = now.getHours().toString().padStart(2, "0");
  const mm = now.getMinutes().toString().padStart(2, "0");
  const ampm = now.getHours() >= 12 ? "PM" : "AM";
  const dd = now.getDate().toString().padStart(2, "0");
  const mo = (now.getMonth() + 1).toString().padStart(2, "0");
  const yyyy = now.getFullYear();
  return `${hh}:${mm} ${ampm} · ${dd}/${mo}/${yyyy}`;
}

function DashboardPage() {
  const [days, setDays] = useState(30);
  const [asmId, setAsmId] = useState<string | undefined>();
  const [tier, setTier] = useState<string | undefined>();
  const [lastUpdated, setLastUpdated] = useState(() => formatLastUpdated());

  const { data: slaKpi, refetch: refetchSlaKpi } = useQuery({
    queryKey: ["analytics-sla-kpi", days],
    queryFn: () => analyticsApi.slaKpi({ days }),
  });
  const { data: ticketKpi, refetch: refetchTicketKpi } = useQuery({
    queryKey: ["analytics-ticket-kpi", days],
    queryFn: () => analyticsApi.ticketKpi({ days }),
  });
  const { data: aiOverview, refetch: refetchAi } = useQuery({
    queryKey: ["analytics-ai-overview", days],
    queryFn: () => analyticsApi.aiOverview({ days }),
  });
  const { data: riskCounts, refetch: refetchRisk } = useQuery({
    queryKey: ["sla-risk-counts"],
    queryFn: slaRiskApi.counts,
  });

  const handleRefresh = async () => {
    await Promise.all([refetchSlaKpi(), refetchTicketKpi(), refetchAi(), refetchRisk()]);
    setLastUpdated(formatLastUpdated());
  };

  const kpi = slaKpi as Record<string, Record<string, number>> | undefined;
  const tKpi = ticketKpi as Record<string, unknown> | undefined;
  const ai = aiOverview as Record<string, number> | undefined;
  const risk = riskCounts as Record<string, number> | undefined;

  const kpis = [
    {
      label: "Tổng cuộc hội thoại",
      value: (kpi?.totalConversations?.count ?? 0).toLocaleString(),
      changePct: kpi?.totalConversations?.changePct,
      icon: MessageSquare,
      iconColor: "text-blue-500",
    },
    {
      label: "Tổng ticket",
      value: Number(tKpi?.total ?? 0).toLocaleString(),
      changePct: undefined,
      icon: Ticket,
      iconColor: "text-violet-500",
    },
    {
      label: "SLA đạt",
      value:
        kpi?.slaComplianceRate?.pct != null
          ? `${kpi.slaComplianceRate.pct.toFixed(1)}%`
          : "—",
      changePct: kpi?.slaComplianceRate?.changePct,
      icon: ShieldCheck,
      iconColor: "text-emerald-500",
    },
    {
      label: "Ticket trễ SLA",
      value: (kpi?.slaBreached?.count ?? 0).toLocaleString(),
      changePct: kpi?.slaBreached?.changePct,
      icon: AlertOctagon,
      iconColor: "text-rose-500",
      invertDelta: true,
    },
    {
      label: "Ticket pending quá lâu",
      value: (risk?.pending_too_long ?? 0).toLocaleString(),
      changePct: undefined,
      icon: Clock,
      iconColor: "text-amber-500",
      invertDelta: true,
    },
    {
      label: "AI Response Rate",
      value: `${(ai?.aiResponseRate ?? ai?.aiSuccessRate ?? 0).toFixed(1)}%`,
      changePct: undefined,
      icon: Bot,
      iconColor: "text-cyan-500",
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <DashboardHeader
        days={days}
        setDays={setDays}
        asmId={asmId}
        setAsmId={setAsmId}
        tier={tier}
        setTier={setTier}
        lastUpdated={lastUpdated}
        onRefresh={handleRefresh}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <KpiCard
            key={k.label}
            label={k.label}
            value={k.value}
            changePct={k.changePct}
            icon={k.icon}
            iconColor={k.iconColor}
            invertDelta={k.invertDelta}
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SlaSection days={days} asmId={asmId} tier={tier} />
        <TicketSection days={days} />
        <WorkloadSection days={days} asmId={asmId} />
        <AiSection days={days} />
        <KbSection />
        <ExecutiveSection />
      </div>
    </div>
  );
}
