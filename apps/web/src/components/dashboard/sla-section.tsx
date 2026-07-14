import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Cell,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { analyticsApi } from "@/lib/api";

interface SlaSectionProps {
  days: number;
  asmId?: string;
  tier?: string;
}

function StatItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-muted p-2 text-center">
      <div className="text-base font-semibold">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

export function SlaSection({ days, asmId, tier }: SlaSectionProps) {
  const { data: slaKpi } = useQuery({
    queryKey: ["analytics-sla-kpi", days, asmId, tier],
    queryFn: () => analyticsApi.slaKpi({ days, asmId, tier }),
  });
  const { data: trend = [] } = useQuery({
    queryKey: ["analytics-compliance-trend", days, asmId, tier],
    queryFn: () => analyticsApi.complianceTrend({ days, asmId, tier }),
  });
  const { data: worstCustomers = [] } = useQuery({
    queryKey: ["analytics-top-worst-customers", days, asmId, tier],
    queryFn: () => analyticsApi.topWorstCustomers({ days, asmId, tier }),
  });

  const kpi = slaKpi as Record<string, Record<string, number>> | undefined;
  const frtAvg = kpi?.avgFrt?.seconds ?? 0;
  const responseAvg = kpi?.avgRt?.seconds ?? 0;
  const breachRate = kpi?.slaBreached?.count ?? 0;

  const fmt = (s: number) => s >= 3600 ? `${(s / 3600).toFixed(1)}h` : `${Math.round(s / 60)}m`;

  const trendData = trend.map((d) => ({
    date: d.date?.slice(5) ?? "",
    // null on days with no completed ticket → the line bridges across them (connectNulls)
    // instead of plotting a fake 0% dip.
    pct: d.compliancePct == null ? null : Math.round(d.compliancePct),
  }));

  const customerBars = (worstCustomers as Array<Record<string, unknown>>)
    .slice(0, 5)
    .map((c) => ({
      name: String(c.customerName ?? c.name ?? "Unknown").slice(0, 12),
      // topWorstCustomers returns `breached` (not breachedCount); never fall back to `total`
      // or the bars plot total tickets instead of breaches.
      breached: Number(c.breached ?? c.breachedCount ?? 0),
    }));

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide">1. SLA Dashboard</CardTitle>
        <Link to="/sla" className="text-xs text-blue-500 hover:underline">Xem chi tiết</Link>
      </CardHeader>
      <CardContent className="space-y-4 flex-1">
        <div className="grid grid-cols-2 gap-2">
          <StatItem label="FRT Avg" value={fmt(frtAvg)} />
          <StatItem label="Avg Response" value={fmt(responseAvg)} />
          <StatItem label="Vi phạm SLA" value={`${breachRate}`} />
        </div>

        {trendData.length > 0 && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Tuân thủ SLA {days} ngày (%)</p>
            <ResponsiveContainer width="100%" height={100}>
              <LineChart data={trendData} margin={{ top: 4, right: 8, left: -28, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="date" fontSize={9} tickLine={false} axisLine={false} />
                <YAxis domain={[0, 100]} fontSize={9} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                <Line type="monotone" dataKey="pct" stroke="var(--chart-1)" dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {customerBars.length > 0 && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Top 5 khách hàng vi phạm SLA</p>
            <ResponsiveContainer width="100%" height={90}>
              <BarChart data={customerBars} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                <XAxis type="number" fontSize={9} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" fontSize={9} tickLine={false} axisLine={false} width={64} />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                <Bar dataKey="breached" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  {customerBars.map((_, i) => (
                    <Cell key={i} fill={`hsl(${0 + i * 15} 72% 55%)`} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
