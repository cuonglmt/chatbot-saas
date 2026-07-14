import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

interface TrendPoint {
  date: string;
  // null on days with no completed ticket — the line bridges across them (connectNulls)
  // rather than plotting a fake 0%.
  compliancePct: number | null;
  breachedCount: number;
}

interface ComplianceTrendChartProps {
  data: TrendPoint[];
}

function formatDate(dateStr: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  if (parts.length >= 3) return `${parts[1]}/${parts[2]}`;
  return dateStr.slice(5);
}

export function ComplianceTrendChart({ data }: ComplianceTrendChartProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">SLA Compliance Trend</CardTitle>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            Không có dữ liệu
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={data} margin={{ top: 4, right: 20, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis
                dataKey="date"
                tickFormatter={formatDate}
                fontSize={11}
                tickLine={false}
                axisLine={false}
                stroke="var(--muted-foreground)"
              />
              <YAxis
                yAxisId="left"
                domain={[0, 100]}
                fontSize={11}
                tickLine={false}
                axisLine={false}
                stroke="var(--muted-foreground)"
                tickFormatter={(v: number) => `${v}%`}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                stroke="var(--muted-foreground)"
              />
              <Tooltip
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                formatter={(value: number, name: string) =>
                  name === "compliancePct"
                    ? [value == null ? "—" : `${value.toFixed(1)}%`, "Tỷ lệ đúng SLA"]
                    : [value, "Trễ SLA"]
                }
                labelFormatter={formatDate}
              />
              <Legend
                wrapperStyle={{ fontSize: 11 }}
                formatter={(v: string) => (v === "compliancePct" ? "Tỷ lệ đúng SLA %" : "Trễ SLA")}
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="compliancePct"
                stroke="#22c55e"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                connectNulls
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="breachedCount"
                stroke="#ef4444"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
