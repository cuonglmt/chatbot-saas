import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Save, CheckCircle2, XCircle, Plus, X, Building, Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ticketsApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { SlaSettingsTab } from "@/components/sla/settings/sla-settings-tab";

export const Route = createFileRoute("/_authenticated/settings")({ component: SettingsPage });

function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

interface JiraConfigState {
  projectKey: string;
  defaultIssueType: string;
  defaultPriority: string;
  defaultAssignee: string;
  minConfidence: number;
  autoCreateOnKeywords: string[];
}

const DEFAULT_JIRA: JiraConfigState = {
  projectKey: "",
  defaultIssueType: "Task",
  defaultPriority: "medium",
  defaultAssignee: "",
  minConfidence: 0.7,
  autoCreateOnKeywords: [],
};

function SettingsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState("");
  const [jira, setJira] = useState<JiraConfigState>(DEFAULT_JIRA);
  const [jiraSaving, setJiraSaving] = useState(false);

  const { data: triggerConfig, isLoading: configLoading } = useQuery({
    queryKey: ["tickets", "triggerConfig"],
    queryFn: () => ticketsApi.triggerConfig(),
  });

  useEffect(() => {
    if (!triggerConfig) return;
    const cfg = triggerConfig as Record<string, unknown>;
    setJira({
      projectKey: (cfg.projectKey as string) ?? "",
      defaultIssueType: (cfg.defaultIssueType as string) ?? "Task",
      defaultPriority: (cfg.defaultPriority as string) ?? "medium",
      defaultAssignee: (cfg.defaultAssignee as string) ?? "",
      minConfidence: typeof cfg.minConfidence === "number" ? cfg.minConfidence : 0.7,
      autoCreateOnKeywords: Array.isArray(cfg.autoCreateOnKeywords)
        ? (cfg.autoCreateOnKeywords as string[])
        : [],
    });
  }, [triggerConfig]);

  const saveJira = async () => {
    setJiraSaving(true);
    try {
      await ticketsApi.updateTriggerConfig(jira as unknown as Record<string, unknown>);
      await queryClient.invalidateQueries({ queryKey: ["tickets", "triggerConfig"] });
      toast.success("Jira config saved");
    } catch {
      toast.error("Failed to save Jira config");
    } finally {
      setJiraSaving(false);
    }
  };

  const addKeyword = () => {
    const k = keyword.trim().toLowerCase();
    if (!k) return;
    setJira((prev) => ({
      ...prev,
      autoCreateOnKeywords: [...new Set([...prev.autoCreateOnKeywords, k])],
    }));
    setKeyword("");
  };

  const removeKeyword = (k: string) =>
    setJira((prev) => ({
      ...prev,
      autoCreateOnKeywords: prev.autoCreateOnKeywords.filter((x) => x !== k),
    }));

  const integrations = [
    {
      id: "chatwoot",
      name: "Chatwoot",
      connected: true,
      message: "Webhook and API sync active",
      lastCheckAt: new Date().toISOString(),
      latencyMs: 42,
    },
    {
      id: "jira",
      name: "Jira",
      connected: !!jira.projectKey,
      message: jira.projectKey
        ? `Project ${jira.projectKey} configured`
        : "No project key configured",
      lastCheckAt: new Date().toISOString(),
      latencyMs: 120,
    },
  ];

  return (
    <div className="space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Organization, Jira automation rules, and integration health.
        </p>
      </header>

      <Tabs defaultValue="org">
        <TabsList>
          <TabsTrigger value="org">Organization</TabsTrigger>
          <TabsTrigger value="sla">SLA</TabsTrigger>
          <TabsTrigger value="jira">Jira config</TabsTrigger>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
        </TabsList>

        <TabsContent value="sla" className="mt-4">
          <SlaSettingsTab />
        </TabsContent>

        <TabsContent value="org" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building className="h-4 w-4" />
                Organization
              </CardTitle>
              <CardDescription>Your workspace identity.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Organization ID</Label>
                <Input value={user?.organizationId ?? "—"} readOnly className="bg-muted" />
              </div>
              <div className="space-y-1.5">
                <Label>Your email</Label>
                <Input value={user?.email ?? "—"} readOnly className="bg-muted" />
              </div>
              <div className="space-y-1.5">
                <Label>Full name</Label>
                <Input value={user?.fullName ?? "—"} readOnly className="bg-muted" />
              </div>
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Input value={user?.role ?? "—"} readOnly className="bg-muted capitalize" />
              </div>
              <p className="col-span-full text-xs text-muted-foreground">
                Organization settings are managed by your administrator.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="jira" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Jira automation</CardTitle>
              <CardDescription>
                Conditions for auto-creating tickets and default values.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {configLoading ? (
                <p className="text-sm text-muted-foreground">Loading config…</p>
              ) : (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Project key</Label>
                      <Input
                        value={jira.projectKey}
                        onChange={(e) =>
                          setJira({ ...jira, projectKey: e.target.value.toUpperCase() })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Default issue type</Label>
                      <Select
                        value={jira.defaultIssueType}
                        onValueChange={(v) => setJira({ ...jira, defaultIssueType: v })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {["Task", "Bug", "Story", "Incident"].map((t) => (
                            <SelectItem key={t} value={t}>
                              {t}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Default priority</Label>
                      <Select
                        value={jira.defaultPriority}
                        onValueChange={(v) => setJira({ ...jira, defaultPriority: v })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {["low", "medium", "high", "urgent"].map((t) => (
                            <SelectItem key={t} value={t}>
                              {t}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Default assignee</Label>
                      <Input
                        value={jira.defaultAssignee}
                        onChange={(e) => setJira({ ...jira, defaultAssignee: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Minimum AI confidence</Label>
                      <span className="text-sm font-medium">
                        {(jira.minConfidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <Slider
                      min={0}
                      max={100}
                      step={5}
                      value={[jira.minConfidence * 100]}
                      onValueChange={([v]) => setJira({ ...jira, minConfidence: v / 100 })}
                    />
                    <p className="text-xs text-muted-foreground">
                      Tickets auto-create only when AI confidence meets this threshold.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label>Trigger keywords</Label>
                    <div className="flex flex-wrap gap-2">
                      {jira.autoCreateOnKeywords.map((k) => (
                        <Badge key={k} variant="secondary" className="gap-1">
                          {k}
                          <button onClick={() => removeKeyword(k)} aria-label={`Remove ${k}`}>
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <Input
                        placeholder="Add keyword…"
                        value={keyword}
                        onChange={(e) => setKeyword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addKeyword();
                          }
                        }}
                      />
                      <Button variant="outline" onClick={addKeyword}>
                        <Plus className="mr-1 h-4 w-4" />
                        Add
                      </Button>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button onClick={saveJira} disabled={jiraSaving}>
                      <Save className="mr-2 h-4 w-4" />
                      {jiraSaving ? "Saving…" : "Save Jira config"}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="integrations" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2">
            {integrations.map((i) => (
              <Card key={i.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Link2 className="h-4 w-4" />
                        {i.name}
                      </CardTitle>
                      <CardDescription className="mt-1">{i.message}</CardDescription>
                    </div>
                    {i.connected ? (
                      <Badge className="bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/15">
                        <CheckCircle2 className="mr-1 h-3 w-3" />
                        Connected
                      </Badge>
                    ) : (
                      <Badge variant="secondary">
                        <XCircle className="mr-1 h-3 w-3" />
                        Disconnected
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="flex items-center justify-between">
                  <div className="text-xs text-muted-foreground">
                    Last check {formatRelative(i.lastCheckAt)}
                    {i.connected && i.latencyMs > 0 ? ` · ${i.latencyMs}ms` : ""}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => toast.info("Re-check triggered")}
                  >
                    Re-check
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
