import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useRef, useEffect, useState } from "react";
import {
  ArrowLeft,
  Sparkles,
  Ticket as TicketIcon,
  User as UserIcon,
  Phone,
  Mail,
  Hash,
  Clock,
  Bot,
  MessageCircle,
  Inbox,
  Shield,
  Send,
  Loader2,
  BookOpen,
  Headset,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { apiRequest } from "@/lib/api-client";
import type { ChatwootConversation, ChatwootMessage } from "@/lib/api-types";

export const Route = createFileRoute("/_authenticated/conversations/$id")({
  component: ConversationDetail,
});

const INBOX_NAMES: Record<string, string> = {
  "2": "STM Production",
  "3": "SWM Production",
  "4": "Gosmartlog",
  "6": "COS Stage",
  "7": "SWM Stage",
  "10": "Zalo OA - SWM",
  "11": "Zalo OA - STM",
  "12": "Zalo OA - COS",
  "13": "Superset",
};

const INBOX_SYSTEM: Record<string, string> = {
  "2": "STM", "3": "SWM", "6": "COS", "7": "SWM",
  "10": "SWM", "11": "STM", "12": "COS",
};

interface AiReply {
  content: string;
  confidence?: string;
  sources?: Array<{ content: string; similarity: number }>;
  ms?: number;
}

const STATUS_BADGE: Record<string, string> = {
  open: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  resolved: "border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-400",
};

function formatTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateSep(iso: string) {
  return new Date(iso).toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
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

function ConversationDetail() {
  const { id } = useParams({ from: "/_authenticated/conversations/$id" });
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [aiQuery, setAiQuery] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState<AiReply | null>(null);

  const { data: convo, isLoading } = useQuery({
    queryKey: ["conversation", id],
    queryFn: () =>
      apiRequest<ChatwootConversation & { messages: ChatwootMessage[] }>(
        `/api/v1/conversations/${id}`,
      ),
  });

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [convo?.messages]);

  const askAi = async () => {
    const q = aiQuery.trim();
    if (!q || aiLoading) return;
    setAiLoading(true);
    setAiReply(null);
    try {
      const res = await apiRequest<{
        reply: string;
        confidence: string;
        sources: Array<{ content: string; similarity: number }>;
        performanceMs: number;
      }>("/api/v1/chat/playground", {
        method: "POST",
        body: { message: q, conversationId: id },
      });
      setAiReply({
        content: res.reply,
        confidence: res.confidence,
        sources: res.sources,
        ms: res.performanceMs,
      });
    } catch {
      setAiReply({ content: "Lỗi kết nối. Vui lòng thử lại." });
    } finally {
      setAiLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!convo) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] flex-col items-center justify-center gap-3">
        <MessageCircle className="h-10 w-10 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">Conversation not found</p>
        <Link to="/conversations">
          <Button variant="outline" size="sm">
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Back
          </Button>
        </Link>
      </div>
    );
  }

  const messages = convo.messages ?? [];
  const contactName = convo.contact?.name ?? "Unknown";
  const inboxName = INBOX_NAMES[convo.chatwootInboxId] ?? `Inbox ${convo.chatwootInboxId}`;

  // Group messages by date
  let lastDate = "";

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col lg:flex-row">
      {/* Chat Area */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Chat Header */}
        <div className="flex items-center gap-3 border-b px-4 py-3">
          <Link to="/conversations">
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <Avatar className="h-9 w-9 shrink-0">
            <AvatarFallback className="text-xs font-medium bg-primary/10 text-primary">
              {initials(contactName)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold">{contactName}</h2>
              <Badge
                variant="outline"
                className={`text-[10px] px-1.5 py-0 capitalize ${STATUS_BADGE[convo.status] ?? ""}`}
              >
                {convo.status}
              </Badge>
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {inboxName} · #{convo.chatwootConversationId} · {messages.length} messages
            </p>
          </div>
          {convo.jiraIssueKey && (
            <Badge
              variant="outline"
              className="shrink-0 gap-1 font-mono text-xs border-orange-500/30 bg-orange-500/10 text-orange-600"
            >
              <TicketIcon className="h-3 w-3" />
              {convo.jiraIssueKey}
            </Badge>
          )}
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto bg-muted/20 px-4 py-4">
          {messages.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <p className="text-sm text-muted-foreground">No messages in this conversation</p>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-1">
              {messages.map((m, i) => {
                const isCustomer = m.messageType === "incoming" || m.senderType === "contact";
                const isActivity = m.messageType === "activity" || m.messageType === "template";
                const isBot = !isCustomer && (m.senderType === "agent_bot" || !m.senderName);
                // Human agent / ASM reply (incl. those merged in from the Zalo group thread).
                const isAgent = !isCustomer && !isBot;
                const isZalo = m.source === "zalo-group";
                const msgDate = new Date(m.createdAt).toDateString();
                let showDateSep = false;
                if (msgDate !== lastDate) {
                  showDateSep = true;
                  lastDate = msgDate;
                }

                if (isActivity) {
                  return (
                    <div key={m.id}>
                      {showDateSep && <DateSeparator date={m.createdAt} />}
                      <div className="flex justify-center py-1">
                        <span className="rounded-full bg-muted px-3 py-1 text-[11px] text-muted-foreground">
                          {m.content}
                        </span>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={m.id}>
                    {showDateSep && <DateSeparator date={m.createdAt} />}
                    <div className={`flex ${isCustomer ? "justify-start" : "justify-end"} py-0.5`}>
                      <div className={`group relative max-w-[75%] ${isCustomer ? "pr-8" : "pl-8"}`}>
                        <div
                          className={`rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                            isCustomer
                              ? "rounded-bl-md bg-card border shadow-sm"
                              : isBot
                                ? "rounded-br-md bg-gradient-to-br from-violet-500/10 to-blue-500/10 border border-violet-500/20"
                                : "rounded-br-md bg-primary text-primary-foreground shadow-sm"
                          }`}
                        >
                          {/* Sender label */}
                          <div
                            className={`mb-0.5 flex items-center gap-1.5 text-[10px] font-medium ${
                              isCustomer
                                ? "text-muted-foreground"
                                : isBot
                                  ? "text-violet-600 dark:text-violet-400"
                                  : "text-primary-foreground/70"
                            }`}
                          >
                            {isBot && <Bot className="h-3 w-3" />}
                            {isCustomer && <UserIcon className="h-3 w-3" />}
                            {isAgent && <Headset className="h-3 w-3" />}
                            <span>
                              {m.senderName ||
                                (isCustomer ? contactName : isBot ? "AI Assistant" : "Agent")}
                            </span>
                            {isZalo && (
                              <span className="rounded bg-primary-foreground/15 px-1 text-[9px] font-normal">
                                Zalo
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap break-words">{m.content}</p>
                        </div>
                        <span
                          className={`mt-0.5 block text-[10px] tabular-nums text-muted-foreground/60 ${isCustomer ? "text-left" : "text-right"}`}
                        >
                          {formatTime(m.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* AI Ask - input bar */}
        <div className="border-t bg-background px-4 py-3">
          {aiReply && (
            <div className="mx-auto mb-3 max-w-3xl rounded-lg border bg-card p-3 shadow-sm">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium text-violet-600 dark:text-violet-400">
                <Bot className="h-3 w-3" />
                AI ({INBOX_SYSTEM[convo.chatwootInboxId] || "Auto"})
                {aiReply.confidence && (
                  <Badge variant="outline" className="ml-1 text-[9px] px-1 py-0">
                    {aiReply.confidence}
                  </Badge>
                )}
                {aiReply.ms && (
                  <span className="text-muted-foreground">{(aiReply.ms / 1000).toFixed(1)}s</span>
                )}
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{aiReply.content}</p>
              {aiReply.sources && aiReply.sources.length > 0 && (
                <details className="mt-2 group">
                  <summary className="flex cursor-pointer items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground">
                    <BookOpen className="h-3 w-3" /> {aiReply.sources.length} sources
                  </summary>
                  <div className="mt-1 space-y-1">
                    {aiReply.sources.map((s, j) => (
                      <div key={j} className="rounded-md bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground">
                        <span className="font-medium">{(s.similarity * 100).toFixed(0)}%</span> · {s.content.substring(0, 120)}...
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
          <form
            onSubmit={(e) => { e.preventDefault(); askAi(); }}
            className="mx-auto flex max-w-3xl items-center gap-2"
          >
            <div className="flex items-center gap-1 rounded-md bg-violet-500/10 px-2 py-1">
              <Bot className="h-3 w-3 text-violet-600" />
              <span className="text-xs font-medium text-violet-600">
                {INBOX_SYSTEM[convo.chatwootInboxId] || "AI"}
              </span>
            </div>
            <Input
              ref={inputRef}
              value={aiQuery}
              onChange={(e) => setAiQuery(e.target.value)}
              placeholder="Hỏi AI về conversation này..."
              className="flex-1"
              disabled={aiLoading}
            />
            <Button type="submit" size="icon" disabled={!aiQuery.trim() || aiLoading}>
              {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        </div>
      </div>

      {/* Sidebar */}
      <div className="w-full border-t lg:w-80 lg:border-l lg:border-t-0">
        <div className="overflow-y-auto p-4 space-y-4 lg:h-[calc(100vh-3.5rem)]">
          {/* Contact Card */}
          <div className="text-center">
            <Avatar className="mx-auto h-16 w-16">
              <AvatarFallback className="text-lg font-semibold bg-primary/10 text-primary">
                {initials(contactName)}
              </AvatarFallback>
            </Avatar>
            <h3 className="mt-2 text-sm font-semibold">{contactName}</h3>
            {convo.contact?.email && (
              <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground">
                <Mail className="h-3 w-3" />
                {convo.contact.email}
              </p>
            )}
            {convo.contact?.phoneNumber && (
              <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground">
                <Phone className="h-3 w-3" />
                {convo.contact.phoneNumber}
              </p>
            )}
          </div>

          <Separator />

          {/* Details */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Details
            </h4>
            <InfoRow icon={Hash} label="Conversation" value={`#${convo.chatwootConversationId}`} />
            <InfoRow icon={Inbox} label="Inbox" value={inboxName} />
            <InfoRow icon={Shield} label="Status">
              <Badge
                variant="outline"
                className={`text-[10px] capitalize ${STATUS_BADGE[convo.status] ?? ""}`}
              >
                {convo.status}
              </Badge>
            </InfoRow>
            {convo.priority && <InfoRow icon={Clock} label="Priority" value={convo.priority} />}
          </div>

          <Separator />

          {/* AI Metrics */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              AI Metrics
            </h4>
            <InfoRow icon={Bot} label="AI handled" value={String(convo.aiHandledCount)} />
            {convo.aiConfidenceAvg != null && (
              <InfoRow icon={Sparkles} label="Confidence">
                <span className="text-sm font-medium text-violet-600 dark:text-violet-400">
                  {Math.round(convo.aiConfidenceAvg * 100)}%
                </span>
              </InfoRow>
            )}
          </div>

          <Separator />

          {/* Ticket */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Jira Ticket
            </h4>
            {convo.jiraIssueKey ? (
              <div className="rounded-lg border border-orange-500/20 bg-orange-500/5 p-3 text-center">
                <TicketIcon className="mx-auto h-5 w-5 text-orange-500" />
                <p className="mt-1 font-mono text-sm font-semibold text-orange-600 dark:text-orange-400">
                  {convo.jiraIssueKey}
                </p>
                <p className="text-[10px] text-muted-foreground">Linked Jira ticket</p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-3 text-center">
                <p className="text-xs text-muted-foreground">
                  {convo.ticketCreated ? "Ticket created" : "No ticket yet"}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DateSeparator({ date }: { date: string }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="h-px flex-1 bg-border" />
      <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {formatDateSep(date)}
      </span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: React.ElementType;
  label: string;
  value?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        <span>{label}</span>
      </div>
      {children ?? <span className="text-xs font-medium">{value}</span>}
    </div>
  );
}
