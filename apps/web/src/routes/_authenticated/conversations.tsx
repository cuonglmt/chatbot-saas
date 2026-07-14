import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Search,
  Sparkles,
  Inbox,
  Hash,
  Ticket,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { apiRequest } from "@/lib/api-client";
import type { ChatwootConversation, PaginatedResponse } from "@/lib/api-types";

export const Route = createFileRoute("/_authenticated/conversations")({
  component: ConversationsLayout,
});

type StatusFilter = "all" | "open" | "pending" | "resolved";

const STATUS_DOT: Record<string, string> = {
  open: "bg-emerald-500",
  pending: "bg-amber-500",
  resolved: "bg-slate-400",
  snoozed: "bg-blue-500",
};
const STATUS_BADGE: Record<string, string> = {
  open: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  resolved: "border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-400",
  snoozed: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400",
};

const INBOX_NAMES: Record<string, string> = {
  "2": "STM Prod",
  "3": "SWM Prod",
  "4": "Gosmartlog",
  "6": "COS Stage",
  "7": "SWM Stage",
  "10": "Zalo SWM",
  "11": "Zalo STM",
  "12": "Zalo COS",
  "13": "Superset",
};

function formatRelative(iso: string | null) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d`;
  return `${Math.round(d / 30)}mo`;
}

function initials(name: string | null) {
  if (!name) return "?";
  return name
    .split(/[-\s]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

function ConversationsLayout() {
  const childMatch = useMatch({ from: "/_authenticated/conversations/$id", shouldThrow: false });
  if (childMatch) return <Outlet />;
  return <ConversationsList />;
}

function ConversationsList() {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ["conversations", { page, status: tab, search: q }],
    queryFn: () =>
      apiRequest<PaginatedResponse<ChatwootConversation>>("/api/v1/conversations", {
        query: {
          page,
          pageSize: 20,
          status: tab === "all" ? undefined : tab,
          search: q || undefined,
        },
      }),
  });

  const conversations = data?.data ?? [];
  const pagination = data?.pagination;
  const total = pagination?.total ?? 0;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Conversations</h1>
          <p className="text-sm text-muted-foreground">{total} conversations from Chatwoot</p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search contacts..."
            className="pl-9"
          />
        </div>
      </div>

      {/* Tabs + Count badges */}
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as StatusFilter);
          setPage(1);
        }}
      >
        <TabsList className="h-9">
          <TabsTrigger value="all" className="text-xs">
            All
          </TabsTrigger>
          <TabsTrigger value="open" className="text-xs gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Open
          </TabsTrigger>
          <TabsTrigger value="pending" className="text-xs gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Pending
          </TabsTrigger>
          <TabsTrigger value="resolved" className="text-xs gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" /> Resolved
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Conversation List */}
      <div className="rounded-xl border bg-card shadow-sm">
        {isLoading ? (
          <div className="flex justify-center py-16">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16">
            <Inbox className="h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No conversations found</p>
          </div>
        ) : (
          <div className="divide-y">
            {conversations.map((c) => {
              const name = c.contact?.name ?? "Unknown";
              const sub = c.contact?.email || c.contact?.phoneNumber || null;
              const inboxName = INBOX_NAMES[c.chatwootInboxId] ?? null;
              return (
                <Link
                  key={c.id}
                  to="/conversations/$id"
                  params={{ id: c.id }}
                  className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 cursor-pointer"
                >
                  {/* Avatar with status dot */}
                  <div className="relative shrink-0">
                    <Avatar className="h-10 w-10">
                      <AvatarFallback className="text-xs font-medium bg-primary/10 text-primary">
                        {initials(name)}
                      </AvatarFallback>
                    </Avatar>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card ${STATUS_DOT[c.status] ?? "bg-slate-400"}`}
                    />
                  </div>

                  {/* Content */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium group-hover:text-primary transition-colors">
                        {name}
                      </span>
                      {c.aiConfidenceAvg != null && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-600 dark:text-violet-400">
                          <Sparkles className="h-2.5 w-2.5" />
                          {Math.round(c.aiConfidenceAvg * 100)}%
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                      {sub && <span className="truncate">{sub}</span>}
                      {!sub && (
                        <span className="flex items-center gap-1">
                          <Hash className="h-3 w-3" />
                          {c.chatwootConversationId}
                        </span>
                      )}
                      {inboxName && (
                        <>
                          <span className="text-border">·</span>
                          <span className="truncate">{inboxName}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right side */}
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {formatRelative(c.lastMessageAt)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {c.jiraIssueKey && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-orange-500/10 px-1.5 py-0.5 text-[10px] font-mono text-orange-600 dark:text-orange-400">
                          <Ticket className="h-2.5 w-2.5" />
                          {c.jiraIssueKey}
                        </span>
                      )}
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${STATUS_BADGE[c.status] ?? ""}`}
                      >
                        {c.status}
                      </Badge>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Showing {(page - 1) * (pagination.pageSize ?? 20) + 1}-
            {Math.min(page * (pagination.pageSize ?? 20), total)} of {total}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            {Array.from({ length: Math.min(5, pagination.totalPages) }, (_, i) => {
              const start = Math.max(1, Math.min(page - 2, pagination.totalPages - 4));
              const p = start + i;
              if (p > pagination.totalPages) return null;
              return (
                <Button
                  key={p}
                  variant={p === page ? "default" : "outline"}
                  size="icon"
                  className="h-8 w-8 text-xs"
                  onClick={() => setPage(p)}
                >
                  {p}
                </Button>
              );
            })}
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
