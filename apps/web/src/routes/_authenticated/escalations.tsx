import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { escalationsApi } from "@/lib/api";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/escalations")({ component: EscalationsPage });

const REASON_LABELS: Record<string, string> = {
  sla_breach: "SLA Breach",
  pending_too_long: "Pending quá lâu",
  manual: "Thủ công",
  ai_low_confidence: "AI thấp confidence",
};

const REASON_COLORS: Record<string, string> = {
  sla_breach: "bg-red-100 text-red-800",
  pending_too_long: "bg-orange-100 text-orange-800",
  manual: "bg-blue-100 text-blue-800",
  ai_low_confidence: "bg-yellow-100 text-yellow-800",
};

function EscalationsPage() {
  const [reason, setReason] = useState<string>("");
  const qc = useQueryClient();

  const { data: statsData } = useQuery({ queryKey: ["escalations-stats"], queryFn: () => escalationsApi.stats() });
  const { data, isLoading } = useQuery({
    queryKey: ["escalations", { reason }],
    queryFn: () => escalationsApi.list({ reason: reason || undefined, pageSize: 50 }),
  });

  const resolveMut = useMutation({
    mutationFn: (id: string) => escalationsApi.resolve(id),
    onSuccess: () => { toast.success("Đã resolve"); qc.invalidateQueries({ queryKey: ["escalations"] }); },
  });

  const stats = statsData as any;
  const items = (data as any)?.data ?? [];

  return (
    <div className="space-y-4 p-4">
      <h1 className="text-2xl font-bold">Escalations</h1>

      <div className="grid grid-cols-4 gap-3">
        {[
          { label: "Tổng", value: stats?.total ?? 0, color: "text-foreground" },
          { label: "Đang active", value: stats?.active ?? 0, color: "text-red-600" },
          { label: "SLA Breach", value: stats?.byReason?.sla_breach ?? 0, color: "text-orange-600" },
          { label: "Pending lâu", value: stats?.byReason?.pending_too_long ?? 0, color: "text-amber-600" },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{s.label}</p>
              <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex gap-2">
        <Select value={reason} onValueChange={setReason}>
          <SelectTrigger className="w-48"><SelectValue placeholder="Tất cả lý do" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả</SelectItem>
            <SelectItem value="sla_breach">SLA Breach</SelectItem>
            <SelectItem value="pending_too_long">Pending quá lâu</SelectItem>
            <SelectItem value="manual">Thủ công</SelectItem>
            <SelectItem value="ai_low_confidence">AI thấp confidence</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        {isLoading ? (
          <p className="text-center text-muted-foreground py-8">Đang tải...</p>
        ) : items.length === 0 ? (
          <p className="text-center text-muted-foreground py-8">Không có escalation nào</p>
        ) : (
          items.map((e: any) => (
            <Card key={e.id}>
              <CardContent className="flex items-center justify-between p-3">
                <div className="flex items-center gap-3">
                  <AlertTriangle className={`h-4 w-4 ${e.resolvedAt ? "text-green-500" : "text-red-500"}`} />
                  <div>
                    <p className="text-sm font-medium">{e.ticket?.jiraIssueKey ?? "—"} · {e.ticket?.summary ?? ""}</p>
                    <p className="text-xs text-muted-foreground">
                      {e.escalatedByUser?.fullName ?? "Hệ thống"} · {new Date(e.escalatedAt).toLocaleString("vi")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className={REASON_COLORS[e.reason] || ""}>
                    {REASON_LABELS[e.reason] || e.reason}
                  </Badge>
                  {e.resolvedAt ? (
                    <Badge variant="outline" className="text-green-600"><CheckCircle2 className="mr-1 h-3 w-3" />Resolved</Badge>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => resolveMut.mutate(e.id)} disabled={resolveMut.isPending}>
                      Resolve
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
