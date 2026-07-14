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
import { Button } from "@/components/ui/button";
import { Download, Loader2 } from "lucide-react";
import { analyticsApi, downloadCsv } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/reports")({
  component: ReportsPage,
});

function ReportsPage() {
  const [days, setDays] = useState(30);
  const [downloading, setDownloading] = useState<string | null>(null);

  const { data: ticketKpi } = useQuery({
    queryKey: ["analytics-ticket-kpi", days],
    queryFn: () => analyticsApi.ticketKpi({ days }),
  });
  const { data: slaKpi } = useQuery({
    queryKey: ["analytics-sla-kpi", days],
    queryFn: () => analyticsApi.slaKpi({ days }),
  });

  const tKpi = ticketKpi as Record<string, unknown> | undefined;
  const sKpi = slaKpi as Record<string, Record<string, number>> | undefined;

  const handleDownload = async (type: "tickets" | "sla") => {
    setDownloading(type);
    try {
      await downloadCsv(
        `/api/v1/analytics/export/${type}?days=${days}`,
        `${type}-report-${days}d.csv`,
      );
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Báo cáo & Xuất dữ liệu</h1>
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

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Báo cáo Ticket</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-md bg-muted p-3 text-center">
                <div className="text-xl font-bold">{Number(tKpi?.total ?? 0)}</div>
                <div className="text-xs text-muted-foreground">Tổng ticket</div>
              </div>
              <div className="rounded-md bg-muted p-3 text-center">
                <div className="text-xl font-bold text-amber-600">{typeof tKpi?.open === 'object' && tKpi.open !== null ? Number((tKpi.open as Record<string, number>).count ?? 0) : Number(tKpi?.open ?? 0)}</div>
                <div className="text-xs text-muted-foreground">Đang mở</div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Xuất danh sách ticket {days} ngày qua dạng CSV
            </p>
            <Button
              size="sm"
              onClick={() => handleDownload("tickets")}
              disabled={downloading === "tickets"}
            >
              {downloading === "tickets" ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-1 h-4 w-4" />
              )}
              Xuất Ticket CSV
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Báo cáo SLA</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-md bg-muted p-3 text-center">
                <div className="text-xl font-bold">
                  {sKpi?.slaComplianceRate?.pct != null
                    ? `${sKpi.slaComplianceRate.pct.toFixed(1)}%`
                    : "—"}
                </div>
                <div className="text-xs text-muted-foreground">Tuân thủ SLA</div>
              </div>
              <div className="rounded-md bg-muted p-3 text-center">
                <div className="text-xl font-bold text-rose-600">
                  {sKpi?.slaBreached?.count ?? 0}
                </div>
                <div className="text-xs text-muted-foreground">Vi phạm SLA</div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Xuất báo cáo tuân thủ SLA {days} ngày qua dạng CSV
            </p>
            <Button
              size="sm"
              onClick={() => handleDownload("sla")}
              disabled={downloading === "sla"}
            >
              {downloading === "sla" ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-1 h-4 w-4" />
              )}
              Xuất SLA CSV
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
