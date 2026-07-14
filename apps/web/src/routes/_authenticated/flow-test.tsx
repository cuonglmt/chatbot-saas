import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Workflow, Loader2, Play, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/api-client";

export const Route = createFileRoute("/_authenticated/flow-test")({ component: FlowTestPage });

interface MatchInfo {
  action: "new" | "append" | "reopen";
  matchedBy: "refcode" | "vector" | null;
  similarity: number;
  matchedProblemId: string | null;
}
interface Step {
  summary: string;
  system: string;
  priority: string;
  category: string;
  referenceCodes: string[];
  match: MatchInfo;
  response: { reply: string };
}
interface FlowTestResult {
  mode: "demo" | "live";
  segmentation: { issueCount: number; issues: Array<{ summary: string; system: string; priority: string; category: string }> };
  steps: Step[];
  aggregatedReply: string;
  note?: string;
}

const ACTION_STYLE: Record<string, string> = {
  new: "bg-blue-100 text-blue-700 border-blue-200",
  append: "bg-amber-100 text-amber-700 border-amber-200",
  reopen: "bg-purple-100 text-purple-700 border-purple-200",
};

const SAMPLE = `Đơn DO12345 bị lỗi sync, xe đang chờ
cho mình hỏi cách tạo booking trên hệ thống với`;

function FlowTestPage() {
  const [text, setText] = useState(SAMPLE);
  const [customerId, setCustomerId] = useState("");
  const [demo, setDemo] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FlowTestResult | null>(null);

  const run = async () => {
    const messages = text
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((content) => ({ senderType: "contact" as const, content }));
    if (!messages.length) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await apiRequest<FlowTestResult>("/api/v1/orchestrator/flow-test", {
        method: "POST",
        body: { messages, demo, customerId: customerId.trim() || undefined },
      });
      setResult(res);
    } catch (e: any) {
      setError(e?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-2">
        <Workflow className="h-6 w-6 text-primary" />
        <div>
          <h1 className="text-xl font-semibold">Flow Test — Orchestrator</h1>
          <p className="text-sm text-muted-foreground">
            Mô phỏng luồng: Segmentation → Problem Match → Response. Chỉ đọc (không tạo ticket / ghi store / gửi Chatwoot).
          </p>
        </div>
      </div>

      {/* Input */}
      <div className="rounded-lg border p-4 space-y-3 bg-card">
        <label className="text-sm font-medium">Tin nhắn khách (mỗi dòng = 1 tin)</label>
        <textarea
          className="w-full min-h-28 rounded-md border bg-background p-3 text-sm font-mono"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Nhập từng tin nhắn trên mỗi dòng…"
        />
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
            Chế độ demo (không cần LLM)
          </label>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">customerId (tùy chọn, để demo reopen):</span>
            <Input className="h-8 w-72" value={customerId} onChange={(e) => setCustomerId(e.target.value)} placeholder="uuid khách hàng" />
          </div>
          <Button onClick={run} disabled={loading} className="ml-auto">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Chạy luồng
          </Button>
        </div>
      </div>

      {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {result && (
        <div className="space-y-5">
          <div className="flex items-center gap-2 text-sm">
            <Badge variant="outline">mode: {result.mode}</Badge>
            <Badge variant="outline">{result.segmentation.issueCount} vấn đề</Badge>
          </div>

          {/* [1] Segmentation */}
          <Stage n={1} title="Segmentation Agent" subtitle="Tách tin nhắn thành các vấn đề">
            {result.segmentation.issues.length === 0 ? (
              <div className="text-sm text-muted-foreground">Không có vấn đề nào (→ nhánh trả lời chung).</div>
            ) : (
              <ul className="space-y-1">
                {result.segmentation.issues.map((i, idx) => (
                  <li key={idx} className="flex items-center gap-2 text-sm">
                    <span className="font-mono text-xs text-muted-foreground">#{idx + 1}</span>
                    <span>{i.summary}</span>
                    <Badge variant="secondary">{i.system}</Badge>
                    <Badge variant="outline">{i.priority}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Stage>

          {/* [2]+[3] per-issue */}
          {result.steps.map((s, idx) => (
            <Stage key={idx} n={idx + 2} title={`Vấn đề #${idx + 1}: ${s.summary}`} subtitle="Problem Match → Response">
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">[2] Problem Match →</span>
                  <Badge className={ACTION_STYLE[s.match.action] || ""}>{s.match.action}</Badge>
                  <span className="text-muted-foreground">
                    matchedBy={s.match.matchedBy ?? "—"} · similarity={s.match.similarity}
                    {s.referenceCodes.length ? ` · refs=${s.referenceCodes.join(",")}` : ""}
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-muted-foreground whitespace-nowrap">[3] Response →</span>
                  <span className="flex items-start gap-1"><ArrowRight className="h-3 w-3 mt-1 shrink-0" />{s.response.reply}</span>
                </div>
              </div>
            </Stage>
          ))}

          {/* [4] Aggregated reply */}
          <Stage n={result.steps.length + 2} title="Phản hồi gộp gửi khách" subtitle="Aggregate + Deliver">
            <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{result.aggregatedReply}</pre>
          </Stage>

          {result.note && <p className="text-xs text-muted-foreground italic">{result.note}</p>}
        </div>
      )}
    </div>
  );
}

function Stage({ n, title, subtitle, children }: { n?: number; title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="mb-2 flex items-center gap-2">
        {n !== undefined && (
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{n}</span>
        )}
        <div>
          <div className="font-medium text-sm">{title}</div>
          {subtitle && <div className="text-xs text-muted-foreground">{subtitle}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}
