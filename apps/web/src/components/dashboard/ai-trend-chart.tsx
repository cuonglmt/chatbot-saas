import { useQuery } from "@tanstack/react-query";
import { analyticsApi } from "@/lib/api";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

interface AiTrendChartProps {
  days: number;
}

export function AiTrendChart({ days }: AiTrendChartProps) {
  const { data = [] } = useQuery({
    queryKey: ["ai-takeover-trend", days],
    queryFn: () => analyticsApi.aiTakeoverTrend({ days }),
  });

  const trend = data as Array<{ date: string; aiHandled: number; humanTakeover: number }>;

  if (trend.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-muted-foreground">
        Chưa có dữ liệu xu hướng AI
      </p>
    );
  }

  const formatted = trend.map((d) => ({
    ...d,
    date: d.date.slice(5),
  }));

  return (
    <ResponsiveContainer width="100%" height={140}>
      <LineChart data={formatted} margin={{ top: 4, right: 8, left: -28, bottom: 0 }}>
        <XAxis dataKey="date" fontSize={9} tickLine={false} axisLine={false} />
        <YAxis fontSize={9} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6 }} />
        <Legend wrapperStyle={{ fontSize: 10 }} />
        <Line
          type="monotone"
          dataKey="aiHandled"
          name="AI xử lý"
          stroke="hsl(199 89% 48%)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
        <Line
          type="monotone"
          dataKey="humanTakeover"
          name="Human takeover"
          stroke="hsl(38 92% 50%)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
