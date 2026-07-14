import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { RefreshCw, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { syncApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/sync")({ component: SyncPage });

function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function statusIcon(s: string) {
  if (s === "success") return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
  if (s === "partial") return <AlertTriangle className="h-4 w-4 text-amber-500" />;
  return <XCircle className="h-4 w-4 text-red-500" />;
}

function SyncPage() {
  const [triggering, setTriggering] = useState(false);
  const qc = useQueryClient();

  const { data: syncStatus } = useQuery({
    queryKey: ["sync-status"],
    queryFn: () => syncApi.status(),
    refetchInterval: 15000,
  });

  const { data: historyData, isLoading: historyLoading } = useQuery({
    queryKey: ["sync-history"],
    queryFn: () => syncApi.history(),
  });

  const { data: statsData } = useQuery({
    queryKey: ["sync-stats"],
    queryFn: () => syncApi.stats(),
  });

  const triggerSync = async () => {
    setTriggering(true);
    try {
      await syncApi.trigger();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["sync-status"] }),
        qc.invalidateQueries({ queryKey: ["sync-history"] }),
        qc.invalidateQueries({ queryKey: ["sync-stats"] }),
      ]);
      toast.success("Sync triggered", { description: "Sync job started in background" });
    } catch {
      toast.error("Failed to trigger sync");
    } finally {
      setTriggering(false);
    }
  };

  const history = historyData?.history ?? [];
  const stats = statsData?.statistics as Record<string, number> | undefined;

  const totalFetched =
    stats?.completed ??
    history.reduce((a, r: any) => a + (r.conversationsSync ?? r.conversationsFetched ?? 0), 0);
  const totalUpdated = history.reduce(
    (a, r: any) => a + (r.messagesSync ?? r.conversationsUpdated ?? 0),
    0,
  );
  const totalErrors =
    stats?.failed ??
    history.reduce(
      (a, r: any) => a + (Array.isArray(r.errors) ? r.errors.length : (r.errors ?? 0)),
      0,
    );

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sync controls</h1>
          <p className="text-sm text-muted-foreground">
            Chatwoot sync history and manual triggers.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {syncStatus?.isRunning && (
            <Badge className="bg-blue-500/15 text-blue-600 hover:bg-blue-500/15">
              <RefreshCw className="mr-1 h-3 w-3 animate-spin" />
              Syncing…
            </Badge>
          )}
          <Button disabled={triggering || syncStatus?.isRunning} onClick={triggerSync}>
            <RefreshCw className={`mr-2 h-4 w-4 ${triggering ? "animate-spin" : ""}`} />
            Trigger sync
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs uppercase text-muted-foreground">Total fetched</p>
          <p className="mt-1 text-2xl font-semibold">{totalFetched}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-muted-foreground">Updated</p>
          <p className="mt-1 text-2xl font-semibold">{totalUpdated}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-muted-foreground">Errors</p>
          <p className="mt-1 text-2xl font-semibold">{totalErrors}</p>
        </Card>
      </div>

      {historyData?.lastSuccessfulSync && (
        <p className="text-xs text-muted-foreground">
          Last successful sync:{" "}
          {formatRelative(
            typeof historyData.lastSuccessfulSync === "string"
              ? historyData.lastSuccessfulSync
              : ((historyData.lastSuccessfulSync as any).completedAt ??
                  (historyData.lastSuccessfulSync as any).startedAt),
          )}
        </p>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Sync history</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {historyLoading ? (
            <p className="p-4 text-sm text-muted-foreground">Loading history…</p>
          ) : history.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No sync history yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"></TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Conversations</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead>Messages</TableHead>
                  <TableHead>Errors</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell>{statusIcon(r.status)}</TableCell>
                    <TableCell className="text-sm">{formatRelative(r.startedAt)}</TableCell>
                    <TableCell className="text-sm">
                      {r.durationMs != null
                        ? `${(r.durationMs / 1000).toFixed(1)}s`
                        : r.completedAt
                          ? `${((new Date(r.completedAt).getTime() - new Date(r.startedAt).getTime()) / 1000).toFixed(1)}s`
                          : "—"}
                    </TableCell>
                    <TableCell>{r.conversationsSync ?? r.conversationsFetched ?? 0}</TableCell>
                    <TableCell>{r.messagesSync ?? r.conversationsUpdated ?? 0}</TableCell>
                    <TableCell>{r.messagesFetched ?? "—"}</TableCell>
                    <TableCell>
                      {Array.isArray(r.errors) ? r.errors.length : (r.errors ?? 0)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="capitalize">
                        {r.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
