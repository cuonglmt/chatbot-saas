import { useQuery } from "@tanstack/react-query";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { AlertTriangle, Clock, Bot } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { analyticsApi, slaRiskApi } from "@/lib/api";
import { num } from "@/lib/utils";

function formatCountdown(breachAt: string | null | undefined): string {
  if (!breachAt) return "";
  const remaining = new Date(breachAt).getTime() - Date.now();
  if (remaining <= 0) return "Trễ hạn";
  const h = Math.floor(remaining / 3600000);
  const m = Math.floor((remaining % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m còn lại` : `${m}m còn lại`;
}

const ISSUE_COLORS = ["#3b82f6", "#f59e0b", "#8b5cf6", "#ec4899", "#10b981"];

interface TicketSidebarProps {
  days: number;
}

export function TicketSidebar({ days }: TicketSidebarProps) {
  const { data: riskCountdowns } = useQuery({
    queryKey: ["sla-risk-countdowns", 5],
    queryFn: () => slaRiskApi.countdowns({ limit: "5" }),
    refetchInterval: 60000,
  });

  const { data: pendingAging } = useQuery({
    queryKey: ["sla-risk-pending-aging"],
    queryFn: slaRiskApi.pendingAging,
  });

  const { data: issueDistribution } = useQuery({
    queryKey: ["analytics-issue-distribution", days],
    queryFn: () => analyticsApi.issueDistribution({ days }),
  });

  const { data: aiOverview } = useQuery({
    queryKey: ["analytics-ai-overview", days],
    queryFn: () => analyticsApi.aiOverview({ days }),
  });

  const riskItems = (riskCountdowns ?? []).slice(0, 5);
  const buckets = pendingAging?.buckets ?? {};
  const ai = aiOverview as Record<string, unknown> | undefined;

  const agingRows = [
    { label: "> 3 ngày", key: ">3d", color: "text-red-600" },
    { label: "2 - 3 ngày", key: "2-3d", color: "text-orange-600" },
    { label: "1 - 2 ngày", key: "1-2d", color: "text-amber-600" },
    { label: "12 - 24 giờ", key: "12-24h", color: "text-blue-600" },
  ];

  const issueData = (issueDistribution ?? []).map((d, i) => ({
    name: d.category,
    value: d.count,
    pct: d.percentage,
    color: ISSUE_COLORS[i % ISSUE_COLORS.length],
  }));
  const totalIssues = issueData.reduce((s, d) => s + d.value, 0);

  return (
    <div className="space-y-4">
      {/* SLA Risk */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-semibold">
            <AlertTriangle className="mr-1.5 inline h-4 w-4 text-red-500" />
            SLA Risk ({riskItems.length})
          </CardTitle>
          <span className="text-xs text-primary cursor-pointer hover:underline">Xem tất cả</span>
        </CardHeader>
        <CardContent className="space-y-2">
          {riskItems.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">Không có SLA risk</p>
          ) : (
            riskItems.map((item: Record<string, unknown>) => (
              <div key={String(item.jiraIssueKey ?? item.id)} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono font-semibold text-primary shrink-0">{String(item.jiraIssueKey ?? "")}</span>
                  <span className="truncate text-muted-foreground">{String(item.customerName ?? "")}</span>
                </div>
                <span className="shrink-0 text-red-600 font-medium">
                  {formatCountdown(item.slaBreachAt as string)}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Pending Aging */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-semibold">
            <Clock className="mr-1.5 inline h-4 w-4 text-amber-500" />
            Ticket pending quá lâu
          </CardTitle>
          <span className="text-xs text-primary cursor-pointer hover:underline">Xem tất cả</span>
        </CardHeader>
        <CardContent className="space-y-2">
          {agingRows.map((row) => (
            <div key={row.key} className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">{row.label}</span>
              <span className={`font-semibold ${row.color}`}>
                {num(buckets[row.key])} ticket
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Quick Stats Donut */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Thống kê nhanh</CardTitle>
        </CardHeader>
        <CardContent>
          {issueData.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">Không có dữ liệu</p>
          ) : (
            <>
              <div className="relative">
                <ResponsiveContainer width="100%" height={140}>
                  <PieChart>
                    <Pie
                      data={issueData}
                      cx="50%"
                      cy="50%"
                      innerRadius={38}
                      outerRadius={58}
                      paddingAngle={3}
                      dataKey="value"
                      stroke="none"
                    >
                      {issueData.map((d, i) => (
                        <Cell key={i} fill={d.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, background: "var(--popover)", border: "1px solid var(--border)" }} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-xl font-bold">{totalIssues}</span>
                  <span className="text-[10px] text-muted-foreground">Tổng ticket</span>
                </div>
              </div>
              <div className="mt-2 space-y-1">
                {issueData.map((d) => (
                  <div key={d.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                      <span className="text-muted-foreground">{d.name}</span>
                    </div>
                    <span className="font-medium">{d.value} ({d.pct.toFixed(1)}%)</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* AI Overview */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-semibold">
            <Bot className="mr-1.5 inline h-4 w-4 text-purple-500" />
            AI Overview
          </CardTitle>
          <span className="text-xs text-primary cursor-pointer hover:underline">Xem chi tiết</span>
        </CardHeader>
        <CardContent className="space-y-2">
          {[
            { label: "AI handled", value: num(ai?.aiHandled), color: "text-emerald-600" },
            { label: "AI suggested", value: num(ai?.aiSuggested), color: "text-blue-600" },
            { label: "Escalated", value: num(ai?.escalated), color: "text-red-600" },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">{row.label}</span>
              <span className={`font-semibold ${row.color}`}>{row.value}</span>
            </div>
          ))}
          <div className="flex items-center justify-between text-xs pt-1 border-t">
            <span className="text-muted-foreground">AI confidence TB</span>
            <span className="font-semibold">{num(ai?.avgConfidence) > 0 ? `${Math.round(num(ai?.avgConfidence) * 100)}%` : "-"}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
