import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { ticketsApi } from "@/lib/api";

export const Route = createFileRoute("/_authenticated/triggers")({
  component: TriggersPage,
});

interface TriggerRule {
  id: string;
  name: string;
  condition: string;
  enabled: boolean;
  defaultPriority: string;
  defaultAssignee?: string;
}

function configToRules(config: Record<string, unknown>): TriggerRule[] {
  if (Array.isArray(config.rules)) {
    return config.rules as TriggerRule[];
  }
  // Derive a single synthetic rule from flat config fields
  const keywords = Array.isArray(config.autoCreateOnKeywords)
    ? (config.autoCreateOnKeywords as string[])
    : [];
  const confidence = typeof config.minConfidence === "number" ? config.minConfidence : 0.7;
  return [
    {
      id: "auto-ticket",
      name: "Auto-ticket on AI match",
      condition:
        keywords.length > 0
          ? `keywords: ${keywords.join(", ")} · confidence ≥ ${Math.round(confidence * 100)}%`
          : `AI confidence ≥ ${Math.round(confidence * 100)}%`,
      enabled: config.enabled !== false,
      defaultPriority: (config.defaultPriority as string) ?? "medium",
      defaultAssignee: (config.defaultAssignee as string) ?? undefined,
    },
  ];
}

function TriggersPage() {
  const queryClient = useQueryClient();
  const [rules, setRules] = useState<TriggerRule[]>([]);

  const { data: triggerConfig, isLoading } = useQuery({
    queryKey: ["tickets", "triggerConfig"],
    queryFn: () => ticketsApi.triggerConfig(),
  });

  useEffect(() => {
    if (triggerConfig) {
      setRules(configToRules(triggerConfig as Record<string, unknown>));
    }
  }, [triggerConfig]);

  const toggleRule = async (id: string, enabled: boolean) => {
    setRules((rs) => rs.map((r) => (r.id === id ? { ...r, enabled } : r)));
    try {
      const cfg = triggerConfig as Record<string, unknown> | undefined;
      await ticketsApi.updateTriggerConfig({ ...(cfg ?? {}), enabled });
      await queryClient.invalidateQueries({ queryKey: ["tickets", "triggerConfig"] });
      toast.success(`Rule ${enabled ? "enabled" : "disabled"}`);
    } catch {
      // Revert optimistic update
      setRules((rs) => rs.map((r) => (r.id === id ? { ...r, enabled: !enabled } : r)));
      toast.error("Failed to update rule");
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Auto-creation triggers</h1>
          <p className="text-sm text-muted-foreground">
            Rules that convert conversations into Jira tickets automatically.
          </p>
        </div>
        <Button onClick={() => toast.info("New rule builder coming soon")}>
          <Plus className="h-4 w-4" /> New rule
        </Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}

      <div className="grid gap-4">
        {rules.map((r) => (
          <Card key={r.id}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle className="text-base">{r.name}</CardTitle>
                <p className="mt-1 font-mono text-xs text-muted-foreground">{r.condition}</p>
              </div>
              <Switch checked={r.enabled} onCheckedChange={(v) => toggleRule(r.id, v)} />
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2 text-xs">
              <Badge variant="outline">Priority: {r.defaultPriority}</Badge>
              {r.defaultAssignee && <Badge variant="outline">Assignee: {r.defaultAssignee}</Badge>}
              <Badge variant={r.enabled ? "default" : "secondary"}>
                {r.enabled ? "Active" : "Paused"}
              </Badge>
            </CardContent>
          </Card>
        ))}

        {!isLoading && rules.length === 0 && (
          <p className="py-12 text-center text-sm text-muted-foreground">
            No trigger rules configured yet.
          </p>
        )}
      </div>
    </div>
  );
}
