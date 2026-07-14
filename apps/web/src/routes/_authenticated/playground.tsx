import { createFileRoute } from "@tanstack/react-router";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  Send,
  Bot,
  User,
  Sparkles,
  Loader2,
  Ticket,
  BookOpen,
  Plus,
  MessageSquare,
  Trash2,
  Clock,
  ChevronLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiRequest } from "@/lib/api-client";

export const Route = createFileRoute("/_authenticated/playground")({ component: PlaygroundPage });

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
  confidence?: string;
  sources?: Array<{ content: string; similarity: number }>;
  shouldCreateTicket?: boolean;
  ms?: number;
}

interface SavedChat {
  id: string;
  title: string;
  inbox: string;
  system: string;
  messages: ChatMsg[];
  createdAt: string;
  updatedAt: string;
}

interface ChatResponse {
  reply: string;
  confidence: string;
  sources: Array<{ title: string; content: string; similarity: number }>;
  shouldCreateTicket: boolean;
  ticketReason?: string;
  performanceMs: number;
}

const SYSTEMS = [
  {
    value: "COS",
    label: "COS Stage",
    desc: "Container Operating System",
    color: "bg-orange-500",
    inbox: 6,
  },
  { value: "COS", label: "Zalo OA - COS", desc: "COS via Zalo", color: "bg-orange-400", inbox: 12 },
  {
    value: "STM",
    label: "STM Production",
    desc: "Smart Transport Management",
    color: "bg-blue-500",
    inbox: 2,
  },
  { value: "STM", label: "Zalo OA - STM", desc: "STM via Zalo", color: "bg-blue-400", inbox: 11 },
  {
    value: "SWM",
    label: "SWM Production",
    desc: "Smart Warehouse Management",
    color: "bg-emerald-500",
    inbox: 3,
  },
  { value: "SWM", label: "SWM Stage", desc: "SWM Staging", color: "bg-emerald-400", inbox: 7 },
  {
    value: "SWM",
    label: "Zalo OA - SWM",
    desc: "SWM via Zalo",
    color: "bg-emerald-300",
    inbox: 10,
  },
  {
    value: "default",
    label: "Gosmartlog",
    desc: "General support",
    color: "bg-slate-500",
    inbox: 4,
  },
  { value: "default", label: "Superset", desc: "BI & Reports", color: "bg-violet-500", inbox: 13 },
];

const CONFIDENCE_STYLE: Record<string, { bg: string; text: string }> = {
  high: { bg: "bg-emerald-500/10", text: "text-emerald-700 dark:text-emerald-400" },
  medium: { bg: "bg-amber-500/10", text: "text-amber-700 dark:text-amber-400" },
  low: { bg: "bg-red-500/10", text: "text-red-700 dark:text-red-400" },
  no_match: { bg: "bg-slate-500/10", text: "text-slate-600" },
};

const STORAGE_KEY = "playground-chats";

function loadChats(): SavedChat[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}
function saveChats(chats: SavedChat[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
}

function PlaygroundPage() {
  const [selectedInbox, setSelectedInbox] = useState("3");
  const system = SYSTEMS.find((s) => String(s.inbox) === selectedInbox)?.value || "default";
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [loading, setLoading] = useState(false);
  const [savedChats, setSavedChats] = useState<SavedChat[]>(loadChats);
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  // Auto-save current chat
  const persistChat = useCallback(
    (msgs: ChatMsg[]) => {
      if (msgs.length === 0) return;
      const chats = loadChats();
      const firstUserMsg = msgs.find((m) => m.role === "user")?.content || "New chat";
      const title = firstUserMsg.substring(0, 50);

      if (activeChat) {
        const idx = chats.findIndex((c) => c.id === activeChat);
        if (idx >= 0) {
          chats[idx].messages = msgs;
          chats[idx].updatedAt = new Date().toISOString();
          chats[idx].title = title;
        }
      } else {
        const id = crypto.randomUUID();
        chats.unshift({
          id,
          title,
          inbox: selectedInbox,
          system,
          messages: msgs,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        setActiveChat(id);
      }
      saveChats(chats);
      setSavedChats(chats);
    },
    [activeChat, selectedInbox, system],
  );

  const send = async () => {
    const msg = input.trim();
    if (!msg || loading) return;

    const userMsg: ChatMsg = { role: "user", content: msg };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setLoading(true);

    try {
      const history = messages.map((m) => ({ role: m.role, content: m.content }));
      const res = await apiRequest<ChatResponse>("/api/v1/chat/playground", {
        method: "POST",
        body: { message: msg, system, history },
      });
      const botMsg: ChatMsg = {
        role: "assistant",
        content: res.reply,
        confidence: res.confidence,
        sources: res.sources,
        shouldCreateTicket: res.shouldCreateTicket,
        ms: res.performanceMs,
      };
      const final = [...newMessages, botMsg];
      setMessages(final);
      persistChat(final);
    } catch {
      const errMsgs = [
        ...newMessages,
        { role: "assistant" as const, content: "Lỗi kết nối. Vui lòng thử lại." },
      ];
      setMessages(errMsgs);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const newChat = () => {
    setMessages([]);
    setActiveChat(null);
    setInput("");
    inputRef.current?.focus();
  };

  const loadChat = (chat: SavedChat) => {
    setMessages(chat.messages);
    setActiveChat(chat.id);
    setSelectedInbox(chat.inbox);
  };

  const deleteChat = (id: string) => {
    const chats = loadChats().filter((c) => c.id !== id);
    saveChats(chats);
    setSavedChats(chats);
    if (activeChat === id) newChat();
  };

  const clearAll = () => {
    saveChats([]);
    setSavedChats([]);
    newChat();
  };

  const sysConfig = SYSTEMS.find((s) => String(s.inbox) === selectedInbox) ?? SYSTEMS[4];

  return (
    <div className="flex h-[calc(100vh-3.5rem)]">
      {/* Sidebar - chat history */}
      {sidebarOpen && (
        <div className="w-64 shrink-0 border-r bg-muted/30 flex flex-col">
          <div className="flex items-center justify-between p-3 border-b">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              History
            </span>
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={newChat}
                title="New chat"
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
              {savedChats.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-red-500"
                  onClick={clearAll}
                  title="Clear all"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {savedChats.length === 0 ? (
              <p className="p-4 text-center text-xs text-muted-foreground">No saved chats</p>
            ) : (
              savedChats.map((chat) => {
                const sys = SYSTEMS.find((s) => String(s.inbox) === chat.inbox);
                const isActive = chat.id === activeChat;
                return (
                  <div
                    key={chat.id}
                    onClick={() => loadChat(chat)}
                    className={`group flex items-start gap-2 px-3 py-2.5 cursor-pointer border-b border-border/50 transition-colors ${isActive ? "bg-primary/5" : "hover:bg-muted/50"}`}
                  >
                    <MessageSquare
                      className={`h-3.5 w-3.5 mt-0.5 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground"}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-xs font-medium ${isActive ? "text-primary" : ""}`}
                      >
                        {chat.title}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${sys?.color || "bg-slate-400"}`}
                        />
                        <span className="text-[10px] text-muted-foreground">
                          {sys?.label || "Unknown"}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          · {chat.messages.length} msgs
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteChat(chat.id);
                      }}
                      className="hidden group-hover:block shrink-0 text-muted-foreground hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Main chat area */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              {sidebarOpen ? <ChevronLeft className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
            </Button>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10">
              <Bot className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-sm font-semibold">AI Chatbot Playground</h1>
              <p className="text-xs text-muted-foreground">Test RAG search + LLM responses</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Select value={selectedInbox} onValueChange={setSelectedInbox}>
              <SelectTrigger className="h-8 w-52">
                <span className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${sysConfig.color}`} />
                  <SelectValue />
                </span>
              </SelectTrigger>
              <SelectContent>
                {SYSTEMS.map((s) => (
                  <SelectItem key={s.inbox} value={String(s.inbox)}>
                    <span className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${s.color}`} />
                      <span className="font-medium">{s.label}</span>
                      <span className="text-xs text-muted-foreground">{s.desc}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={newChat}
              title="New chat"
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto bg-muted/20 px-4 py-4">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
              <div className="grid h-16 w-16 place-items-center rounded-2xl bg-primary/10">
                <Sparkles className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h2 className="text-lg font-semibold">SLG Chatbot Playground</h2>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                  Chọn hệ thống ({sysConfig.label}) rồi nhập câu hỏi.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  "Hướng dẫn tạo đơn nhập hàng",
                  "Lỗi không quét được QR code",
                  "Cách tạo booking container reuse",
                  "Phân quyền user trên hệ thống",
                ].map((q) => (
                  <button
                    key={q}
                    onClick={() => {
                      setInput(q);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full border bg-card px-3 py-1.5 text-xs hover:bg-muted transition-colors cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mx-auto max-w-3xl space-y-4">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div className={`max-w-[85%] ${m.role === "user" ? "pl-8" : "pr-8"}`}>
                  <div
                    className={`mb-1 flex items-center gap-1.5 text-[10px] font-medium ${m.role === "user" ? "justify-end text-muted-foreground" : "text-primary"}`}
                  >
                    {m.role === "assistant" && <Bot className="h-3 w-3" />}
                    {m.role === "assistant" ? `AI Bot (${sysConfig.label})` : "You"}
                    {m.role === "user" && <User className="h-3 w-3" />}
                  </div>
                  <div
                    className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${m.role === "user" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-card border shadow-sm"}`}
                  >
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  </div>
                  {m.role === "assistant" && m.confidence && (
                    <div className="mt-2 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${CONFIDENCE_STYLE[m.confidence]?.bg} ${CONFIDENCE_STYLE[m.confidence]?.text}`}
                        >
                          KB: {m.confidence}
                        </Badge>
                        {m.ms && (
                          <span className="text-[10px] text-muted-foreground">
                            {(m.ms / 1000).toFixed(1)}s
                          </span>
                        )}
                        {m.shouldCreateTicket && (
                          <Badge
                            variant="outline"
                            className="gap-1 border-orange-500/30 bg-orange-500/10 text-[10px] text-orange-600"
                          >
                            <Ticket className="h-2.5 w-2.5" /> Needs ticket
                          </Badge>
                        )}
                      </div>
                      {m.sources && m.sources.length > 0 && (
                        <details className="group">
                          <summary className="flex cursor-pointer items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground">
                            <BookOpen className="h-3 w-3" /> {m.sources.length} sources
                          </summary>
                          <div className="mt-1 space-y-1">
                            {m.sources.map((s, j) => (
                              <div
                                key={j}
                                className="rounded-md bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground"
                              >
                                <span className="font-medium">
                                  {(s.similarity * 100).toFixed(0)}%
                                </span>{" "}
                                · {s.content.substring(0, 100)}...
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Searching KB ({sysConfig.label})...</span>
              </div>
            )}
          </div>
        </div>

        {/* Input */}
        <div className="border-t bg-background px-4 py-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="mx-auto flex max-w-3xl items-center gap-2"
          >
            <div className="flex items-center gap-1 rounded-md bg-muted px-2 py-1">
              <span className={`h-2 w-2 rounded-full ${sysConfig.color}`} />
              <span className="text-xs font-medium">{sysConfig.label}</span>
            </div>
            <Input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Hỏi về ${sysConfig.desc}...`}
              className="flex-1"
              disabled={loading}
              autoFocus
            />
            <Button type="submit" size="icon" disabled={!input.trim() || loading}>
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
