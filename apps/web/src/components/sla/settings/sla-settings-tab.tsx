import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Save, Plus, Star, ShieldCheck, Bell, Clock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { slaApi } from "@/lib/api";
import type { SlaAlertConfig, SlaPolicy, SlaPriorityKey, SlaStateKey } from "@/lib/api-types";
import { useAuth } from "@/lib/auth-context";
import {
  DEFAULT_ALERT_CONFIG,
  FRT_FIELD,
  PRIORITIES,
  RT_FIELD,
  STATE_ORDER,
  WEEKDAYS,
  resolveAlertConfig,
  resolveAfterHours,
  type AfterHoursTargets,
} from "./sla-defaults";
import { SlaThresholdEditor } from "./sla-threshold-editor";
import { SlaStateEditor } from "./sla-state-editor";
import { SlaLivePreview } from "./sla-live-preview";

type DaySchedule = { enabled: boolean; start?: string; end?: string };
type BusinessHours = { timezone: string; schedule: Record<string, DaySchedule>; holidays?: string[] };

const DEFAULT_BH: BusinessHours = {
  timezone: "Asia/Ho_Chi_Minh",
  schedule: Object.fromEntries(
    WEEKDAYS.map((d) => [
      d.key,
      { enabled: d.key !== "sunday", start: "08:30", end: "18:00" },
    ]),
  ),
  holidays: [],
};

interface Draft {
  name: string;
  targets: Record<string, number>; // frtCritical, rtCritical, ...
  clockMode: "business" | "calendar";
  afterHoursEnabled: boolean;
  afterHours: AfterHoursTargets;
  alert: SlaAlertConfig;
  alertsEnabled: boolean;
  businessHours: BusinessHours;
}

function policyToDraft(p: SlaPolicy): Draft {
  const bhRaw = (p.businessHours as BusinessHours | undefined) ?? DEFAULT_BH;
  const afterHours = resolveAfterHours(p.afterHoursTargets);
  return {
    name: p.name,
    targets: {
      frtCritical: p.frtCritical, frtHigh: p.frtHigh, frtMedium: p.frtMedium, frtLow: p.frtLow,
      rtCritical: p.rtCritical, rtHigh: p.rtHigh, rtMedium: p.rtMedium, rtLow: p.rtLow,
    },
    clockMode: p.clockMode === "calendar" ? "calendar" : "business",
    afterHoursEnabled: afterHours.enabled,
    afterHours: afterHours.targets,
    alert: resolveAlertConfig(p.alertConfig),
    alertsEnabled: p.alertsEnabled ?? true,
    businessHours: {
      timezone: bhRaw.timezone ?? "Asia/Ho_Chi_Minh",
      schedule: { ...DEFAULT_BH.schedule, ...(bhRaw.schedule ?? {}) },
      holidays: bhRaw.holidays ?? [],
    },
  };
}

export function SlaSettingsTab() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const queryClient = useQueryClient();

  const { data: policies, isLoading } = useQuery({
    queryKey: ["sla-policies"],
    queryFn: () => slaApi.list(),
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");

  const selected = useMemo(
    () => policies?.find((p) => p.id === selectedId) ?? policies?.find((p) => p.isDefault) ?? policies?.[0],
    [policies, selectedId],
  );

  // Reset the draft only when the SELECTED POLICY changes (by id), not on every
  // object-identity change from a background refetch — otherwise an in-progress edit
  // could be silently overwritten (P-review #4).
  useEffect(() => {
    if (selected) {
      setSelectedId(selected.id);
      setDraft(policyToDraft(selected));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const dirty = useMemo(
    () => (selected && draft ? JSON.stringify(policyToDraft(selected)) !== JSON.stringify(draft) : false),
    [selected, draft],
  );

  const rtBudget: Record<SlaPriorityKey, number> = draft
    ? {
        critical: draft.targets.rtCritical,
        high: draft.targets.rtHigh,
        medium: draft.targets.rtMedium,
        low: draft.targets.rtLow,
      }
    : { critical: 120, high: 240, medium: 1440, low: 2880 };

  const setTarget = (field: string, value: number) =>
    setDraft((d) => (d ? { ...d, targets: { ...d.targets, [field]: value } } : d));
  const setAfterHours = (
    p: SlaPriorityKey,
    patch: Partial<{ frt: number | "next_business_day"; rt: number }>,
  ) =>
    setDraft((d) =>
      d ? { ...d, afterHours: { ...d.afterHours, [p]: { ...d.afterHours[p], ...patch } } } : d,
    );
  const setAlert = (patch: Partial<SlaAlertConfig>) =>
    setDraft((d) => (d ? { ...d, alert: { ...d.alert, ...patch } } : d));
  const setDay = (key: string, patch: Partial<DaySchedule>) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            businessHours: {
              ...d.businessHours,
              schedule: { ...d.businessHours.schedule, [key]: { ...d.businessHours.schedule[key], ...patch } },
            },
          }
        : d,
    );

  const targetError = (p: SlaPriorityKey) =>
    draft ? draft.targets[FRT_FIELD[p]] >= draft.targets[RT_FIELD[p]] : false;
  const afterHoursError = (p: SlaPriorityKey) => {
    if (!draft || !draft.afterHoursEnabled) return false;
    const t = draft.afterHours[p];
    return typeof t.frt === "number" && t.frt >= t.rt;
  };
  const hasError = PRIORITIES.some((p) => targetError(p.key) || afterHoursError(p.key));

  const save = async () => {
    if (!selected || !draft) return;
    if (hasError) {
      toast.error("FRT phải nhỏ hơn RT ở mọi mức ưu tiên");
      return;
    }
    setSaving(true);
    try {
      await slaApi.update(selected.id, {
        name: draft.name,
        ...draft.targets,
        clockMode: draft.clockMode,
        // {} = "no after-hours set" (backend parses it to null); avoids JSON-null handling.
        afterHoursTargets: draft.afterHoursEnabled ? draft.afterHours : {},
        alertConfig: draft.alert,
        alertsEnabled: draft.alertsEnabled,
        businessHours: draft.businessHours,
      } as Partial<SlaPolicy>);
      await queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
      toast.success("Đã lưu chính sách SLA");
    } catch {
      toast.error("Lưu chính sách SLA thất bại");
    } finally {
      setSaving(false);
    }
  };

  const setAsDefault = async () => {
    if (!selected) return;
    try {
      await slaApi.setDefault(selected.id);
      await queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
      toast.success("Đã đặt làm chính sách mặc định");
    } catch {
      toast.error("Không thể đặt mặc định");
    }
  };

  const createPolicy = async () => {
    const name = newName.trim();
    if (name.length < 3) {
      toast.error("Tên tối thiểu 3 ký tự");
      return;
    }
    try {
      const created = await slaApi.create({
        name,
        frtCritical: 5, frtHigh: 15, frtMedium: 60, frtLow: 240,
        rtCritical: 120, rtHigh: 240, rtMedium: 1440, rtLow: 2880,
        agentResponseTime: 10,
        alertConfig: DEFAULT_ALERT_CONFIG,
        alertsEnabled: true,
      } as Partial<SlaPolicy>);
      await queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
      setSelectedId(created.id);
      setCreateOpen(false);
      setNewName("");
      toast.success("Đã tạo chính sách SLA");
    } catch {
      toast.error("Tạo chính sách thất bại");
    }
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">Đang tải chính sách SLA…</p>;

  if (!policies || policies.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Chưa có chính sách SLA</CardTitle>
          <CardDescription>Tạo chính sách đầu tiên theo chuẩn TMS Smartlog.</CardDescription>
        </CardHeader>
        <CardContent>
          <CreateDialog
            open={createOpen}
            setOpen={setCreateOpen}
            name={newName}
            setName={setNewName}
            onCreate={createPolicy}
            disabled={!isAdmin}
          />
        </CardContent>
      </Card>
    );
  }

  if (!draft) return null;

  return (
    <div className="space-y-4">
      {/* policy bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={selectedId ?? undefined} onValueChange={setSelectedId}>
          <SelectTrigger className="w-auto min-w-[220px] font-semibold">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {policies.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name} {p.isDefault ? "· mặc định" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selected?.isDefault && (
          <Badge className="gap-1 bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/15">
            <Star className="h-3 w-3" /> Mặc định
          </Badge>
        )}
        <CreateDialog
          open={createOpen}
          setOpen={setCreateOpen}
          name={newName}
          setName={setNewName}
          onCreate={createPolicy}
          disabled={!isAdmin}
        />
        {!selected?.isDefault && (
          <Button variant="outline" size="sm" onClick={setAsDefault} disabled={!isAdmin}>
            <Star className="mr-1 h-4 w-4" /> Đặt mặc định
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {isAdmin ? "Chỉ admin có thể chỉnh sửa" : "Bạn chỉ có quyền xem"}
        </span>
      </div>

      <fieldset disabled={!isAdmin} className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        {/* LEFT */}
        <div className="space-y-4">
          {/* targets */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <NumBadge n={1} /> Chỉ tiêu thời gian <span className="font-normal text-muted-foreground">(phút)</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mb-3 flex items-center gap-3 rounded-md border bg-muted/40 px-3 py-2">
                <span className="text-xs font-semibold">Cách tính giờ</span>
                <Select
                  value={draft.clockMode}
                  onValueChange={(v) =>
                    setDraft((d) => (d ? { ...d, clockMode: v as "business" | "calendar" } : d))
                  }
                >
                  <SelectTrigger className="h-8 w-auto min-w-[190px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="calendar">Giờ lịch (đếm liên tục 24/7)</SelectItem>
                    <SelectItem value="business">Giờ hành chính (chỉ đếm giờ làm việc)</SelectItem>
                  </SelectContent>
                </Select>
                <span className="text-[11px] text-muted-foreground">
                  {draft.clockMode === "calendar"
                    ? "Giờ hành chính chỉ dùng để phân loại ticket trong/ngoài giờ."
                    : "Đồng hồ SLA dừng ngoài giờ làm việc (chế độ cũ)."}
                </span>
              </div>
              <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 text-sm">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Mức ưu tiên</div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Phản hồi (FRT)</div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Giải quyết (RT)</div>
                {PRIORITIES.map((p) => (
                  <div key={p.key} className="contents">
                    <div className="flex items-center gap-2 border-t py-1.5 text-[13px] font-medium">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.dot }} />
                      {p.label}
                    </div>
                    <div className="border-t py-1.5">
                      <Input
                        type="number" min={1}
                        value={draft.targets[FRT_FIELD[p.key]]}
                        onChange={(e) => setTarget(FRT_FIELD[p.key], Math.max(1, Number(e.target.value) || 1))}
                        className={`h-8 w-24 ${targetError(p.key) ? "border-destructive" : ""}`}
                      />
                    </div>
                    <div className="border-t py-1.5">
                      <Input
                        type="number" min={1}
                        value={draft.targets[RT_FIELD[p.key]]}
                        onChange={(e) => setTarget(RT_FIELD[p.key], Math.max(1, Number(e.target.value) || 1))}
                        className={`h-8 w-24 ${targetError(p.key) ? "border-destructive" : ""}`}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {hasError && (
                <p className="mt-2 text-xs text-destructive">FRT phải nhỏ hơn RT ở mọi mức ưu tiên.</p>
              )}
              <p className="mt-2 text-[11px] text-muted-foreground">Mặc định theo Bảng 2 tài liệu SLA STM-STD.</p>
            </CardContent>
          </Card>

          {/* after-hours targets */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <NumBadge n={2} /> Chỉ tiêu ngoài giờ hành chính
                <span className="font-normal text-muted-foreground">(phút)</span>
                <Switch
                  className="ml-auto"
                  checked={draft.afterHoursEnabled}
                  disabled={draft.clockMode !== "calendar"}
                  onCheckedChange={(v) =>
                    setDraft((d) => (d ? { ...d, afterHoursEnabled: v } : d))
                  }
                />
              </CardTitle>
              <CardDescription className="text-[11px]">
                {draft.clockMode === "calendar" ? (
                  <>Áp dụng cho ticket <b>tạo ngoài giờ hành chính</b> (Bảng 2: Khẩn cấp 16h, phản hồi
                  "trong ngày tiếp theo"). Tắt = dùng chỉ tiêu trong giờ cho mọi ticket.</>
                ) : (
                  <>Chỉ khả dụng ở chế độ <b>Giờ lịch</b> — chỉ tiêu ngoài giờ tính bằng giờ lịch,
                  không áp được lên đồng hồ giờ hành chính.</>
                )}
              </CardDescription>
            </CardHeader>
            {draft.afterHoursEnabled && draft.clockMode === "calendar" && (
              <CardContent>
                <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 text-sm">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Mức ưu tiên</div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Phản hồi (FRT)</div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Giải quyết (RT)</div>
                  {PRIORITIES.map((p) => {
                    const t = draft.afterHours[p.key];
                    const nextDay = t.frt === "next_business_day";
                    return (
                      <div key={p.key} className="contents">
                        <div className="flex items-center gap-2 border-t py-1.5 text-[13px] font-medium">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.dot }} />
                          {p.label}
                        </div>
                        <div className="flex items-center gap-2 border-t py-1.5">
                          {!nextDay && (
                            <Input
                              type="number" min={1}
                              value={t.frt as number}
                              onChange={(e) =>
                                setAfterHours(p.key, { frt: Math.max(1, Number(e.target.value) || 1) })
                              }
                              className={`h-8 w-24 ${afterHoursError(p.key) ? "border-destructive" : ""}`}
                            />
                          )}
                          <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                            <Checkbox
                              checked={nextDay}
                              onCheckedChange={(v) =>
                                setAfterHours(p.key, { frt: v ? "next_business_day" : 240 })
                              }
                            />
                            Ngày tiếp theo
                          </label>
                        </div>
                        <div className="border-t py-1.5">
                          <Input
                            type="number" min={1}
                            value={t.rt}
                            onChange={(e) =>
                              setAfterHours(p.key, { rt: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className={`h-8 w-24 ${afterHoursError(p.key) ? "border-destructive" : ""}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  "Ngày tiếp theo" = hạn phản hồi là cuối ngày làm việc kế tiếp (vd. 18:00).
                </p>
              </CardContent>
            )}
          </Card>

          {/* thresholds */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <NumBadge n={3} /> Ngưỡng báo động <span className="font-normal text-muted-foreground">— theo mức ưu tiên</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <SlaThresholdEditor
                thresholds={draft.alert.thresholds}
                onChange={(thresholds) => setAlert({ thresholds })}
                count247={draft.alert.count247}
                onCount247Change={(count247) => setAlert({ count247 })}
              />
            </CardContent>
          </Card>

          {/* business hours */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <NumBadge n={5} /> <Clock className="h-3.5 w-3.5" /> Giờ hành chính
                <span className="font-normal text-muted-foreground">· {draft.businessHours.timezone}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {WEEKDAYS.map((d) => {
                const day = draft.businessHours.schedule[d.key] ?? { enabled: false };
                return (
                  <div key={d.key} className="flex items-center gap-3 border-t py-1.5 text-sm first:border-t-0">
                    <span className="w-16 font-medium">{d.label}</span>
                    {day.enabled ? (
                      <>
                        <Input type="time" value={day.start ?? "08:30"} onChange={(e) => setDay(d.key, { start: e.target.value })} className="h-8 w-28" />
                        <span className="text-muted-foreground">–</span>
                        <Input type="time" value={day.end ?? "18:00"} onChange={(e) => setDay(d.key, { end: e.target.value })} className="h-8 w-28" />
                      </>
                    ) : (
                      <span className="text-sm italic text-muted-foreground">Nghỉ</span>
                    )}
                    <Switch className="ml-auto" checked={day.enabled} onCheckedChange={(v) => setDay(d.key, { enabled: v })} />
                  </div>
                );
              })}
              <p className="pt-1 text-[11px] text-muted-foreground">
                Theo tài liệu: 08:30–18:00, T2→T7.{" "}
                {draft.clockMode === "calendar" ? (
                  <>Chế độ <b>Giờ lịch</b>: lịch này chỉ dùng để phân loại ticket trong/ngoài giờ và hạn "ngày tiếp theo" — đồng hồ SLA luôn chạy 24/7.</>
                ) : (
                  <>Mức ưu tiên bật <b>24/7</b> (ở mục Ngưỡng báo động) được đo liên tục, bỏ qua giờ hành chính.</>
                )}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* RIGHT */}
        <div className="space-y-4">
          <SlaLivePreview rt={rtBudget} alert={draft.alert} />

          {/* states */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <NumBadge n={4} /> Trạng thái <span className="font-normal text-muted-foreground">· nhãn & màu</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <SlaStateEditor states={draft.alert.states} onChange={(states) => setAlert({ states })} />
            </CardContent>
          </Card>

          {/* channels */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <NumBadge n={6} /> <Bell className="h-3.5 w-3.5" /> Cảnh báo khi vi phạm
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">🔔 In-app (chuông thông báo)</span>
                <Switch
                  checked={draft.alert.channels.inApp}
                  onCheckedChange={(v) => setAlert({ channels: { ...draft.alert.channels, inApp: v } })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3">
                <span className="text-xs font-semibold text-muted-foreground">Bắn khi:</span>
                {(["at_risk", "breached"] as SlaStateKey[]).map((s) => (
                  <label key={s} className="flex items-center gap-2 text-xs font-medium">
                    <Checkbox
                      checked={draft.alert.notifyOn.includes(s)}
                      onCheckedChange={(v) => {
                        const set = new Set(draft.alert.notifyOn);
                        v ? set.add(s) : set.delete(s);
                        setAlert({ notifyOn: STATE_ORDER.filter((x) => set.has(x)) });
                      }}
                    />
                    {draft.alert.states[s].label}
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-between border-t pt-3 text-muted-foreground">
                <span className="flex items-center gap-2 text-sm">
                  ✉️ Email <Badge variant="secondary" className="text-[10px]">sẵn sàng</Badge>
                </span>
                <Switch
                  checked={draft.alert.channels.email}
                  onCheckedChange={(v) => setAlert({ channels: { ...draft.alert.channels, email: v } })}
                />
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="flex items-center gap-2 text-sm">
                  💬 Slack <Badge variant="secondary" className="text-[10px]">sẵn sàng</Badge>
                </span>
                <Switch
                  checked={draft.alert.channels.slack}
                  onCheckedChange={(v) => setAlert({ channels: { ...draft.alert.channels, slack: v } })}
                />
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                In-app hoạt động ngay. Email/Slack dùng AlertService có sẵn — bật khi cấu hình SMTP/webhook.
              </p>
            </CardContent>
          </Card>
        </div>
      </fieldset>

      {/* save bar */}
      <div className="sticky bottom-0 flex items-center justify-end gap-3 border-t bg-background/80 py-3 backdrop-blur">
        {dirty && <span className="mr-auto text-xs text-amber-600">● Có thay đổi chưa lưu</span>}
        <Button variant="ghost" disabled={!dirty} onClick={() => selected && setDraft(policyToDraft(selected))}>
          Hủy
        </Button>
        <Button onClick={save} disabled={!isAdmin || saving || !dirty || hasError}>
          <Save className="mr-2 h-4 w-4" />
          {saving ? "Đang lưu…" : "Lưu chính sách SLA"}
        </Button>
      </div>
    </div>
  );
}

function NumBadge({ n }: { n: number }) {
  return (
    <span className="grid h-5 w-5 place-items-center rounded-md bg-primary/10 text-xs font-bold text-primary">
      {n}
    </span>
  );
}

function CreateDialog({
  open, setOpen, name, setName, onCreate, disabled,
}: {
  open: boolean; setOpen: (v: boolean) => void; name: string; setName: (v: string) => void;
  onCreate: () => void; disabled: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          <Plus className="mr-1 h-4 w-4" /> Tạo policy
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" /> Tạo chính sách SLA mới
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label>Tên chính sách</Label>
          <Input
            placeholder="VD: TMS Tiêu chuẩn"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onCreate()}
          />
          <p className="text-xs text-muted-foreground">Khởi tạo với chỉ tiêu & ngưỡng mặc định, có thể chỉnh sau.</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Hủy</Button>
          <Button onClick={onCreate}>Tạo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
