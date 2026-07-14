import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { num } from "@/lib/utils";

interface RiskRow {
  label: string;
  value: number;
  dotColor: string;
  badge: string;
}

interface SlaRiskPanelProps {
  riskCounts: Record<string, number> | undefined;
  pendingAging: { buckets: Record<string, number>; total: number } | undefined;
}

const DONUT_COLORS = ["#fca5a5", "#f87171", "#ef4444", "#dc2626"];

export function SlaRiskPanel({ riskCounts, pendingAging }: SlaRiskPanelProps) {
  const counts = riskCounts ?? {};

  // Keys match the /sla-risk/counts payload exactly: { on_track, at_risk, breached, pending_too_long }.
  const rows: RiskRow[] = [
    { label: "Đúng hạn", value: num(counts.on_track), dotColor: "bg-emerald-500", badge: "text-emerald-700 bg-emerald-100" },
    { label: "Sắp breach (<2h)", value: num(counts.at_risk), dotColor: "bg-orange-500", badge: "text-orange-700 bg-orange-100" },
    { label: "Đã breach SLA", value: num(counts.breached), dotColor: "bg-red-500", badge: "text-red-700 bg-red-100" },
    { label: "Pending > 3 ngày", value: num(counts.pending_too_long), dotColor: "bg-amber-500", badge: "text-amber-700 bg-amber-100" },
  ];

  const buckets = pendingAging?.buckets ?? {};
  const donutData = [
    { name: "12-24 giờ", value: num(buckets["12-24h"] ?? 0) },
    { name: "1-2 ngày", value: num(buckets["1-2d"] ?? 0) },
    { name: "2-3 ngày", value: num(buckets["2-3d"] ?? 0) },
    { name: ">3 ngày", value: num(buckets[">3d"] ?? 0) },
  ].filter((d) => d.value > 0);

  const totalPending = donutData.reduce((s, d) => s + d.value, 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">SLA Risk Hiện Tại</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${row.dotColor}`} />
                <span className="text-sm text-muted-foreground">{row.label}</span>
              </div>
              <span className={`inline-flex h-6 min-w-[28px] items-center justify-center rounded-full px-2 text-xs font-semibold ${row.badge}`}>
                {row.value}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Ticket Pending Quá Lâu</CardTitle>
        </CardHeader>
        <CardContent>
          {donutData.length === 0 ? (
            <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
              Không có dữ liệu
            </div>
          ) : (
            <div className="relative">
              <ResponsiveContainer width="100%" height={140}>
                <PieChart>
                  <Pie
                    data={donutData}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={60}
                    paddingAngle={3}
                    dataKey="value"
                    stroke="none"
                  >
                    {donutData.map((_, i) => (
                      <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-xl font-bold">{totalPending}</span>
                <span className="text-[10px] text-muted-foreground">tickets</span>
              </div>
            </div>
          )}
          <div className="mt-2 grid grid-cols-2 gap-1">
            {donutData.map((d, i) => (
              <div key={d.name} className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }} />
                {d.name}: {d.value}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
