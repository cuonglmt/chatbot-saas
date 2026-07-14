import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Ticket, ExternalLink, Loader2, ImageIcon, ChevronDown, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ticketsApi } from "@/lib/api";
import type { JiraTicket, ListTicketsQuery } from "@/lib/api-types";
import { ImageLightbox } from "@/components/image-lightbox";

export const Route = createFileRoute("/_authenticated/tickets-live")({
  component: TicketsLivePage,
});

const JIRA_BROWSE = "https://gosmartlog.atlassian.net/browse/";
const rawUrl = (id: string) => `/api/v1/attachments/${id}/raw`;
const PRIO: Record<string, string> = {
  Critical: "bg-red-100 text-red-700 border-red-200",
  High: "bg-red-100 text-red-700 border-red-200",
  Medium: "bg-amber-100 text-amber-700 border-amber-200",
  Low: "bg-slate-100 text-slate-600 border-slate-200",
};

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function TicketRow({ t }: { t: JiraTicket }) {
  const [open, setOpen] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);

  // Image attachments of this ticket's conversation. Fetched once per ticket and cached
  // (staleTime Infinity) so the list's 4s poll never re-triggers these.
  const { data: images = [] } = useQuery({
    queryKey: ["ticket-images", t.id],
    queryFn: () => ticketsApi.images(t.id),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });

  return (
    <div className="p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <a
          href={JIRA_BROWSE + t.jiraIssueKey}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 font-mono font-semibold text-blue-700 hover:underline"
        >
          {t.jiraIssueKey}
          <ExternalLink className="h-3 w-3" />
        </a>
        <Badge className={PRIO[t.priority] || ""}>{t.priority}</Badge>
        {t.module && <Badge variant="secondary">{t.module}</Badge>}
        {t.issueCategory && (
          <span className="text-xs text-muted-foreground">{t.issueCategory}</span>
        )}
        <span className="min-w-[180px] flex-1 truncate" title={t.summary}>
          {t.summary}
        </span>
        {images.length > 0 && (
          <button
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted"
            title="Phóng to ảnh + xem mô tả"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            {images.length}
            <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        )}
        <span className="max-w-[140px] truncate text-xs text-muted-foreground" title={t.customerName}>
          {t.customerName}
        </span>
        <Badge variant="outline">{t.status}</Badge>
        <span
          className="tabular-nums text-xs text-muted-foreground"
          title={new Date(t.createdAt).toLocaleString("vi-VN")}
        >
          {ago(t.createdAt)}
        </span>
      </div>

      {images.length > 0 && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap gap-2">
            {images.map((img, idx) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setLightbox(idx)}
                title="Bấm để phóng to"
                className="cursor-zoom-in"
              >
                <img
                  src={rawUrl(img.id)}
                  alt={img.fileName ?? "ảnh lỗi"}
                  loading="lazy"
                  // A non-image attachment 404s on /raw → hide it.
                  onError={(e) => ((e.currentTarget.style.display = "none"))}
                  className={`rounded border object-cover transition-all hover:opacity-90 ${
                    open ? "max-h-80 w-auto" : "h-16 w-16"
                  }`}
                />
              </button>
            ))}
          </div>
          {open && t.description && (
            <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs text-muted-foreground">
              {t.description}
            </pre>
          )}
        </div>
      )}

      <ImageLightbox
        images={images.map((img) => rawUrl(img.id))}
        index={lightbox}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}

const STATUS_OPTIONS = [
  { value: "all", label: "Mọi trạng thái" },
  { value: "open", label: "Open" },
  { value: "in progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "closed", label: "Closed" },
];
const MODULE_OPTIONS = [
  { value: "all", label: "Mọi hệ thống" },
  { value: "STM", label: "STM" },
  { value: "SWM", label: "SWM" },
  { value: "COS", label: "COS" },
  { value: "default", label: "General" },
];
const PRIORITY_OPTIONS = [
  { value: "all", label: "Mọi ưu tiên" },
  { value: "Highest", label: "Highest" },
  { value: "High", label: "High" },
  { value: "Medium", label: "Medium" },
  { value: "Low", label: "Low" },
  { value: "Lowest", label: "Lowest" },
];

function TicketsLivePage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [module, setModule] = useState("all");
  const [priority, setPriority] = useState("all");

  // Debounce the search box so typing doesn't refetch on every keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const hasFilters =
    debouncedSearch !== "" || status !== "all" || module !== "all" || priority !== "all";

  const queryParams = useMemo<ListTicketsQuery>(() => {
    const p: ListTicketsQuery = { sortBy: "createdAt", sortOrder: "desc", limit: 40 };
    if (debouncedSearch) p.search = debouncedSearch;
    if (status !== "all") p.status = status;
    if (module !== "all") p.module = module;
    if (priority !== "all") p.priority = priority;
    return p;
  }, [debouncedSearch, status, module, priority]);

  const { data, isFetching, error } = useQuery({
    queryKey: ["tickets-live", queryParams],
    queryFn: () => ticketsApi.list(queryParams),
    refetchInterval: 4000, // realtime: poll every 4s
    placeholderData: (prev) => prev, // keep old rows visible while a filtered refetch is in flight
  });

  const list: JiraTicket[] = data?.data ?? [];
  const total = data?.pagination?.total ?? list.length;

  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setModule("all");
    setPriority("all");
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <Ticket className="h-6 w-6 text-primary" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Ticket vừa tạo (realtime)</h1>
          <p className="text-sm text-muted-foreground">
            Ticket tự động tạo từ tin nhắn Zalo/Chatwoot — mới nhất ở trên, tự cập nhật mỗi 4s.
            Ticket có ảnh lỗi sẽ hiện thumbnail; bấm để phóng to + xem nội dung trích từ ảnh.
          </p>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {isFetching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
          )}
          live
        </span>
      </div>

      {/* Filter + search bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã ticket, tiêu đề, khách hàng…"
            className="h-9 pl-8"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Xóa tìm kiếm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-9 w-[150px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={module} onValueChange={setModule}>
          <SelectTrigger className="h-9 w-[150px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {MODULE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={priority} onValueChange={setPriority}>
          <SelectTrigger className="h-9 w-[140px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PRIORITY_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-9 gap-1 text-muted-foreground" onClick={clearFilters}>
            <X className="h-3.5 w-3.5" /> Xóa lọc
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {list.length}{total > list.length ? `/${total}` : ""} ticket
        </span>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          Không tải được danh sách ticket.
        </div>
      )}

      {list.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          {hasFilters ? "Không có ticket khớp bộ lọc." : "Chưa có ticket nào."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card divide-y">
          {list.map((t) => (
            <TicketRow key={t.id} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
