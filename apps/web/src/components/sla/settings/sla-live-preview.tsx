import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SlaAlertConfig, SlaPriorityKey } from "@/lib/api-types";
import { PRIORITIES, formatMinutes, resolveState } from "./sla-defaults";

interface Props {
  /** RT budget (minutes) per priority, from the targets editor. */
  rt: Record<SlaPriorityKey, number>;
  alert: SlaAlertConfig;
}

// Simulated "elapsed" presets (fraction of the RT budget already consumed).
const ELAPSED_PRESETS = [
  { label: "Vừa mở (10%)", frac: 0.1 },
  { label: "Một nửa (50%)", frac: 0.5 },
  { label: "Gần ngưỡng (80%)", frac: 0.8 },
  { label: "Sát hạn (97%)", frac: 0.97 },
  { label: "Đã quá hạn (110%)", frac: 1.1 },
];

export function SlaLivePreview({ rt, alert }: Props) {
  const [priority, setPriority] = useState<SlaPriorityKey>("high");
  const [fracIdx, setFracIdx] = useState(2);

  const budget = rt[priority] || 1;
  const frac = ELAPSED_PRESETS[fracIdx].frac;
  const elapsed = budget * frac;
  const remaining = budget - elapsed;
  const threshold = alert.thresholds[priority];

  const state = useMemo(
    () => resolveState(remaining, budget, threshold),
    [remaining, budget, threshold],
  );
  const style = alert.states[state];

  // Threshold position along the bar (where on_track → at_risk happens), 0..1 of budget.
  const warnFrac =
    threshold.mode === "percent"
      ? threshold.warnAt / 100
      : Math.max(0, Math.min(1, 1 - threshold.warnAt / budget));

  const pct = Math.min(100, Math.max(0, frac * 100));

  // Semicircle gauge geometry
  const angle = Math.min(1, frac) * Math.PI; // 0..π
  const cx = 95;
  const cy = 100;
  const r = 78;
  const knobX = cx - r * Math.cos(angle);
  const knobY = cy - r * Math.sin(angle);

  return (
    <Card className="border-primary/20">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <span className="grid h-5 w-5 place-items-center rounded-md bg-primary/10 text-xs font-bold text-primary">
            4
          </span>
          Xem trước · Live preview
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col items-center">
          <svg width="190" height="116" viewBox="0 0 190 116" className="overflow-visible">
            <path
              d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
              fill="none"
              stroke="hsl(var(--muted))"
              strokeWidth="14"
              strokeLinecap="round"
            />
            <path
              d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${knobX} ${knobY}`}
              fill="none"
              stroke={style.color}
              strokeWidth="14"
              strokeLinecap="round"
            />
            <circle cx={knobX} cy={knobY} r="7" fill="#fff" stroke={style.color} strokeWidth="3" />
          </svg>
          <div className="-mt-2 text-base font-bold" style={{ color: style.color }}>
            {style.label}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            Còn <b>{formatMinutes(remaining)}</b> / ngân sách {formatMinutes(budget)} · đã tiêu{" "}
            {Math.round(frac * 100)}%
          </div>
        </div>

        {/* timeline */}
        <div className="relative mt-4 h-2.5 rounded-full" style={{ background: alert.states.on_track.color }}>
          <div
            className="absolute inset-y-0 right-0 rounded-r-full"
            style={{ background: alert.states.at_risk.color, left: `${warnFrac * 100}%` }}
          />
          <div
            className="absolute -top-1 h-4.5 w-0.5 bg-foreground"
            style={{ left: `${pct}%`, height: "18px", marginTop: "-4px" }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground">
          <span>Mở</span>
          <span>Ngưỡng {threshold.mode === "percent" ? `${threshold.warnAt}%` : formatMinutes(threshold.warnAt)}</span>
          <span>Breach</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">Mức ưu tiên</label>
            <Select value={priority} onValueChange={(v) => setPriority(v as SlaPriorityKey)}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((p) => (
                  <SelectItem key={p.key} value={p.key} className="text-xs">
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">Tình huống</label>
            <Select value={String(fracIdx)} onValueChange={(v) => setFracIdx(Number(v))}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ELAPSED_PRESETS.map((p, i) => (
                  <SelectItem key={p.label} value={String(i)} className="text-xs">
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          Mô phỏng tức thì từ cấu hình bên trái (khớp logic <code>resolveState</code> của backend).
        </p>
      </CardContent>
    </Card>
  );
}
