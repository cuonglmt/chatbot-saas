import { Input } from "@/components/ui/input";
import type { SlaAlertConfig, SlaStateKey } from "@/lib/api-types";
import { STATE_ORDER } from "./sla-defaults";

interface Props {
  states: SlaAlertConfig["states"];
  onChange: (next: SlaAlertConfig["states"]) => void;
}

export function SlaStateEditor({ states, onChange }: Props) {
  const update = (key: SlaStateKey, patch: Partial<SlaAlertConfig["states"][SlaStateKey]>) =>
    onChange({ ...states, [key]: { ...states[key], ...patch } });

  return (
    <div className="space-y-2">
      {STATE_ORDER.map((key) => {
        const s = states[key];
        return (
          <div key={key} className="flex items-center gap-2.5">
            <span className="h-3 w-3 flex-none rounded-full" style={{ background: s.color }} />
            <Input
              value={s.label}
              onChange={(e) => update(key, { label: e.target.value })}
              className="h-8 flex-1 text-sm"
            />
            <input
              type="color"
              value={s.color}
              onChange={(e) => update(key, { color: e.target.value })}
              className="h-8 w-9 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
              aria-label={`Màu trạng thái ${s.label}`}
            />
            <span className="w-16 text-[11px] tabular-nums text-muted-foreground">{s.color}</span>
          </div>
        );
      })}
      <p className="pt-0.5 text-[11px] leading-relaxed text-muted-foreground">
        Màu này là nguồn duy nhất — đồng bộ sang badge ticket, SLA Risk Panel và biểu đồ.
      </p>
    </div>
  );
}
