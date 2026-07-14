import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  MessageSquare,
  Layers,
  Ticket as TicketIcon,
  Send,
  ArrowRight,
  Pause,
  Play,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api-client";

export const Route = createFileRoute("/_authenticated/orchestrator-monitor")({
  component: OrchestratorMonitorPage,
});

interface TraceStep {
  summary: string;
  description?: string;
  system: string;
  category: string;
  priority: string;
  referenceCodes: string[];
  match: { action: string; matchedBy: string | null; similarity: number; matchedProblemId: string | null };
  ticket: { jiraIssueKey: string | null };
  reply: string;
}
interface Trace {
  id: string;
  ts: number;
  mode: "live" | "flow-test";
  conversation: {
    dbId: string | null;
    chatwootConversationId: number | null;
    inboxId: number | null;
    customerName: string;
    customerId: string | null;
  };
  inputMessages: Array<{ senderType: string; content: string }>;
  segmentation: { issueCount: number; issues: Array<{ summary: string; system: string; category: string; priority: string }> };
  steps: TraceStep[];
  aggregatedReply: string;
  delivery: { action: string; autoReply: boolean; confidence: number } | null;
  durationMs: number;
  error?: string;
}
interface TracesResponse {
  stats: { runs: number; tickets: number; escalated: number; replied: number };
  traces: Trace[];
}

const ACTION_STYLE: Record<string, string> = {
  new: "bg-blue-100 text-blue-700 border-blue-200",
  append: "bg-amber-100 text-amber-700 border-amber-200",
  reopen: "bg-purple-100 text-purple-700 border-purple-200",
};
const DELIVERY_STYLE: Record<string, string> = {
  replied: "bg-green-100 text-green-700 border-green-200",
  escalated: "bg-orange-100 text-orange-700 border-orange-200",
};

const POLL_MS = 2500;

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s trước`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m trước`;
  return `${Math.floor(m / 60)}h trước`;
}

function OrchestratorMonitorPage() {
  const [data, setData] = useState<TracesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (pausedRef.current) return;
      try {
        const res = await apiRequest<TracesResponse>("/api/v1/orchestrator/traces?limit=50");
        if (alive) {
          setData(res);
          setError(null);
        }
      } catch (e: any) {
        if (alive) setError(e?.message || "Không tải được trace");
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const stats = data?.stats;
  const traces = data?.traces ?? [];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <Activity className="h-6 w-6 text-primary" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Orchestrator Monitor</h1>
          <p className="text-sm text-muted-foreground">
            Theo dõi realtime: mỗi run hiển thị tin nhắn nguồn → các agent (segmentation → match → ticket → trả lời) → giao kết quả.
          </p>
        </div>
        <Button variant={paused ? "default" : "outline"} size="sm" onClick={() => setPaused((p) => !p)}>
          {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          {paused ? "Tiếp tục" : "Tạm dừng"}
        </Button>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={`h-2 w-2 rounded-full ${paused ? "bg-muted-foreground" : "bg-green-500 animate-pulse"}`} />
          {paused ? "đã dừng" : "live"}
        </span>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard icon={<RefreshCw className="h-4 w-4" />} label="Runs (gần đây)" value={stats?.runs ?? 0} />
        <StatCard icon={<TicketIcon className="h-4 w-4" />} label="Ticket tạo" value={stats?.tickets ?? 0} />
        <StatCard icon={<Send className="h-4 w-4" />} label="Đã trả lời" value={stats?.replied ?? 0} />
        <StatCard icon={<ArrowRight className="h-4 w-4" />} label="Escalate" value={stats?.escalated ?? 0} />
      </div>

      {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {traces.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          Chưa có run nào trong bộ đệm. Khi orchestrator xử lý tin (hoặc bạn chạy{" "}
          <a className="underline" href="/flow-test">Flow Test</a>), các run sẽ hiện ở đây realtime.
        </div>
      ) : (
        <div className="space-y-3">
          {traces.map((t) => (
            <TraceCard key={t.id} t={t} open={!!expanded[t.id]} onToggle={() => setExpanded((e) => ({ ...e, [t.id]: !e[t.id] }))} />
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
    </div>
  );
}

function TraceCard({ t, open, onToggle }: { t: Trace; open: boolean; onToggle: () => void }) {
  const convLabel = t.conversation.chatwootConversationId
    ? `conv #${t.conversation.chatwootConversationId}`
    : "flow-test";
  return (
    <div className="rounded-lg border bg-card">
      {/* Header */}
      <button onClick={onToggle} className="flex w-full flex-wrap items-center gap-2 p-3 text-left">
        <Badge variant={t.mode === "live" ? "default" : "outline"}>{t.mode}</Badge>
        <span className="text-sm font-medium">{t.conversation.customerName}</span>
        <span className="text-xs text-muted-foreground">{convLabel}</span>
        <Badge variant="secondary">{t.segmentation.issueCount} vấn đề</Badge>
        {t.delivery && (
          <Badge className={DELIVERY_STYLE[t.delivery.action] || ""}>
            {t.delivery.action}
            {t.delivery.action === "replied" ? ` · conf ${t.delivery.confidence.toFixed(2)}` : ""}
          </Badge>
        )}
        {t.steps.some((s) => s.ticket.jiraIssueKey) && (
          <Badge className="bg-blue-100 text-blue-700 border-blue-200">
            {t.steps.filter((s) => s.ticket.jiraIssueKey).map((s) => s.ticket.jiraIssueKey).join(", ")}
          </Badge>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {t.durationMs}ms · {timeAgo(t.ts)}
        </span>
      </button>

      {/* Pipeline (always visible, condensed) */}
      <div className="flex flex-wrap items-stretch gap-2 px-3 pb-3">
        <PipeBox icon={<MessageSquare className="h-3.5 w-3.5" />} title={`${t.inputMessages.length} tin nguồn`}>
          {t.inputMessages.slice(0, open ? undefined : 2).map((m, i) => (
            <div key={i} className="truncate text-xs text-muted-foreground" title={m.content}>
              • {m.content}
            </div>
          ))}
          {!open && t.inputMessages.length > 2 && (
            <div className="text-xs text-muted-foreground/70">+{t.inputMessages.length - 2} tin…</div>
          )}
        </PipeBox>

        <Arrow />

        <PipeBox icon={<Layers className="h-3.5 w-3.5" />} title="Segmentation">
          {t.segmentation.issueCount === 0 ? (
            <div className="text-xs text-muted-foreground">0 vấn đề → trả lời chung</div>
          ) : (
            t.segmentation.issues.map((i, idx) => (
              <div key={idx} className="text-xs">
                <span className="font-medium">#{idx + 1}</span> {i.summary}{" "}
                <span className="text-muted-foreground">[{i.system}/{i.priority}]</span>
              </div>
            ))
          )}
        </PipeBox>

        {t.steps.length > 0 && <Arrow />}

        {t.steps.length > 0 && (
          <PipeBox icon={<TicketIcon className="h-3.5 w-3.5" />} title="Match → Ticket">
            {t.steps.map((s, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-1 text-xs">
                <Badge className={`${ACTION_STYLE[s.match.action] || ""} px-1 py-0`}>{s.match.action}</Badge>
                <span className="text-muted-foreground">
                  {s.match.matchedBy ?? "—"}·{s.match.similarity.toFixed(2)}
                </span>
                {s.ticket.jiraIssueKey && (
                  <span className="font-mono font-semibold text-blue-700">{s.ticket.jiraIssueKey}</span>
                )}
              </div>
            ))}
          </PipeBox>
        )}

        <Arrow />

        <PipeBox icon={<Send className="h-3.5 w-3.5" />} title={t.delivery?.action === "escalated" ? "Escalate" : "Trả lời"}>
          <div className={`text-xs ${open ? "" : "line-clamp-3"} whitespace-pre-wrap text-muted-foreground`}>
            {t.aggregatedReply || "(không có nội dung)"}
          </div>
        </PipeBox>
      </div>

      {/* Expanded detail */}
      {open && t.steps.length > 0 && (
        <div className="border-t px-3 py-3 space-y-3">
          {t.steps.map((s, idx) => (
            <div key={idx} className="rounded-md border bg-muted/30 p-3 text-sm space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">#{idx + 1} {s.summary}</span>
                <Badge variant="secondary">{s.system}</Badge>
                <Badge variant="outline">{s.category}</Badge>
                <Badge variant="outline">{s.priority}</Badge>
                {s.referenceCodes.length > 0 && (
                  <span className="text-xs text-muted-foreground">refs: {s.referenceCodes.join(", ")}</span>
                )}
              </div>
              {s.description && <div className="text-xs text-muted-foreground">{s.description}</div>}
              <div className="text-xs">
                <span className="text-muted-foreground">Match:</span>{" "}
                <Badge className={`${ACTION_STYLE[s.match.action] || ""} px-1 py-0`}>{s.match.action}</Badge>{" "}
                matchedBy={s.match.matchedBy ?? "—"} · similarity={s.match.similarity.toFixed(3)}
                {s.ticket.jiraIssueKey && (
                  <>
                    {" · "}
                    <span className="font-mono font-semibold text-blue-700">{s.ticket.jiraIssueKey}</span>
                  </>
                )}
              </div>
              <div className="flex items-start gap-1 text-xs">
                <ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" />
                <span className="whitespace-pre-wrap">{s.reply}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PipeBox({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-[140px] flex-1 basis-40 rounded-md border bg-background p-2">
      <div className="mb-1 flex items-center gap-1 text-xs font-medium">
        {icon}
        {title}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Arrow() {
  return (
    <div className="flex items-center self-center text-muted-foreground">
      <ArrowRight className="h-4 w-4" />
    </div>
  );
}
