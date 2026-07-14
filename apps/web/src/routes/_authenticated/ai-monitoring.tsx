import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { analyticsApi } from "@/lib/api";
import { Bot, Brain, CheckCircle, AlertTriangle, UserRound } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { AiTrendChart } from "@/components/dashboard/ai-trend-chart";

export const Route = createFileRoute("/_authenticated/ai-monitoring")({
  component: AiMonitoringPage,
});

function ProviderTable({ providers }: { providers: Array<Record<string, unknown>> }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Thống kê Provider</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-muted-foreground">
                <th className="py-2 text-left font-medium">Provider</th>
                <th className="py-2 text-right font-medium">Calls</th>
                <th className="py-2 text-right font-medium">Avg Latency</th>
                <th className="py-2 text-right font-medium">Success Rate</th>
              </tr>
            </thead>
            <tbody>
              {providers.map((p, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="py-2 font-medium">{String(p.provider ?? "")}</td>
                  <td className="py-2 text-right">{Number(p.calls ?? 0)}</td>
                  <td className="py-2 text-right">{Number(p.avgLatencyMs ?? 0)}ms</td>
                  <td className="py-2 text-right">{Number(p.successRate ?? 0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function AiMonitoringPage() {
  const [days, setDays] = useState(7);

  const { data: aiOverview } = useQuery({
    queryKey: ["analytics-ai-overview", days],
    queryFn: () => analyticsApi.aiOverview({ days }),
  });
  const { data: confidenceDist = [] } = useQuery({
    queryKey: ["ai-confidence-dist", days],
    queryFn: () => analyticsApi.aiConfidenceDist({ days }),
  });
  const { data: providerStats = [] } = useQuery({
    queryKey: ["ai-provider-stats", days],
    queryFn: () => analyticsApi.aiProviderStats({ days }),
  });

  const ai = aiOverview as Record<string, number | undefined> | undefined;

  const kpis = [
    {
      label: "AI Response Rate",
      value: `${(ai?.aiSuccessRate ?? 0).toFixed(1)}%`,
      icon: Bot,
      color: "text-cyan-500",
    },
    {
      label: "AI Confidence Avg",
      value: `${(ai?.aiConfidenceAvg ?? 0).toFixed(0)}%`,
      icon: Brain,
      color: "text-violet-500",
    },
    {
      label: "Tự động xử lý",
      value: String(ai?.autoResolved ?? 0),
      icon: CheckCircle,
      color: "text-emerald-500",
    },
    {
      label: "Escalations",
      value: String(ai?.escalated ?? 0),
      icon: AlertTriangle,
      color: "text-rose-500",
    },
    {
      label: "Human Takeover",
      value: String(
        ai?.humanTakeoverCount ??
          (ai?.conversations != null
            ? Math.max(0, (ai.conversations ?? 0) - (ai.aiHandled ?? 0))
            : 0),
      ),
      icon: UserRound,
      color: "text-amber-500",
    },
  ];

  const providers = providerStats as Array<Record<string, unknown>>;
  const confDist = confidenceDist as Array<{ range: string; count: number }>;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Giám sát AI Engine</h1>
        <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
          <SelectTrigger className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[7, 14, 30, 90].map((d) => (
              <SelectItem key={d} value={String(d)}>
                {d} ngày
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="flex items-center gap-3 p-4">
              <k.icon className={`h-8 w-8 ${k.color}`} />
              <div>
                <div className="text-lg font-bold">{k.value}</div>
                <div className="text-xs text-muted-foreground">{k.label}</div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Xu hướng AI vs ASM</CardTitle>
          </CardHeader>
          <CardContent>
            <AiTrendChart days={days} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Phân bổ độ tin cậy AI</CardTitle>
          </CardHeader>
          <CardContent>
            {confDist.length > 0 ? (
              <ResponsiveContainer width="100%" height={140}>
                <BarChart data={confDist} margin={{ top: 4, right: 8, left: -28, bottom: 0 }}>
                  <XAxis dataKey="range" fontSize={9} tickLine={false} axisLine={false} />
                  <YAxis fontSize={9} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                  <Bar
                    dataKey="count"
                    fill="hsl(270 70% 55%)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Chưa có dữ liệu confidence
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {providers.length > 0 && <ProviderTable providers={providers} />}
    </div>
  );
}
