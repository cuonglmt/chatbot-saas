import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { GraduationCap, Check, X, Loader2, RefreshCw, MessageSquareText, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api-client";

export const Route = createFileRoute("/_authenticated/knowledge-learning")({
  component: KnowledgeLearningPage,
});

interface Draft {
  id: string;
  title: string;
  content: string;
  tags: string[];
  metadata: {
    question?: string;
    answer?: string;
    system?: string | null;
    chatwootConversationId?: number | null;
    agentName?: string | null;
  };
  createdAt: string;
}

interface PendingResponse {
  items: Draft[];
  total: number;
}

function KnowledgeLearningPage() {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { title: string; content: string }>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<PendingResponse>("/api/v1/knowledge-learning/pending?limit=200");
      setDrafts(res.items);
      setTotal(res.total);
      setSelected(new Set());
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

  const editOf = (d: Draft) => edits[d.id] ?? { title: d.title, content: d.content };

  const act = async (d: Draft, action: "approve" | "reject") => {
    setBusy((b) => ({ ...b, [d.id]: true }));
    try {
      const body =
        action === "approve"
          ? { title: editOf(d).title, content: editOf(d).content }
          : undefined;
      await apiRequest(`/api/v1/knowledge-learning/${d.id}/${action}`, { method: "POST", body });
      setDrafts((list) => list.filter((x) => x.id !== d.id));
      setTotal((t) => Math.max(0, t - 1));
      setSelected((s) => {
        const n = new Set(s);
        n.delete(d.id);
        return n;
      });
    } catch (e: any) {
      setError(e?.message || "Thao tác thất bại");
    } finally {
      setBusy((b) => ({ ...b, [d.id]: false }));
    }
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const allSelected = drafts.length > 0 && selected.size === drafts.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(drafts.map((d) => d.id)));

  const bulkReject = async () => {
    if (selected.size === 0) return;
    if (!window.confirm(`Bỏ qua ${selected.size} draft đã chọn? (có thể khôi phục, không xoá)`)) return;
    setBulkBusy(true);
    try {
      await apiRequest("/api/v1/knowledge-learning/bulk-reject", {
        method: "POST",
        body: { ids: [...selected] },
      });
      await load();
    } catch (e: any) {
      setError(e?.message || "Bulk reject thất bại");
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <GraduationCap className="h-6 w-6 text-primary" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold">
            KB Learning — câu trả lời chờ duyệt{total > 0 && <span className="text-muted-foreground font-normal"> ({total})</span>}
          </h1>
          <p className="text-sm text-muted-foreground">
            Khi agent trả lời một câu hỏi mà bot không biết (conversation <code>needs-agent</code>),
            cặp hỏi–đáp được ghi nhận ở đây. Duyệt để nạp vào Knowledge Base → lần sau bot tự trả lời.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Tải lại
        </Button>
      </div>

      {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {drafts.length > 0 && (
        <div className="flex items-center gap-3 rounded-md border bg-card p-3 text-sm">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} />
            Chọn tất cả ({drafts.length})
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={bulkReject}
            disabled={selected.size === 0 || bulkBusy}
            className="ml-auto"
          >
            {bulkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Bỏ qua đã chọn ({selected.size})
          </Button>
        </div>
      )}

      {!loading && drafts.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          Chưa có câu hỏi–đáp nào chờ duyệt. Khi agent trả lời câu escalate, chúng sẽ xuất hiện ở đây.
        </div>
      ) : (
        <div className="space-y-4">
          {drafts.map((d) => {
            const e = editOf(d);
            const setE = (patch: Partial<{ title: string; content: string }>) =>
              setEdits((m) => ({ ...m, [d.id]: { ...e, ...patch } }));
            return (
              <div key={d.id} className="rounded-lg border bg-card p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={selected.has(d.id)}
                    onChange={() => toggle(d.id)}
                  />
                  {d.metadata?.system && <Badge variant="secondary">{d.metadata.system}</Badge>}
                  {d.metadata?.chatwootConversationId && (
                    <span className="flex items-center gap-1">
                      <MessageSquareText className="h-3 w-3" />
                      conv #{d.metadata.chatwootConversationId}
                    </span>
                  )}
                  {d.metadata?.agentName && <span>· {d.metadata.agentName}</span>}
                  <span className="ml-auto">{new Date(d.createdAt).toLocaleString("vi-VN")}</span>
                </div>

                <div>
                  <label className="text-xs font-medium text-muted-foreground">Câu hỏi (title)</label>
                  <input
                    className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
                    value={e.title}
                    onChange={(ev) => setE({ title: ev.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Câu trả lời (nạp vào KB)</label>
                  <textarea
                    className="mt-1 w-full min-h-24 rounded-md border bg-background p-2 text-sm"
                    value={e.content}
                    onChange={(ev) => setE({ content: ev.target.value })}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={() => act(d, "approve")} disabled={busy[d.id]}>
                    {busy[d.id] ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    Duyệt & nạp KB
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => act(d, "reject")}
                    disabled={busy[d.id]}
                  >
                    <X className="h-4 w-4" />
                    Bỏ qua
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
