import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const DAYS_VI = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
// Backend grid is indexed by Postgres dow (0=Sunday..6=Saturday). Map each Monday-first display
// row to its backend index so labels line up with data (was off by one day before).
const DOW_INDEX = [1, 2, 3, 4, 5, 6, 0];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

function cellColor(value: number | null): string {
  if (value === null || value === undefined) return "bg-muted";
  if (value >= 90) return "bg-emerald-500";
  if (value >= 75) return "bg-green-400";
  if (value >= 50) return "bg-yellow-400";
  if (value >= 25) return "bg-orange-400";
  return "bg-red-500";
}

function cellOpacity(value: number | null): number {
  if (value === null || value === undefined) return 0.15;
  return 0.3 + (value / 100) * 0.7;
}

interface HeatmapData {
  grid?: (number | null)[][];
  days?: string[];
  hours?: number[];
}

interface SlaHeatmapProps {
  data: HeatmapData | (number | null)[][];
}

function isGrid(d: unknown): d is (number | null)[][] {
  return Array.isArray(d) && (d.length === 0 || Array.isArray(d[0]));
}

export function SlaHeatmap({ data }: SlaHeatmapProps) {
  let grid: (number | null)[][];

  if (isGrid(data)) {
    grid = data as (number | null)[][];
  } else if (data && typeof data === "object" && "grid" in data) {
    grid = (data as HeatmapData).grid ?? [];
  } else {
    grid = [];
  }

  // Ensure 7 rows x 24 cols, remapping Monday-first display rows onto the backend dow index.
  const normalizedGrid: (number | null)[][] = Array.from({ length: 7 }, (_, d) =>
    Array.from({ length: 24 }, (_, h) => grid[DOW_INDEX[d]]?.[h] ?? null)
  );

  const isEmpty = grid.length === 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">SLA theo Giờ trong Ngày (7x24)</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="relative">
          {isEmpty && (
            <div className="absolute inset-0 flex items-center justify-center z-10 bg-background/60 rounded">
              <span className="text-sm text-muted-foreground">Không có dữ liệu</span>
            </div>
          )}
          <div className="overflow-x-auto">
            <div className="min-w-max">
              {/* Hour labels */}
              <div className="flex mb-1 pl-7">
                {HOURS.map((h) => (
                  <div key={h} className="w-5 text-center text-[9px] text-muted-foreground leading-none">
                    {h % 4 === 0 ? h : ""}
                  </div>
                ))}
              </div>
              {/* Grid rows */}
              {normalizedGrid.map((row, d) => (
                <div key={d} className="flex items-center gap-0.5 mb-0.5">
                  <div className="w-6 text-[10px] text-muted-foreground text-right pr-1 shrink-0">
                    {DAYS_VI[d]}
                  </div>
                  {row.map((val, h) => (
                    <div
                      key={h}
                      className={`w-5 h-4 rounded-sm ${cellColor(val)}`}
                      style={{ opacity: cellOpacity(val) }}
                      title={val !== null ? `${DAYS_VI[d]} ${h}:00 — ${val.toFixed(1)}%` : `${DAYS_VI[d]} ${h}:00 — N/A`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          {/* Legend */}
          <div className="mt-3 flex items-center gap-3 flex-wrap">
            <span className="text-[10px] text-muted-foreground">SLA %:</span>
            {[
              { label: "0-25", cls: "bg-red-500" },
              { label: "25-50", cls: "bg-orange-400" },
              { label: "50-75", cls: "bg-yellow-400" },
              { label: "75-90", cls: "bg-green-400" },
              { label: "90-100", cls: "bg-emerald-500" },
            ].map(({ label, cls }) => (
              <span key={label} className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <span className={`h-3 w-3 rounded-sm ${cls}`} />
                {label}
              </span>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
