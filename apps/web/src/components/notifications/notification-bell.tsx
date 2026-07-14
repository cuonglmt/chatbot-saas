import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, AlertTriangle, AlertOctagon, Info, CheckCheck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { notificationsApi } from "@/lib/api";
import type { Notification } from "@/lib/api-types";
import { cn } from "@/lib/utils";

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.round(h / 24)} ngày trước`;
}

const SEVERITY_ICON = {
  critical: { Icon: AlertOctagon, className: "text-red-600 bg-red-100" },
  warning: { Icon: AlertTriangle, className: "text-amber-600 bg-amber-100" },
  info: { Icon: Info, className: "text-blue-600 bg-blue-100" },
} as const;

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: unread } = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: () => notificationsApi.unreadCount(),
    refetchInterval: 30_000, // poll (no websocket); matches app-wide polling pattern
    refetchOnWindowFocus: true,
  });

  const { data: items, isLoading } = useQuery({
    queryKey: ["notifications", "list"],
    queryFn: () => notificationsApi.list({ limit: 20 }),
    enabled: open, // only fetch the list when the popover is opened
  });

  const count = unread?.count ?? 0;

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["notifications"] });

  const handleClick = async (n: Notification) => {
    if (!n.readAt) {
      await notificationsApi.markRead(n.id).catch(() => {});
      invalidate();
    }
    setOpen(false);
    if (n.entityType === "ticket" && n.entityId) {
      navigate({ to: "/tickets/$id", params: { id: n.entityId } });
    }
  };

  const handleReadAll = async () => {
    await notificationsApi.readAll().catch(() => {});
    invalidate();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="relative grid h-9 w-9 place-items-center rounded-full outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Thông báo${count > 0 ? ` (${count} chưa đọc)` : ""}`}
        >
          <Bell className="h-[18px] w-[18px] text-foreground/80" />
          {count > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full border-2 border-background bg-red-500 px-1 text-[10px] font-bold leading-none text-white">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <span className="text-sm font-semibold">Thông báo</span>
          {count > 0 && (
            <button
              onClick={handleReadAll}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Đọc tất cả
            </button>
          )}
        </div>

        <ScrollArea className="max-h-[400px]">
          {isLoading ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">Đang tải…</div>
          ) : !items || items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
              <Bell className="h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">Chưa có thông báo nào</p>
            </div>
          ) : (
            <ul className="divide-y">
              {items.map((n) => {
                const sev = SEVERITY_ICON[n.severity] ?? SEVERITY_ICON.info;
                const Icon = sev.Icon;
                return (
                  <li key={n.id}>
                    <button
                      onClick={() => handleClick(n)}
                      className={cn(
                        "flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60",
                        !n.readAt && "bg-blue-50/60 dark:bg-blue-950/20",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-lg",
                          sev.className,
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold leading-snug">
                          {n.title}
                        </span>
                        {n.body && (
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                            {n.body}
                          </span>
                        )}
                        <span className="mt-1 block text-[11px] text-muted-foreground/80">
                          {relativeTime(n.createdAt)}
                        </span>
                      </span>
                      {!n.readAt && (
                        <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-blue-500" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>

        <div className="border-t px-4 py-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs"
            onClick={() => {
              setOpen(false);
              navigate({ to: "/sla" });
            }}
          >
            Xem bảng điều khiển SLA
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
