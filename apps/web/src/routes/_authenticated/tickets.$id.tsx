import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import {
  ArrowLeft,
  Save,
  ExternalLink,
  MessageSquare,
  ArrowUpRight,
  Clock,
  User,
  UserCog,
  Tag,
  Layers,
  Copy,
  Circle,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Code2,
  GitBranch,
  PauseCircle,
  ChevronsUp,
  ChevronUp,
  Minus,
  ChevronDown,
  ChevronsDown,
  Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ticketsApi } from "@/lib/api";
import type { JiraTicket } from "@/lib/api-types";
import { ImageLightbox } from "@/components/image-lightbox";
import { InfoHint } from "@/components/info-hint";
import {
  JIRA_DOMAIN,
  SYSTEM_COLORS,
  cleanSummary,
  detectProjectFromKey,
  formatDate,
  formatRelative,
} from "@/components/tickets/ticket-constants";
import { STATUS_OPTIONS, normalizeStatus } from "@/lib/ticket-status";

export const Route = createFileRoute("/_authenticated/tickets/$id")({
  component: TicketDetail,
});

// ---- display config (mirrors ticket-detail-sheet for a consistent language) ----
const STATUS_CONFIG: Record<string, { label: string; icon: React.ReactNode; text: string; bg: string; dot: string }> = {
  to_do: { label: "To Do", icon: <Circle className="h-3.5 w-3.5" />, text: "text-blue-600 dark:text-blue-400", bg: "bg-blue-500/10", dot: "bg-blue-500" },
  in_progress: { label: "In Progress", icon: <Loader2 className="h-3.5 w-3.5" />, text: "text-amber-600 dark:text-amber-400", bg: "bg-amber-500/10", dot: "bg-amber-500" },
  indev: { label: "INDEV", icon: <Code2 className="h-3.5 w-3.5" />, text: "text-violet-600 dark:text-violet-400", bg: "bg-violet-500/10", dot: "bg-violet-500" },
  transfer_dev: { label: "Chuyển DEV", icon: <GitBranch className="h-3.5 w-3.5" />, text: "text-cyan-600 dark:text-cyan-400", bg: "bg-cyan-500/10", dot: "bg-cyan-500" },
  on_hold: { label: "On Hold", icon: <PauseCircle className="h-3.5 w-3.5" />, text: "text-orange-600 dark:text-orange-400", bg: "bg-orange-500/10", dot: "bg-orange-500" },
  done: { label: "Done", icon: <CheckCircle2 className="h-3.5 w-3.5" />, text: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-500/10", dot: "bg-emerald-500" },
  closed: { label: "Closed", icon: <CheckCircle2 className="h-3.5 w-3.5" />, text: "text-slate-500", bg: "bg-slate-500/10", dot: "bg-slate-400" },
  escalated: { label: "Escalated", icon: <AlertTriangle className="h-3.5 w-3.5" />, text: "text-red-600 dark:text-red-400", bg: "bg-red-500/10", dot: "bg-red-500" },
};
const getStatus = (s: string) => STATUS_CONFIG[normalizeStatus(s)] ?? STATUS_CONFIG.to_do;

const PRIORITIES = [
  { value: "Highest", label: "Highest", icon: <ChevronsUp className="h-3.5 w-3.5" />, color: "text-red-600" },
  { value: "High", label: "High", icon: <ChevronUp className="h-3.5 w-3.5" />, color: "text-orange-500" },
  { value: "Medium", label: "Medium", icon: <Minus className="h-3.5 w-3.5" />, color: "text-amber-500" },
  { value: "Low", label: "Low", icon: <ChevronDown className="h-3.5 w-3.5" />, color: "text-blue-500" },
  { value: "Lowest", label: "Lowest", icon: <ChevronsDown className="h-3.5 w-3.5" />, color: "text-slate-400" },
];
const getPriority = (p: string) => PRIORITIES.find((x) => x.value === p);

function TicketDetail() {
  const { id } = useParams({ from: "/_authenticated/tickets/$id" });
  const queryClient = useQueryClient();

  const { data: ticket, isLoading, isError } = useQuery({
    queryKey: ["ticket", id],
    queryFn: () => ticketsApi.get(id),
  });

  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");

  useEffect(() => {
    if (ticket) {
      setStatus(normalizeStatus(ticket.status));
      setPriority(ticket.priority);
    }
  }, [ticket]);

  const updateMutation = useMutation({
    mutationFn: () => ticketsApi.update(id, { status, priority }),
    onSuccess: () => {
      toast.success("Đã cập nhật & đồng bộ Jira");
      queryClient.invalidateQueries({ queryKey: ["ticket", id] });
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
    onError: () => toast.error("Cập nhật thất bại"),
  });

  if (isLoading) return <TicketSkeleton />;

  if (isError || !ticket) {
    return (
      <div className="p-6">
        <p className="text-sm text-muted-foreground">Không tìm thấy ticket.</p>
        <Link to="/tickets" className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Quay lại danh sách
        </Link>
      </div>
    );
  }

  const st = getStatus(status || ticket.status);
  const dirty = status !== normalizeStatus(ticket.status) || priority !== ticket.priority;
  const meta = (ticket.metadata ?? {}) as Record<string, unknown>;
  const convDbId = ticket.conversationId || (meta.chatwootConversationDbId as string) || "";
  const chatwootId = (meta.chatwootConversationId as string) || "";
  const groupName = (meta.zaloGroupName as string) || "";
  const source = (meta.source as string) || "";
  const slaBreached = ticket.slaRisk === "breached";
  const slaAtRisk = ticket.slaRisk === "at_risk";

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      {/* Breadcrumb / back */}
      <div className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/tickets" className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Tickets
        </Link>
        <span className="text-muted-foreground/40">/</span>
        <span className="font-mono text-foreground">{ticket.jiraIssueKey}</span>
      </div>

      {/* Hero */}
      <div className="rounded-xl border bg-gradient-to-b from-muted/40 to-transparent p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${st.text} ${st.bg}`}>
            {st.icon} {st.label}
          </span>
          {getPriority(ticket.priority) && (
            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium ${getPriority(ticket.priority)!.color}`}>
              {getPriority(ticket.priority)!.icon} {getPriority(ticket.priority)!.label}
            </span>
          )}
          <SystemBadge metadata={ticket.metadata} issueKey={ticket.jiraIssueKey} />
          {(slaBreached || slaAtRisk) && (
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${slaBreached ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"}`}>
              <AlertTriangle className="h-3.5 w-3.5" /> {slaBreached ? "SLA breached" : "SLA at risk"}
              {ticket.slaBreachAt ? ` · ${formatRelative(ticket.slaBreachAt)}` : ""}
            </span>
          )}
          {ticket.isDuplicate && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/10 px-2.5 py-1 text-xs font-medium text-slate-500">
              <Copy className="h-3.5 w-3.5" /> Duplicate
            </span>
          )}
          <a
            href={`${JIRA_DOMAIN}/browse/${ticket.jiraIssueKey}`}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto"
          >
            <Button variant="outline" size="sm" className="gap-1.5">
              Mở trên Jira <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </a>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <a
            href={`${JIRA_DOMAIN}/browse/${ticket.jiraIssueKey}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-xs text-primary hover:underline"
          >
            {ticket.jiraIssueKey}
          </a>
          <span className="text-xs text-muted-foreground">· {ticket.issueType || "Task"}</span>
        </div>
        <h1 className="mt-1 text-2xl font-semibold leading-tight tracking-tight">{cleanSummary(ticket.summary)}</h1>
        <p className="mt-2 text-xs text-muted-foreground">
          Tạo {formatRelative(ticket.createdAt)} · cập nhật {formatRelative(ticket.updatedAt)}
        </p>
      </div>

      {/* Body */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          <Description description={ticket.description} />

          {(convDbId || chatwootId) && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <MessageSquare className="h-4 w-4 text-primary" /> Cuộc hội thoại liên kết
                </CardTitle>
              </CardHeader>
              <CardContent>
                {convDbId ? (
                  <Link
                    to="/conversations/$id"
                    params={{ id: convDbId }}
                    className="flex items-center gap-2 rounded-lg border p-3 text-sm transition-colors hover:bg-muted/50"
                  >
                    <MessageSquare className="h-4 w-4 text-primary" />
                    <span className="font-medium text-primary">
                      Xem hội thoại {chatwootId ? `#${chatwootId}` : ""}
                    </span>
                    <ArrowUpRight className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                ) : (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                    <MessageSquare className="h-4 w-4" /> Chatwoot #{chatwootId}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar */}
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Thuộc tính</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Trạng thái</Label>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {STATUS_OPTIONS.map((o) => {
                        const v = STATUS_CONFIG[o.value];
                        return (
                          <SelectItem key={o.value} value={o.value}>
                            <span className={`flex items-center gap-1.5 ${v.text}`}>{v.icon} {v.label}</span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Ưu tiên</Label>
                  <Select value={priority} onValueChange={setPriority}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          <span className={`flex items-center gap-1.5 ${p.color}`}>{p.icon} {p.label}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <Button className="w-full gap-1.5" disabled={!dirty || updateMutation.isPending} onClick={() => updateMutation.mutate()}>
                {updateMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {updateMutation.isPending ? "Đang lưu…" : dirty ? "Lưu & đồng bộ Jira" : "Đã đồng bộ"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Người liên quan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <MetaRow icon={<User className="h-4 w-4" />} label="Khách hàng">
                <div>
                  <p className="font-medium">{groupName || ticket.customerName}</p>
                  {groupName && ticket.customerName !== groupName && (
                    <p className="text-xs text-muted-foreground">Người báo: {ticket.customerName}</p>
                  )}
                </div>
              </MetaRow>
              <MetaRow icon={<UserCog className="h-4 w-4" />} label="Phụ trách">
                {ticket.assigneeId || <span className="text-muted-foreground">Chưa gán</span>}
              </MetaRow>
            </CardContent>
          </Card>

          {(ticket.module ||
            ticket.issueCategory ||
            ticket.issueSubCategory ||
            ticket.teamPic ||
            ticket.jiraCategory ||
            ticket.jiraTicketType) && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Phân loại</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {ticket.module && <MetaRow icon={<Layers className="h-4 w-4" />} label="Hệ thống">{ticket.module}</MetaRow>}
                {ticket.issueCategory && <MetaRow icon={<Tag className="h-4 w-4" />} label="Loại">{ticket.issueCategory}</MetaRow>}
                {ticket.issueSubCategory && <MetaRow icon={<Tag className="h-4 w-4" />} label="Loại phụ">{ticket.issueSubCategory}</MetaRow>}
                {ticket.teamPic && <MetaRow icon={<UserCog className="h-4 w-4" />} label="Team PIC">{ticket.teamPic}</MetaRow>}
                {ticket.jiraCategory && <MetaRow icon={<Tag className="h-4 w-4" />} label="Category (Jira)">{ticket.jiraCategory}</MetaRow>}
                {ticket.jiraTicketType && <MetaRow icon={<Tag className="h-4 w-4" />} label="Phân loại Ticket">{ticket.jiraTicketType}</MetaRow>}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Mốc thời gian</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <TimelineRow
                label="Tiếp nhận"
                time={ticket.timeRaised}
                hint="Thời điểm hệ thống tiếp nhận vấn đề (ticket được tạo). Mốc BẮT ĐẦU tính SLA."
              />
              <TimelineRow
                label="Phản hồi đầu"
                time={ticket.timeResponse}
                hint="Lần đầu ticket rời trạng thái 'Chờ xử lý' (bắt đầu được xử lý). Dùng đo SLA phản hồi. Tự cập nhật qua webhook Jira khi đổi trạng thái."
              />
              <TimelineRow
                label="Hoàn tất"
                time={ticket.timeCompleted}
                hint="Thời điểm ticket chuyển sang trạng thái hoàn tất (Hoàn thành/Done/Closed/Resolved). Dùng đo SLA xử lý."
              />
              <Separator className="my-1" />
              <TimelineRow label="Tạo" time={ticket.createdAt} muted />
              <TimelineRow
                label="Cập nhật bản ghi"
                time={ticket.updatedAt}
                muted
                hint="Lần cuối bản ghi ticket thay đổi trong hệ thống (tạo, đồng bộ Jira, đổi status/priority…). KHÔNG phải mốc SLA — dùng các mốc Tiếp nhận / Phản hồi đầu / Hoàn tất ở trên."
              />
              {source && (
                <p className="pt-1 text-right text-[11px] text-muted-foreground">nguồn: {source}</p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

// ===== helpers =====
function MetaRow({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 text-sm">
      <span className="mt-0.5 text-muted-foreground">{icon}</span>
      <span className="w-20 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}

function TimelineRow({ label, time, muted, hint }: { label: string; time: string | null; muted?: boolean; hint?: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="flex items-center gap-1 text-muted-foreground">
        {label}
        {hint && <InfoHint text={hint} />}
      </span>
      <span className={time ? (muted ? "text-xs text-muted-foreground" : "font-medium") : "text-muted-foreground/40"}>
        {time ? formatDate(time) : "—"}
      </span>
    </div>
  );
}

function SystemBadge({ metadata, issueKey }: { metadata: Record<string, unknown> | null; issueKey: string }) {
  const metaSystem = (metadata?.system as string) || "";
  const project = detectProjectFromKey(issueKey);
  const systemFromKey: Record<string, string> = { STMS: "STM", SWM: "SWM", AAM: "COS", AM: "default" };
  const system = metaSystem || systemFromKey[project] || "default";
  const cfg = SYSTEM_COLORS[system] || SYSTEM_COLORS.default;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium ${cfg.color} ${cfg.bg}`}>
      {project} · {cfg.label}
    </span>
  );
}

/**
 * Render the orchestrator-built ticket description: strip the trailing "Conversation:" link,
 * pull out re-hosted screenshot links (📎 …) into an image gallery, and show the rest as text.
 */
function Description({ description }: { description: string | null }) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  if (!description) {
    return (
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm">Mô tả</CardTitle></CardHeader>
        <CardContent>
          <div className="rounded-lg border border-dashed p-6 text-center text-sm italic text-muted-foreground">
            Không có mô tả
          </div>
        </CardContent>
      </Card>
    );
  }

  const images: string[] = [];
  const imgRe = /📎\s*(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = imgRe.exec(description)) !== null) {
    if (/^https?:\/\//.test(m[1])) images.push(m[1]);
  }

  const text = description
    .replace(/\n?Conversation:\s*https?:\/\/\S+/g, "")
    .replace(/📎\s*\S+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Mô tả</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {text && (
          <div className="whitespace-pre-wrap rounded-lg bg-muted/30 p-4 text-sm leading-relaxed">{text}</div>
        )}
        {images.length > 0 && (
          <div>
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Ảnh đính kèm ({images.length})
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {images.map((src, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setLightbox(i)}
                  className="group relative aspect-video overflow-hidden rounded-lg border bg-muted"
                >
                  <img
                    src={src}
                    alt={`attachment-${i + 1}`}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  />
                  <span className="absolute right-1 top-1 rounded bg-black/50 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <Maximize2 className="h-3 w-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </CardContent>
      <ImageLightbox images={images} index={lightbox} onClose={() => setLightbox(null)} />
    </Card>
  );
}

function TicketSkeleton() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse p-6">
      <div className="mb-4 h-4 w-40 rounded bg-muted" />
      <div className="rounded-xl border p-6">
        <div className="flex gap-2">
          <div className="h-6 w-20 rounded-full bg-muted" />
          <div className="h-6 w-16 rounded-full bg-muted" />
        </div>
        <div className="mt-4 h-7 w-2/3 rounded bg-muted" />
        <div className="mt-2 h-4 w-40 rounded bg-muted" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="h-48 rounded-xl border bg-muted/30" />
        <div className="h-64 rounded-xl border bg-muted/30" />
      </div>
    </div>
  );
}
