import { type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface KpiCardProps {
  label: string;
  value: string | number;
  changePct?: number;
  icon: LucideIcon;
  iconColor?: string;
  invertDelta?: boolean;
}

export function KpiCard({ label, value, changePct, icon: Icon, iconColor = "text-blue-500", invertDelta = false }: KpiCardProps) {
  const hasDelta = changePct !== undefined && changePct !== null;
  const isPositive = (changePct ?? 0) >= 0;
  const isGreen = invertDelta ? !isPositive : isPositive;

  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-start justify-between">
          <div className="space-y-1 flex-1 min-w-0">
            <p className="text-xs text-muted-foreground truncate">{label}</p>
            <p className="text-2xl font-bold tracking-tight">{value}</p>
            {hasDelta && (
              <span
                className={cn(
                  "inline-flex items-center text-xs font-medium",
                  isGreen ? "text-emerald-600" : "text-rose-600",
                )}
              >
                {isPositive ? "+" : ""}
                {changePct?.toFixed(1)}%
              </span>
            )}
          </div>
          <div className={cn("ml-3 rounded-lg p-2 bg-muted", iconColor)}>
            <Icon className="h-5 w-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
