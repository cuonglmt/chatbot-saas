import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { SlaAlertConfig, SlaPriorityKey } from "@/lib/api-types";
import { PRIORITIES } from "./sla-defaults";

interface Props {
  thresholds: SlaAlertConfig["thresholds"];
  onChange: (next: SlaAlertConfig["thresholds"]) => void;
  count247: SlaPriorityKey[];
  onCount247Change: (next: SlaPriorityKey[]) => void;
}

export function SlaThresholdEditor({ thresholds, onChange, count247, onCount247Change }: Props) {
  const update = (
    key: SlaPriorityKey,
    patch: Partial<SlaAlertConfig["thresholds"][SlaPriorityKey]>,
  ) => onChange({ ...thresholds, [key]: { ...thresholds[key], ...patch } });

  const toggle247 = (key: SlaPriorityKey, on: boolean) => {
    const set = new Set(count247);
    on ? set.add(key) : set.delete(key);
    onCount247Change(PRIORITIES.filter((p) => set.has(p.key)).map((p) => p.key));
  };

  return (
    <div className="space-y-1">
      {PRIORITIES.map(({ key, label, dot }) => {
        const t = thresholds[key];
        const isPercent = t.mode === "percent";
        return (
          <div key={key} className="flex items-center gap-3 border-t py-2.5 first:border-t-0">
            <div className="flex w-28 items-center gap-2 text-xs font-semibold">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} />
              {label.split(" · ")[0]}
            </div>

            {/* mode segmented control */}
            <div className="flex rounded-lg bg-muted p-0.5">
              {(["percent", "minutes"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => update(key, { mode: m, warnAt: m === "percent" ? 75 : 120 })}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11px] font-semibold text-muted-foreground transition-colors",
                    t.mode === m && "bg-background text-foreground shadow-sm",
                  )}
                >
                  {m === "percent" ? "% budget" : "phút"}
                </button>
              ))}
            </div>

            {isPercent ? (
              <Slider
                className="flex-1"
                min={1}
                max={99}
                step={1}
                value={[t.warnAt]}
                onValueChange={([v]) => update(key, { warnAt: v })}
              />
            ) : (
              <div className="flex flex-1 items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  value={t.warnAt}
                  onChange={(e) => update(key, { warnAt: Math.max(1, Number(e.target.value) || 1) })}
                  className="h-8 w-24"
                />
                <span className="text-xs text-muted-foreground">phút còn lại</span>
              </div>
            )}

            <div className="w-12 text-right text-xs font-bold tabular-nums">
              {isPercent ? `${t.warnAt}%` : `≤${t.warnAt}′`}
            </div>

            {/* 24/7 toggle: ignore business hours for this priority (count247) */}
            <label
              className={cn(
                "flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold",
                count247.includes(key)
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-transparent text-muted-foreground",
              )}
              title="Đo liên tục 24/7, bỏ qua giờ hành chính"
            >
              <input
                type="checkbox"
                className="h-3 w-3"
                checked={count247.includes(key)}
                onChange={(e) => toggle247(key, e.target.checked)}
              />
              24/7
            </label>
          </div>
        );
      })}
      <p className="pt-1 text-[11px] leading-relaxed text-muted-foreground">
        Mỗi mức ưu tiên chọn <b>% ngân sách RT đã tiêu</b> hoặc <b>số phút còn lại</b>. Vượt ngưỡng →
        chuyển trạng thái <b>Sắp vi phạm</b>. Bật <b>24/7</b> để đo liên tục, bỏ qua giờ hành chính
        (theo tài liệu, Very Urgent là 24/07).
      </p>
    </div>
  );
}
