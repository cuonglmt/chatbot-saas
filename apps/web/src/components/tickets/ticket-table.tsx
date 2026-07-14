import type { ReactNode } from "react";
import {
  ChevronsUp,
  ChevronsDown,
  ChevronUp,
  ChevronDown,
  Minus,
  AlertCircle,
  MoreVertical,
  AlertTriangle,
  Timer,
  Bot,
  ArrowUpDown,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { JiraTicket } from "@/lib/api-types";
import { JIRA_DOMAIN, cleanSummary, detectSystemFromKey, formatRelative } from "./ticket-constants";
import { normalizeStatus } from "@/lib/ticket-status";

// ===== Table-specific constants =====
const PRIORITIES: Record<string, { label: string; icon: ReactNode; color: string }> = {
  Highest: { label: "Rất cao", icon: <ChevronsUp className="h-3.5 w-3.5" />, color: "text-red-600" },
  High: { label: "Cao", icon: <ChevronUp className="h-3.5 w-3.5" />, color: "text-red-500" },
  Medium: { label: "Trung bình", icon: <Minus className="h-3.5 w-3.5" />, color: "text-amber-500" },
  Low: { label: "Thấp", icon: <ChevronDown className="h-3.5 w-3.5" />, color: "text-blue-500" },
  Lowest: { label: "Rất thấp", icon: <ChevronsDown className="h-3.5 w-3.5" />, color: "text-slate-400" },
};

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  to_do: { label: "To Do", color: "text-blue-700", bg: "bg-blue-100 dark:bg-blue-900/40" },
  in_progress: { label: "In Progress", color: "text-amber-700", bg: "bg-amber-100 dark:bg-amber-900/40" },
  indev: { label: "INDEV", color: "text-violet-700", bg: "bg-violet-100 dark:bg-violet-900/40" },
  transfer_dev: { label: "Chuyển DEV", color: "text-cyan-700", bg: "bg-cyan-100 dark:bg-cyan-900/40" },
  on_hold: { label: "On Hold", color: "text-orange-700", bg: "bg-orange-100 dark:bg-orange-900/40" },
  done: { label: "Done", color: "text-emerald-700", bg: "bg-emerald-100 dark:bg-emerald-900/40" },
  closed: { label: "Closed", color: "text-slate-600", bg: "bg-slate-100 dark:bg-slate-800" },
  escalated: { label: "Escalated", color: "text-red-700", bg: "bg-red-100 dark:bg-red-900/40" },
};

const MODULE_COLORS: Record<string, { label: string; bg: string }> = {
  COS: { label: "COS", bg: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400" },
  STM: { label: "TMS", bg: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400" },
  SWM: { label: "WMS", bg: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400" },
  default: { label: "General", bg: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400" },
};

// ===== Helpers =====
function formatSlaCountdown(breachAt: string | null): { text: string; urgent: boolean; color: string } | null {
  if (!breachAt) return null;
  const remaining = new Date(breachAt).getTime() - Date.now();
  if (remaining <= 0) return { text: "Trễ hạn", urgent: true, color: "text-red-600" };
  const h = Math.floor(remaining / 3600000);
  const m = Math.floor((remaining % 3600000) / 60000);
  if (h > 0) return { text: `${h}h ${m}m còn lại`, urgent: h < 2, color: h < 2 ? "text-orange-600" : "text-emerald-600" };
  return { text: `${m}m còn lại`, urgent: true, color: "text-red-600" };
}

function getAiConfidence(metadata: Record<string, unknown> | null): number | null {
  if (!metadata) return null;
  const confidence = metadata.aiConfidence ?? metadata.ai_confidence;
  if (typeof confidence === "number") return confidence;
  if (typeof confidence === "string") return parseFloat(confidence);
  return null;
}

function getAiLabel(metadata: Record<string, unknown> | null): string | null {
  if (!metadata) return null;
  return (metadata.aiAction ?? metadata.ai_action ?? null) as string | null;
}

// ===== Component =====
interface TicketTableProps {
  tickets: JiraTicket[];
  isLoading: boolean;
  onTicketClick: (ticket: JiraTicket) => void;
  sortBy: string;
  sortOrder: "asc" | "desc";
  onSortChange: (field: string) => void;
}

export function TicketTable({ tickets, isLoading, onTicketClick, sortBy, sortOrder, onSortChange }: TicketTableProps) {
  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (tickets.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-20">
        <AlertCircle className="h-10 w-10 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">Không tìm thấy ticket nào</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/30 text-xs text-muted-foreground">
            <th className="px-4 py-3 text-left font-medium">Ticket</th>
            <th className="px-3 py-3 text-left font-medium">
              <SortHeader label="Customer / Module" field="customerName" active={sortBy} order={sortOrder} onClick={onSortChange} />
            </th>
            <th className="px-3 py-3 text-left font-medium">Issue Type</th>
            <th className="px-3 py-3 text-left font-medium">
              <SortHeader label="Priority" field="priority" active={sortBy} order={sortOrder} onClick={onSortChange} />
            </th>
            <th className="px-3 py-3 text-left font-medium">SLA</th>
            <th className="px-3 py-3 text-left font-medium">Trạng thái</th>
            <th className="px-3 py-3 text-left font-medium">AI Info</th>
            <th className="px-3 py-3 text-left font-medium">
              <SortHeader label="Cập nhật cuối" field="updatedAt" active={sortBy} order={sortOrder} onClick={onSortChange} />
            </th>
            <th className="w-10 px-2 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {tickets.map((t) => (
            <TicketRow key={t.id} ticket={t} onClick={() => onTicketClick(t)} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SortHeader({ label, field, active, order, onClick }: {
  label: string; field: string; active: string; order: string; onClick: (field: string) => void;
}) {
  return (
    <button
      onClick={() => onClick(field)}
      className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
      aria-sort={active === field ? (order === "asc" ? "ascending" : "descending") : undefined}
    >
      {label}
      <ArrowUpDown className={`h-3 w-3 ${active === field ? "text-primary" : "text-muted-foreground/40"}`} />
    </button>
  );
}

function TicketRow({ ticket: t, onClick }: { ticket: JiraTicket; onClick: () => void }) {
  const pr = PRIORITIES[t.priority] ?? PRIORITIES.Medium;
  const st = STATUS_CONFIG[normalizeStatus(t.status)] ?? STATUS_CONFIG.to_do;
  const module = t.module || detectSystemFromKey(t.jiraIssueKey);
  const mod = MODULE_COLORS[module] ?? MODULE_COLORS.default;
  const sla = formatSlaCountdown(t.slaBreachAt);
  const aiConfidence = getAiConfidence(t.metadata);
  const aiLabel = getAiLabel(t.metadata);
  const isEscalated = t.slaRisk === "breached" || (t.metadata as Record<string, unknown>)?.escalated === true;

  return (
    <tr onClick={onClick} className="cursor-pointer transition-colors hover:bg-muted/40 group">
      <td className="px-4 py-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-primary">{t.jiraIssueKey}</span>
            {isEscalated && <Badge variant="destructive" className="h-5 text-[10px] px-1.5">Escalated</Badge>}
          </div>
          <span className="text-sm font-medium leading-snug group-hover:text-primary transition-colors line-clamp-1">
            {cleanSummary(t.summary)}
          </span>
        </div>
      </td>

      <td className="px-3 py-3">
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t.customerName}</span>
          <div className="flex items-center gap-1">
            <Badge variant="outline" className={`h-5 text-[10px] px-1.5 border-0 ${mod.bg}`}>{mod.label}</Badge>
            {t.issueSubCategory && (
              <Badge variant="outline" className="h-5 text-[10px] px-1.5 text-muted-foreground">{t.issueSubCategory}</Badge>
            )}
          </div>
        </div>
      </td>

      <td className="px-3 py-3"><span className="text-sm">{t.issueType}</span></td>

      <td className="px-3 py-3">
        <div className={`inline-flex items-center gap-1 ${pr.color}`}>
          {pr.icon}
          <span className="text-xs font-medium">{pr.label}</span>
        </div>
      </td>

      <td className="px-3 py-3">
        {sla ? (
          <div className="flex flex-col gap-0.5">
            <div className={`flex items-center gap-1 text-xs font-medium ${sla.color}`}>
              {sla.urgent ? <AlertTriangle className="h-3 w-3" /> : <Timer className="h-3 w-3" />}
              {sla.text}
            </div>
            {t.slaRisk && (
              <span className={`text-[10px] ${t.slaRisk === "breached" ? "text-red-500" : t.slaRisk === "at_risk" ? "text-orange-500" : "text-emerald-500"}`}>
                {t.slaRisk === "breached" ? "Breached" : t.slaRisk === "at_risk" ? "At Risk" : "On Track"}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">-</span>
        )}
      </td>

      <td className="px-3 py-3">
        <Badge variant="outline" className={`gap-1 border-0 text-[11px] font-medium ${st.color} ${st.bg}`}>{st.label}</Badge>
      </td>

      <td className="px-3 py-3">
        {aiConfidence != null ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold tabular-nums">{Math.round(aiConfidence * 100)}%</span>
              <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full rounded-full ${aiConfidence > 0.7 ? "bg-emerald-500" : aiConfidence > 0.4 ? "bg-amber-500" : "bg-red-500"}`}
                  style={{ width: `${aiConfidence * 100}%` }}
                />
              </div>
            </div>
            {aiLabel && (
              <span className={`text-[10px] ${aiLabel === "handled" ? "text-emerald-600" : aiLabel === "suggested" ? "text-blue-600" : "text-muted-foreground"}`}>
                <Bot className="mr-0.5 inline h-3 w-3" />
                {aiLabel === "handled" ? "AI handled" : aiLabel === "suggested" ? "AI suggested" : aiLabel}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">-</span>
        )}
      </td>

      <td className="px-3 py-3">
        <span className="text-xs text-muted-foreground">{formatRelative(t.updatedAt)}</span>
      </td>

      <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity" aria-label="Ticket actions">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onClick={onClick}>Xem chi tiết</DropdownMenuItem>
            <DropdownMenuItem onClick={() => window.open(`${JIRA_DOMAIN}/browse/${t.jiraIssueKey}`, "_blank")}>
              Mở trong Jira
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}
