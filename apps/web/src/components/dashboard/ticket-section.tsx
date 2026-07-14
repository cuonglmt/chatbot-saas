import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { analyticsApi, slaRiskApi } from "@/lib/api";

interface TicketSectionProps {
  days: number;
}

const STATUS_COLORS = ["#3b82f6", "#f59e0b", "#8b5cf6", "#ec4899", "#10b981"];
const PRIORITY_COLORS = ["#ef4444", "#f59e0b", "#10b981"];

export function TicketSection({ days }: TicketSectionProps) {
  const { data: ticketKpi } = useQuery({
    queryKey: ["analytics-ticket-kpi", days],
    queryFn: () => analyticsApi.ticketKpi({ days }),
  });
  const { data: pendingAging } = useQuery({
    queryKey: ["sla-risk-pending-aging"],
    queryFn: slaRiskApi.pendingAging,
  });
  const { data: recurring = [] } = useQuery({
    queryKey: ["analytics-recurring-tickets", days],
    queryFn: () => analyticsApi.recurringTickets({ days }),
  });

  const kpi = ticketKpi as Record<string, unknown> | undefined;
  const n = (key: string) => {
    const v = kpi?.[key];
    if (typeof v === 'number') return v;
    if (v && typeof v === 'object' && 'count' in v) return Number((v as Record<string, number>).count ?? 0);
    return 0;
  };

  const statusData = [
    { name: "Open", value: n('open') },
    { name: "In Progress", value: n('inProgress') },
    { name: "Chờ KH", value: n('waitingCustomer') },
    { name: "Escalated", value: n('escalated') },
    { name: "Done", value: n('done') },
  ].filter((d) => d.value > 0);

  const priorityData = [
    { name: "SLA Risk", value: n('slaRisk') },
  ].filter((d) => d.value > 0);

  const buckets = pendingAging?.buckets ?? {};
  // Keys must match the pending-aging payload buckets: 12-24h · 1-2d · 2-3d · >3d (+ fresh).
  const agingRows = [
    { label: "12-24 giờ", key: "12-24h", variant: "outline" as const },
    { label: "1-2 ngày", key: "1-2d", variant: "outline" as const },
    { label: "2-3 ngày", key: "2-3d", variant: "destructive" as const },
    { label: "> 3 ngày", key: ">3d", variant: "destructive" as const },
  ];

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide">2. Ticket Management</CardTitle>
        <Link to="/tickets" className="text-xs text-blue-500 hover:underline">Xem chi tiết</Link>
      </CardHeader>
      <CardContent className="space-y-4 flex-1">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="mb-1 text-xs text-muted-foreground text-center">Theo trạng thái</p>
            <ResponsiveContainer width="100%" height={120}>
              <PieChart>
                <Pie data={statusData} cx="50%" cy="50%" innerRadius={28} outerRadius={48} paddingAngle={2} dataKey="value" isAnimationActive={false}>
                  {statusData.map((_, i) => <Cell key={i} fill={STATUS_COLORS[i % STATUS_COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                <Legend iconSize={8} wrapperStyle={{ fontSize: 9 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground text-center">Theo độ ưu tiên</p>
            <ResponsiveContainer width="100%" height={120}>
              <PieChart>
                <Pie data={priorityData} cx="50%" cy="50%" innerRadius={28} outerRadius={48} paddingAngle={2} dataKey="value" isAnimationActive={false}>
                  {priorityData.map((_, i) => <Cell key={i} fill={PRIORITY_COLORS[i % PRIORITY_COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                <Legend iconSize={8} wrapperStyle={{ fontSize: 9 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Ticket pending quá lâu</p>
          <div className="space-y-1">
            {agingRows.map((row) => (
              <div key={row.key} className="flex items-center justify-between">
                <span className="text-xs">{row.label}</span>
                <Badge variant={row.variant} className="text-xs">
                  {(buckets as Record<string, number>)[row.key] ?? 0} tickets
                </Badge>
              </div>
            ))}
          </div>
        </div>

        {(recurring as Array<Record<string,unknown>>).length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">Ticket lặp lại (top 5)</p>
            <div className="space-y-1">
              {(recurring as Array<Record<string,unknown>>).slice(0, 5).map((r, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <span className="truncate flex-1" title={String(r.customerName ?? "")}>{String(r.customerName ?? "—").slice(0, 16)}</span>
                  <span className="text-muted-foreground shrink-0 ml-1">{String(r.issueCategory ?? "—").slice(0, 12)}</span>
                  <span className="font-semibold shrink-0 ml-2 text-amber-600">{Number(r.count ?? 0)}x</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
