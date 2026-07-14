import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { asmWorkloadApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/workload")({ component: WorkloadPage });

function WorkloadPage() {
  const [days, setDays] = useState("7");

  const { data: balance, isLoading: loadingBalance } = useQuery({
    // Honor the period dropdown (backend filters balance by timeRaised) — was always all-time.
    queryKey: ["workload-balance", days],
    queryFn: () =>
      asmWorkloadApi.balance({ from: new Date(Date.now() - +days * 86400000).toISOString() }),
  });

  const { data: slaPerf, isLoading: loadingSla } = useQuery({
    queryKey: ["workload-sla", days],
    queryFn: () => asmWorkloadApi.slaPerformance({ from: new Date(Date.now() - +days * 86400000).toISOString() }),
  });

  const balanceItems = (balance ?? []) as any[];
  const slaItems = (slaPerf ?? []) as any[];

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Workload Monitoring</h1>
          <p className="text-sm text-muted-foreground">Theo dõi khối lượng công việc theo ASM</p>
        </div>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7">7 ngày qua</SelectItem>
            <SelectItem value="14">14 ngày qua</SelectItem>
            <SelectItem value="30">30 ngày qua</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Ticket theo ASM</CardTitle></CardHeader>
          <CardContent>
            {loadingBalance ? <p className="text-muted-foreground">Đang tải...</p> : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground text-xs">
                    <th className="pb-2">ASM</th>
                    <th className="pb-2 text-center">Open</th>
                    <th className="pb-2 text-center">In Progress</th>
                    <th className="pb-2 text-center">Tổng</th>
                    <th className="pb-2 w-32">Workload</th>
                  </tr>
                </thead>
                <tbody>
                  {balanceItems.map((a: any) => {
                    const pct = a.totalTickets > 0 ? Math.min(100, Math.round(((a.openTickets + a.inProgressTickets) / Math.max(a.totalTickets, 1)) * 100)) : 0;
                    return (
                      <tr key={a.asmId} className="border-b">
                        <td className="py-2 font-medium">{a.asmName}</td>
                        <td className="py-2 text-center">{a.openTickets}</td>
                        <td className="py-2 text-center">{a.inProgressTickets}</td>
                        <td className="py-2 text-center font-semibold">{a.totalTickets}</td>
                        <td className="py-2">
                          <div className="flex items-center gap-2">
                            <Progress value={pct} className="h-2 flex-1" />
                            <span className="text-xs w-8">{pct}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">SLA Performance</CardTitle></CardHeader>
          <CardContent>
            {loadingSla ? <p className="text-muted-foreground">Đang tải...</p> : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground text-xs">
                    <th className="pb-2">ASM</th>
                    <th className="pb-2 text-center">Tickets</th>
                    <th className="pb-2 text-center">SLA đạt</th>
                    <th className="pb-2 text-center">Trễ</th>
                    <th className="pb-2 text-center">Escalated</th>
                  </tr>
                </thead>
                <tbody>
                  {slaItems.map((a: any) => (
                    <tr key={a.asmId} className="border-b">
                      <td className="py-2 font-medium">{a.asmName}</td>
                      <td className="py-2 text-center">{a.totalTickets}</td>
                      <td className="py-2 text-center">
                        <Badge
                          variant={
                            a.slaComplianceRate == null
                              ? "outline"
                              : a.slaComplianceRate >= 90
                                ? "default"
                                : a.slaComplianceRate >= 80
                                  ? "secondary"
                                  : "destructive"
                          }
                        >
                          {a.slaComplianceRate == null ? "—" : `${a.slaComplianceRate}%`}
                        </Badge>
                      </td>
                      <td className="py-2 text-center text-red-600">{a.breachedCount}</td>
                      <td className="py-2 text-center">{a.escalatedCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
