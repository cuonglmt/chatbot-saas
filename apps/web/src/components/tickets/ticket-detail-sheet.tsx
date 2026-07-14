import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  Clock,
  User,
  Tag,
  MessageSquare,
  AlertCircle,
  CheckCircle2,
  Circle,
  ArrowUpRight,
  Loader2,
  Code2,
  GitBranch,
  PauseCircle,
  ChevronUp,
  ChevronDown,
  Minus,
  ChevronsUp,
  ChevronsDown,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { InfoHint } from "@/components/info-hint";
import { ticketsApi } from "@/lib/api";
import type { JiraTicket } from "@/lib/api-types";
import {
  JIRA_DOMAIN,
  SYSTEM_COLORS,
  cleanSummary,
  detectProjectFromKey,
  formatDate,
} from "./ticket-constants";
import { STATUS_OPTIONS, statusLabel, normalizeStatus } from "@/lib/ticket-status";

const PRIORITIES = [
  { value: "Highest", label: "Highest", icon: <ChevronsUp className="h-3.5 w-3.5" />, color: "text-red-600" },
  { value: "High", label: "High", icon: <ChevronUp className="h-3.5 w-3.5" />, color: "text-orange-500" },
  { value: "Medium", label: "Medium", icon: <Minus className="h-3.5 w-3.5" />, color: "text-amber-500" },
  { value: "Low", label: "Low", icon: <ChevronDown className="h-3.5 w-3.5" />, color: "text-blue-500" },
  { value: "Lowest", label: "Lowest", icon: <ChevronsDown className="h-3.5 w-3.5" />, color: "text-slate-400" },
];

const STATUS_CONFIG: Record<string, { icon: React.ReactNode; color: string; bg: string }> = {
  to_do: { icon: <Circle className="h-3.5 w-3.5" />, color: "text-blue-600", bg: "bg-blue-500/10" },
  in_progress: { icon: <Loader2 className="h-3.5 w-3.5" />, color: "text-amber-600", bg: "bg-amber-500/10" },
  indev: { icon: <Code2 className="h-3.5 w-3.5" />, color: "text-violet-600", bg: "bg-violet-500/10" },
  transfer_dev: { icon: <GitBranch className="h-3.5 w-3.5" />, color: "text-cyan-600", bg: "bg-cyan-500/10" },
  on_hold: { icon: <PauseCircle className="h-3.5 w-3.5" />, color: "text-orange-600", bg: "bg-orange-500/10" },
  done: { icon: <CheckCircle2 className="h-3.5 w-3.5" />, color: "text-emerald-600", bg: "bg-emerald-500/10" },
  closed: { icon: <CheckCircle2 className="h-3.5 w-3.5" />, color: "text-slate-500", bg: "bg-slate-500/10" },
  escalated: { icon: <AlertCircle className="h-3.5 w-3.5" />, color: "text-red-600", bg: "bg-red-500/10" },
};

function getStatus(s: string) {
  return STATUS_CONFIG[normalizeStatus(s)] ?? STATUS_CONFIG["to_do"];
}

interface TicketDetailSheetProps {
  ticket: JiraTicket | null;
  onClose: () => void;
}

export function TicketDetailSheet({ ticket, onClose }: TicketDetailSheetProps) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [initialized, setInitialized] = useState("");

  const { data: freshTicket } = useQuery({
    queryKey: ["ticket", ticket?.id],
    queryFn: () => ticketsApi.get(ticket!.id),
    enabled: !!ticket,
  });

  const t = freshTicket ?? ticket;

  const updateMutation = useMutation({
    mutationFn: () => ticketsApi.update(t!.id, { status, priority }),
    onSuccess: () => {
      toast.success("Ticket updated & synced to Jira");
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      queryClient.invalidateQueries({ queryKey: ["ticket", t!.id] });
    },
    onError: () => toast.error("Failed to update"),
  });

  useEffect(() => {
    if (t && t.id !== initialized) {
      setStatus(normalizeStatus(t.status));
      setPriority(t.priority);
      setInitialized(t.id);
    }
  }, [t, initialized]);

  if (!t) return null;

  const st = getStatus(t.status);

  return (
    <Sheet open={!!ticket} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto p-0">
        <div className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-primary">{t.jiraIssueKey}</span>
              <a href={`${JIRA_DOMAIN}/browse/${t.jiraIssueKey}`} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-primary transition-colors">
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <Badge variant="outline" className={`gap-1 ${st.color} ${st.bg} border-transparent`}>
              {st.icon} {statusLabel(t.status)}
            </Badge>
          </div>
          <SheetHeader className="mt-2 text-left p-0">
            <SheetTitle className="text-lg leading-snug">{cleanSummary(t.summary)}</SheetTitle>
          </SheetHeader>
        </div>

        <div className="space-y-6 px-6 py-5">
          <TicketDescription description={t.description} />
          <Separator />
          <div className="grid grid-cols-2 gap-4">
            <DetailField label="Status">
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((o) => {
                    const v = STATUS_CONFIG[o.value];
                    return (
                      <SelectItem key={o.value} value={o.value}>
                        <span className={`flex items-center gap-1.5 ${v.color}`}>{v.icon}{o.label}</span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </DetailField>
            <DetailField label="Priority">
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      <span className={`flex items-center gap-1.5 ${p.color}`}>{p.icon}{p.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </DetailField>
            <DetailField label="Issue Type">
              <div className="flex items-center gap-1.5 text-sm"><CheckCircle2 className="h-3.5 w-3.5 text-blue-500" />{t.issueType}</div>
            </DetailField>
            <DetailField label="Customer">
              <div className="flex items-center gap-1.5 text-sm"><User className="h-3.5 w-3.5 text-muted-foreground" />{t.customerName}</div>
            </DetailField>
            <DetailField label="System / Space">
              <SystemBadge metadata={t.metadata} issueKey={t.jiraIssueKey} />
            </DetailField>
            <DetailField label="Created">
              <div className="flex items-center gap-1.5 text-sm text-muted-foreground"><Clock className="h-3.5 w-3.5" />{formatDate(t.createdAt)}</div>
            </DetailField>
            <DetailField
              label="Cập nhật bản ghi"
              hint="Lần cuối bản ghi ticket thay đổi trong hệ thống (tạo, đồng bộ Jira, đổi status/priority…). KHÔNG phải mốc SLA — xem phần Timeline."
            >
              <div className="flex items-center gap-1.5 text-sm text-muted-foreground"><Clock className="h-3.5 w-3.5" />{formatDate(t.updatedAt)}</div>
            </DetailField>
          </div>

          {(() => {
            const convDbId = t.conversationId || ((t.metadata as Record<string, unknown>)?.chatwootConversationDbId as string);
            const chatwootId = (t.metadata as Record<string, unknown>)?.chatwootConversationId as string;
            if (!convDbId && !chatwootId) return null;
            return (
              <>
                <Separator />
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Linked Conversation</h4>
                  {convDbId ? (
                    <Link to="/conversations/$id" params={{ id: convDbId }} className="flex items-center gap-2 rounded-lg border p-3 text-sm hover:bg-muted/50 transition-colors cursor-pointer" onClick={onClose}>
                      <MessageSquare className="h-4 w-4 text-primary" />
                      <span className="font-medium text-primary">Xem conversation {chatwootId ? `#${chatwootId}` : ""}</span>
                      <ArrowUpRight className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
                    </Link>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                      <MessageSquare className="h-4 w-4" />
                      <span>Chatwoot #{chatwootId}</span>
                    </div>
                  )}
                </div>
              </>
            );
          })()}

          <Separator />
          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Timeline</h4>
            <TimelineRow
              label="Raised"
              time={t.timeRaised}
              hint="Thời điểm hệ thống tiếp nhận vấn đề (ticket được tạo). Mốc BẮT ĐẦU tính SLA."
            />
            <TimelineRow
              label="First Response"
              time={t.timeResponse}
              hint="Lần đầu ticket rời trạng thái 'Chờ xử lý' (bắt đầu được xử lý). Dùng đo SLA phản hồi. Tự cập nhật qua webhook Jira khi đổi trạng thái."
            />
            <TimelineRow
              label="Completed"
              time={t.timeCompleted}
              hint="Thời điểm ticket chuyển sang trạng thái hoàn tất (Hoàn thành/Done/Closed/Resolved). Dùng đo SLA xử lý."
            />
          </div>

          {(status !== t.status || priority !== t.priority) && (
            <Button className="w-full" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate()}>
              {updateMutation.isPending ? (<><Loader2 className="h-4 w-4 animate-spin" /> Saving...</>) : "Save & sync to Jira"}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ===== Helper Components =====
function DetailField({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
        {hint && <InfoHint text={hint} />}
      </p>
      {children}
    </div>
  );
}

function TimelineRow({ label, time, hint }: { label: string; time: string | null; hint?: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="flex items-center gap-1 text-muted-foreground">
        {label}
        {hint && <InfoHint text={hint} />}
      </span>
      <span className={time ? "font-medium" : "text-muted-foreground/50"}>{time ? formatDate(time) : "\u2014"}</span>
    </div>
  );
}

function SystemBadge({ metadata, issueKey }: { metadata: Record<string, unknown> | null; issueKey: string }) {
  const metaSystem = (metadata?.system as string) || "";
  const project = detectProjectFromKey(issueKey);
  const systemFromKey: Record<string, string> = { STMS: "STM", SWM: "SWM", AAM: "COS", AM: "default" };
  const system = metaSystem || systemFromKey[project] || "default";
  const cfg = SYSTEM_COLORS[system] || SYSTEM_COLORS["default"];
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${cfg.color} ${cfg.bg}`}>
      {project} · {cfg.label}
    </span>
  );
}

function TicketDescription({ description }: { description: string | null }) {
  if (!description) {
    return (
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Description</h4>
        <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground italic">Không có mô tả</div>
      </div>
    );
  }

  const fields: Record<string, string> = {};
  const extraLines: string[] = [];
  for (const line of description.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("--- Auto-created") || trimmed.startsWith("Conversation: http")) continue;
    const fieldMatch = trimmed.match(/^(Khách hàng|Hệ thống|Vấn đề|Mã tham chiếu|Chi tiết|Customer|Category|AI Analysis|Issue):\s*(.+)$/);
    if (fieldMatch) fields[fieldMatch[1]] = fieldMatch[2];
    else extraLines.push(trimmed);
  }

  if (Object.keys(fields).length === 0) {
    const cleanDesc = description.replace(/\n?Conversation:\s*https?:\/\/\S+/g, "").trim();
    return (
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Description</h4>
        <div className="rounded-lg bg-muted/30 p-4 text-sm leading-relaxed whitespace-pre-wrap">{cleanDesc}</div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Description</h4>
      <div className="rounded-lg border bg-card p-4 space-y-2.5">
        {(fields["Khách hàng"] || fields["Customer"]) && (
          <DescRow icon={<User className="h-3.5 w-3.5" />} label="Khách hàng" value={fields["Khách hàng"] || fields["Customer"]} />
        )}
        {fields["Hệ thống"] && <DescRow icon={<Tag className="h-3.5 w-3.5" />} label="Hệ thống" value={fields["Hệ thống"]} highlight />}
        {(fields["Vấn đề"] || fields["Issue"]) && (
          <DescRow icon={<AlertCircle className="h-3.5 w-3.5" />} label="Vấn đề" value={fields["Vấn đề"] || fields["Issue"]} />
        )}
        {fields["Mã tham chiếu"] && fields["Mã tham chiếu"] !== "Không có" && (
          <DescRow icon={<Tag className="h-3.5 w-3.5" />} label="Mã tham chiếu" value={fields["Mã tham chiếu"]} mono />
        )}
      </div>
      {(fields["Chi tiết"] || extraLines.length > 0) && (
        <div className="rounded-lg bg-muted/20 p-4 text-sm leading-relaxed text-muted-foreground">
          {fields["Chi tiết"] || extraLines.join("\n")}
        </div>
      )}
    </div>
  );
}

function DescRow({ icon, label, value, highlight, mono }: { icon: React.ReactNode; label: string; value: string; highlight?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <span className="mt-0.5 text-muted-foreground shrink-0">{icon}</span>
      <span className="text-muted-foreground shrink-0 w-24">{label}</span>
      <span className={`flex-1 ${highlight ? "font-medium text-primary" : ""} ${mono ? "font-mono text-xs" : ""}`}>{value}</span>
    </div>
  );
}
