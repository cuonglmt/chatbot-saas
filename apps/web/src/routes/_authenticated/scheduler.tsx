import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Play, Pause, RefreshCw, Clock } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { schedulerApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/scheduler")({ component: SchedulerPage });

function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function SchedulerPage() {
  const [running, setRunning] = useState(false);
  const qc = useQueryClient();

  const { data: status, isLoading } = useQuery({
    queryKey: ["scheduler-status"],
    queryFn: () => schedulerApi.status(),
    refetchInterval: 30000,
  });

  const trigger = async () => {
    setRunning(true);
    try {
      await schedulerApi.trigger();
      await qc.invalidateQueries({ queryKey: ["scheduler-status"] });
      toast.success("Scheduler triggered", { description: "Run started in background" });
    } catch {
      toast.error("Failed to trigger scheduler");
    } finally {
      setRunning(false);
    }
  };

  const toggleEnabled = async (enabled: boolean) => {
    try {
      await schedulerApi.enable(enabled);
      await qc.invalidateQueries({ queryKey: ["scheduler-status"] });
      toast.success(enabled ? "Scheduler enabled" : "Scheduler disabled");
    } catch {
      toast.error("Failed to update scheduler");
    }
  };

  if (isLoading) {
    return <div className="p-6 text-muted-foreground">Loading scheduler status…</div>;
  }

  // Backend returns { ticketScheduler, chatwootSync } or flat object (backward compat)
  const raw = status as Record<string, unknown> | undefined;
  const ts = (raw?.ticketScheduler ?? raw) as typeof status;
  const syncStatus = raw?.chatwootSync as { enabled?: boolean; lastRunAt?: string; lastRunResult?: { synced: number; errors: number } } | undefined;
  const lastResult = ts?.lastRunResult;

  return (
    <div className="space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Scheduler & Automation</h1>
          <p className="text-sm text-muted-foreground">
            Background jobs that scan conversations and create tickets.
          </p>
        </div>
        <Button onClick={trigger} disabled={running || !ts?.enabled}>
          <RefreshCw className={`mr-2 h-4 w-4 ${running ? "animate-spin" : ""}`} />
          {running ? "Running…" : "Run now"}
        </Button>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2">
              {ts?.enabled ? (
                <Badge className="bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/15">
                  <Play className="mr-1 h-3 w-3" />
                  Enabled
                </Badge>
              ) : (
                <Badge variant="secondary">
                  <Pause className="mr-1 h-3 w-3" />
                  Disabled
                </Badge>
              )}
              {ts?.cronExpression && (
                <span className="text-xs text-muted-foreground">{ts?.cronExpression}</span>
              )}
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="enabled" className="text-sm">
                Auto-run
              </Label>
              <Switch
                id="enabled"
                checked={ts?.enabled ?? false}
                onCheckedChange={toggleEnabled}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Last run</CardTitle>
          </CardHeader>
          <CardContent>
            {ts?.lastRunAt ? (
              <>
                <div className="flex items-center gap-2 text-lg font-semibold">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  {formatRelative(ts!.lastRunAt!)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(ts!.lastRunAt!).toLocaleString()}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Never run</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Next run</CardTitle>
          </CardHeader>
          <CardContent>
            {ts?.nextRunAt ? (
              <>
                <div className="flex items-center gap-2 text-lg font-semibold">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  in{" "}
                  {Math.max(
                    0,
                    Math.round((new Date(ts!.nextRunAt!).getTime() - Date.now()) / 60000),
                  )}
                  m
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(ts!.nextRunAt!).toLocaleString()}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">—</p>
            )}
          </CardContent>
        </Card>
      </div>

      {lastResult && (
        <div className="grid gap-4 md:grid-cols-4">
          {[
            { label: "Processed", value: lastResult.processed, tone: "text-foreground" },
            { label: "Created", value: lastResult.created, tone: "text-emerald-600" },
            { label: "Skipped", value: lastResult.skipped, tone: "text-muted-foreground" },
            { label: "Failed", value: lastResult.failed, tone: "text-rose-600" },
          ].map((s) => (
            <Card key={s.label}>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium uppercase text-muted-foreground">
                  {s.label}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-semibold ${s.tone}`}>{s.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!lastResult && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            No run result yet. Trigger a run or wait for the next scheduled execution.
          </CardContent>
        </Card>
      )}

      {syncStatus && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Chatwoot Sync (tự động mỗi 10 phút)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-6 text-sm">
            <div>
              <span className="text-muted-foreground">Status: </span>
              <Badge variant={syncStatus.enabled ? "default" : "secondary"}>
                {syncStatus.enabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
            <div>
              <span className="text-muted-foreground">Last sync: </span>
              {syncStatus.lastRunAt ? formatRelative(syncStatus.lastRunAt) : "Never"}
            </div>
            {syncStatus.lastRunResult && (
              <>
                <div>
                  <span className="text-muted-foreground">Synced: </span>
                  <span className="font-semibold text-emerald-600">{syncStatus.lastRunResult.synced}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Errors: </span>
                  <span className="font-semibold text-rose-600">{syncStatus.lastRunResult.errors}</span>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
