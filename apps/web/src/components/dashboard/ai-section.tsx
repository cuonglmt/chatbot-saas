import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { analyticsApi } from "@/lib/api";
import { AiTrendChart } from "./ai-trend-chart";

interface AiSectionProps {
  days: number;
}

function MetricItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-muted p-2 text-center">
      <div className="text-base font-semibold">{value}</div>
      <div className="text-xs text-muted-foreground leading-tight">{label}</div>
    </div>
  );
}

export function AiSection({ days }: AiSectionProps) {
  const { data: aiOverview } = useQuery({
    queryKey: ["analytics-ai-overview", days],
    queryFn: () => analyticsApi.aiOverview({ days }),
  });

  const ai = aiOverview as Record<string, number | undefined> | undefined;

  const aiResponseRate = ai?.aiResponseRate ?? ai?.aiSuccessRate ?? 0;
  const aiConfidence = ai?.aiConfidence ?? ai?.confidence ?? 0;
  const escalationRate = ai?.escalationRate ?? 0;
  const autoResolved = ai?.autoResolvedRate ?? ai?.autoResolved ?? 0;
  const asmOverride = ai?.asmOverrideRate ?? Math.max(0, 100 - aiResponseRate);

  const fmt = (n: number) => `${n.toFixed(1)}%`;

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide">4. AI Monitoring</CardTitle>
        <Link to="/ai-monitoring" className="text-xs text-blue-500 hover:underline">Xem chi tiết</Link>
      </CardHeader>
      <CardContent className="space-y-4 flex-1">
        <div className="grid grid-cols-2 gap-2">
          <MetricItem label="AI Response Rate" value={fmt(aiResponseRate)} />
          <MetricItem label="AI Confidence" value={fmt(aiConfidence)} />
          <MetricItem label="Escalation Rate" value={fmt(escalationRate)} />
          <MetricItem label="Auto Resolved" value={fmt(autoResolved)} />
          <MetricItem label="Human Takeover" value={String(ai?.humanTakeoverCount ?? 0)} />
        </div>

        <div className="rounded-md bg-muted p-3 text-center">
          <div className="text-2xl font-bold">{fmt(asmOverride)}</div>
          <div className="text-xs text-muted-foreground">ASM Override Rate</div>
        </div>

        <AiTrendChart days={days} />

        {escalationRate > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">Tỷ lệ escalation AI</p>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-rose-500 rounded-full"
                    style={{ width: `${Math.min(escalationRate, 100)}%` }}
                  />
                </div>
                <span className="text-xs text-muted-foreground w-10 text-right">{fmt(escalationRate)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {escalationRate > 20 ? "Tỷ lệ escalation cao, cần xem lại luồng AI." : "Tỷ lệ escalation trong ngưỡng bình thường."}
              </p>
            </div>
          </div>
        )}

        {!aiOverview && (
          <p className="text-xs text-muted-foreground text-center">Đang tải dữ liệu AI...</p>
        )}
      </CardContent>
    </Card>
  );
}
