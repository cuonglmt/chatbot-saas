import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ClipboardCheck,
  Check,
  Wrench,
  X,
  Loader2,
  RefreshCw,
  MessageSquareText,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api-client";

export const Route = createFileRoute("/_authenticated/ai-draft-review")({
  component: AiDraftReviewPage,
});

interface DraftItem {
  traceId: string;
  ts: string;
  chatwootConversationId: number | null;
  inboxId: number | null;
  customerName: string;
  deliveryAction: string;
  deliveryReason: string | null;
  confidence: number;
  customerMessages: string[];
  draft: string;
}

interface BandRow {
  band: string;
  dung: number;
  suaNhe: number;
  sai: number;
  total: number;
}

interface StatsResponse {
  bucket: string;
  periods: Array<{ period: string; bands: BandRow[] }>;
  totals: { dung: number; suaNhe: number; sai: number; total: number };
}

const GRADE_BUTTONS: Array<{
  grade: "dung" | "sua_nhe" | "sai";
  label: string;
  icon: typeof Check;
  variant: "default" | "outline";
}> = [
  { grade: "dung", label: "Đúng", icon: Check, variant: "default" },
  { grade: "sua_nhe", label: "Sửa nhẹ", icon: Wrench, variant: "outline" },
  { grade: "sai", label: "Sai", icon: X, variant: "outline" },
];

const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : "—");

function AiDraftReviewPage() {
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  const load = async () => {
    setLoading(true);
    try {
      const [d, s] = await Promise.all([
        apiRequest<{ drafts: DraftItem[]; total: number }>(
          "/api/v1/orchestrator/drafts?limit=50&days=7",
        ),
        apiRequest<StatsResponse>("/api/v1/orchestrator/drafts/stats?days=30&bucket=week"),
      ]);
      setDrafts(d.drafts);
      setStats(s);
      setError(null);
    } catch (e: any) {
      setError(e?.message || "Không tải được danh sách");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const grade = async (item: DraftItem, g: "dung" | "sua_nhe" | "sai") => {
    setBusy((b) => ({ ...b, [item.traceId]: true }));
    try {
      await apiRequest(`/api/v1/orchestrator/drafts/${item.traceId}/review`, {
        method: "POST",
        body: { grade: g },
      });
      setDrafts((list) => list.filter((x) => x.traceId !== item.traceId));
    } catch (e: any) {
      setError(e?.message || "Chấm điểm thất bại");
    } finally {
      setBusy((b) => ({ ...b, [item.traceId]: false }));
    }
  };

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <ClipboardCheck className="h-6 w-6 text-primary" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Chấm điểm draft AI (shadow-eval)</h1>
          <p className="text-sm text-muted-foreground">
            Mỗi lượt bot soạn draft (đang gửi dạng private note) xuất hiện ở đây. Chấm{" "}
            <b>Đúng / Sửa nhẹ / Sai</b> — khi tỉ lệ Đúng đủ cao ở band confidence cao, mới dám bật
            auto-reply cho inbox đó (<code>AI_AUTO_REPLY_INBOXES</code>).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Tải lại
        </Button>
      </div>

      {stats && stats.totals.total > 0 && (
        <div className="rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold mb-2">
            Thống kê theo tuần × band confidence (Đúng / Sửa nhẹ / Sai)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-1 pr-4">Tuần từ</th>
                  <th className="py-1 pr-4">Band</th>
                  <th className="py-1 pr-4">Đúng</th>
                  <th className="py-1 pr-4">Sửa nhẹ</th>
                  <th className="py-1 pr-4">Sai</th>
                  <th className="py-1">n</th>
                </tr>
              </thead>
              <tbody>
                {stats.periods.flatMap((p) =>
                  p.bands.map((b, i) => (
                    <tr key={`${p.period}-${b.band}`} className="border-b last:border-0">
                      <td className="py-1 pr-4">{i === 0 ? p.period : ""}</td>
                      <td className="py-1 pr-4 font-mono text-xs">{b.band}</td>
                      <td className="py-1 pr-4 text-green-600">{pct(b.dung, b.total)}</td>
                      <td className="py-1 pr-4 text-amber-600">{pct(b.suaNhe, b.total)}</td>
                      <td className="py-1 pr-4 text-red-600">{pct(b.sai, b.total)}</td>
                      <td className="py-1 text-muted-foreground">{b.total}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Tổng {stats.totals.total} lượt chấm: {stats.totals.dung} đúng · {stats.totals.suaNhe} sửa
            nhẹ · {stats.totals.sai} sai.
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!loading && drafts.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          Không còn draft nào chưa chấm trong 7 ngày qua. 🎉
        </div>
      ) : (
        <div className="space-y-4">
          {drafts.map((d) => (
            <div key={d.traceId} className="rounded-lg border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={d.confidence >= 0.7 ? "default" : "secondary"}>
                  conf {(d.confidence * 100).toFixed(0)}%
                </Badge>
                <Badge variant="outline">{d.deliveryAction}</Badge>
                {d.deliveryReason && <span>({d.deliveryReason})</span>}
                {d.chatwootConversationId && (
                  <span className="flex items-center gap-1">
                    <MessageSquareText className="h-3 w-3" />
                    conv #{d.chatwootConversationId}
                  </span>
                )}
                <span>· {d.customerName}</span>
                <span className="ml-auto">{new Date(d.ts).toLocaleString("vi-VN")}</span>
              </div>

              {d.customerMessages.length > 0 && (
                <div className="rounded-md bg-muted/50 p-3 text-sm space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">Khách hỏi</div>
                  {d.customerMessages.map((m, i) => (
                    <p key={i} className="whitespace-pre-wrap">
                      {m}
                    </p>
                  ))}
                </div>
              )}

              <div className="rounded-md border p-3 text-sm">
                <div className="text-xs font-medium text-muted-foreground mb-1">Draft của bot</div>
                <p className="whitespace-pre-wrap">{d.draft}</p>
              </div>

              <div className="flex items-center gap-2">
                {GRADE_BUTTONS.map(({ grade: g, label, icon: Icon, variant }) => (
                  <Button
                    key={g}
                    size="sm"
                    variant={variant}
                    onClick={() => grade(d, g)}
                    disabled={busy[d.traceId]}
                  >
                    {busy[d.traceId] ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Icon className="h-4 w-4" />
                    )}
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
