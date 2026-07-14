import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { asmWorkloadApi, analyticsApi } from "@/lib/api";

interface WorkloadSectionProps {
  days: number;
  asmId?: string;
}

type AsmRow = {
  asmName?: string;
  name?: string;
  openCount?: number;
  inProgressCount?: number;
  totalActive?: number;
  total?: number;
};

export function WorkloadSection({ days, asmId }: WorkloadSectionProps) {
  const { data: balanceData = [] } = useQuery({
    queryKey: ["asm-workload-balance", asmId],
    queryFn: () => asmWorkloadApi.balance(asmId ? { asmId } : {}),
  });
  const { data: worstCustomers = [] } = useQuery({
    queryKey: ["analytics-top-worst-customers", days],
    queryFn: () => analyticsApi.topWorstCustomers({ days }),
  });
  const { data: hourly = [] } = useQuery({
    queryKey: ["analytics-hourly-volume", days],
    queryFn: () => analyticsApi.hourlyVolume({ days }),
  });

  const asmRows = (balanceData as AsmRow[]);
  const maxTotal = Math.max(...asmRows.map((r) => r.totalActive ?? r.total ?? 0), 1);

  const customerBars = (worstCustomers as Array<Record<string, unknown>>)
    .slice(0, 5)
    .map((c) => ({
      name: String(c.customerName ?? c.name ?? "Unknown").slice(0, 14),
      count: Number(c.totalTickets ?? c.total ?? c.breachedCount ?? 0),
    }));

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide">3. Workload Monitoring</CardTitle>
        <Link to="/tickets" className="text-xs text-blue-500 hover:underline">Xem chi tiết</Link>
      </CardHeader>
      <CardContent className="space-y-4 flex-1">
        {asmRows.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có dữ liệu workload.</p>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-4 text-xs text-muted-foreground font-medium border-b pb-1">
              <span>ASM</span>
              <span className="text-center">Open</span>
              <span className="text-center">In Prog.</span>
              <span className="text-center">Workload</span>
            </div>
            {asmRows.slice(0, 5).map((r, i) => {
              const total = r.totalActive ?? r.total ?? 0;
              const pct = Math.round((total / maxTotal) * 100);
              return (
                <div key={i} className="grid grid-cols-4 items-center gap-1 text-xs">
                  <span className="truncate font-medium" title={r.asmName ?? r.name ?? "—"}>
                    {String(r.asmName ?? r.name ?? "—").split(" ").slice(-1)[0]}
                  </span>
                  <span className="text-center text-muted-foreground">{r.openCount ?? 0}</span>
                  <span className="text-center text-muted-foreground">{r.inProgressCount ?? 0}</span>
                  <div className="flex items-center gap-1">
                    <Progress value={pct} className="h-1.5 flex-1" />
                    <span className="text-muted-foreground w-7 text-right">{pct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {customerBars.length > 0 && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Top khách hàng theo volume</p>
            <ResponsiveContainer width="100%" height={100}>
              <BarChart data={customerBars} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                <XAxis type="number" fontSize={9} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" fontSize={9} tickLine={false} axisLine={false} width={64} />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  {customerBars.map((_, i) => (
                    <Cell key={i} fill={`hsl(${210 + i * 20} 70% 55%)`} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {(hourly as Array<{hour: number; conversationCount: number}>).length > 0 && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Phân bổ theo giờ (hội thoại)</p>
            <ResponsiveContainer width="100%" height={80}>
              <BarChart data={hourly as Array<Record<string,unknown>>} margin={{ top: 0, right: 8, left: -28, bottom: 0 }}>
                <XAxis dataKey="hour" fontSize={8} tickLine={false} axisLine={false}
                       tickFormatter={(h: number) => h % 6 === 0 ? `${h}h` : ""} />
                <YAxis fontSize={8} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ fontSize: 10, borderRadius: 6 }}
                         formatter={(v: number) => [v, "Hội thoại"]}
                         labelFormatter={(h: number) => `${h}:00`} />
                <Bar dataKey="conversationCount" fill="hsl(210 70% 55%)" radius={[2,2,0,0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
