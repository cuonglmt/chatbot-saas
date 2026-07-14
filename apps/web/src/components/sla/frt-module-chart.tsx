import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

interface FrtModuleItem {
  module: string;
  count: number;
  medianFrtSeconds: number;
  avgFrtSeconds?: number;
}

interface FrtModuleChartProps {
  data: FrtModuleItem[];
  title?: string;
  dataKey?: "medianFrtSeconds" | "avgFrtSeconds";
}

function fmtSec(seconds: number): string {
  if (seconds <= 0) return "0s";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  const d = Math.floor(seconds / 86400);
  const h = Math.round((seconds % 86400) / 3600);
  return `${d}d ${h}h`;
}

function barColor(seconds: number): string {
  if (seconds < 300) return "#22c55e";
  if (seconds < 3600) return "#eab308";
  return "#ef4444";
}

export function FrtModuleChart({ data, title = "First Response Time by Module", dataKey = "medianFrtSeconds" }: FrtModuleChartProps) {
  const sorted = [...data].sort((a, b) => (b[dataKey] ?? 0) - (a[dataKey] ?? 0));
  const chartHeight = Math.max(160, sorted.length * 40);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            Không có dữ liệu
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={chartHeight}>
            <BarChart
              data={sorted}
              layout="vertical"
              margin={{ top: 0, right: 40, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
              <XAxis
                type="number"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                stroke="var(--muted-foreground)"
                tickFormatter={(v: number) => fmtSec(v)}
              />
              <YAxis
                type="category"
                dataKey="module"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                stroke="var(--muted-foreground)"
                width={80}
              />
              <Tooltip
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                formatter={(value: number) => [fmtSec(value), "FRT"]}
              />
              <Bar dataKey={dataKey} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                {sorted.map((entry, i) => (
                  <Cell key={i} fill={barColor(entry[dataKey] ?? 0)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
