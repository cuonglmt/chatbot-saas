import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, num } from "@/lib/utils";

const TIER_ORDER = ["strategic", "key", "medium", "small"];

const TIER_CONFIG: Record<string, { label: string; variant: string }> = {
  strategic: { label: "Strategic", variant: "bg-purple-100 text-purple-700 border-purple-200" },
  key: { label: "Key", variant: "bg-blue-100 text-blue-700 border-blue-200" },
  medium: { label: "Medium", variant: "bg-green-100 text-green-700 border-green-200" },
  small: { label: "Small", variant: "bg-gray-100 text-gray-700 border-gray-200" },
};

function complianceColor(pct: number): string {
  if (pct >= 90) return "text-emerald-600";
  if (pct >= 75) return "text-amber-600";
  return "text-red-600";
}

interface CustomerGroupTableProps {
  data: Array<Record<string, unknown>>;
}

export function CustomerGroupTable({ data }: CustomerGroupTableProps) {
  const sorted = [...data].sort((a, b) => {
    const ai = TIER_ORDER.indexOf(String(a.tier ?? "").toLowerCase());
    const bi = TIER_ORDER.indexOf(String(b.tier ?? "").toLowerCase());
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">SLA theo Nhóm Khách Hàng</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {sorted.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Không có dữ liệu</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  {["Nhóm KH", "Conv.", "Đúng SLA", "Trễ SLA", "Escalated"].map((h) => (
                    <th key={h} className="px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {sorted.map((row, i) => {
                  const tier = String(row.tier ?? "").toLowerCase();
                  const cfg = TIER_CONFIG[tier] ?? { label: String(row.tier ?? tier), variant: "bg-gray-100 text-gray-700" };
                  const convs = num(row.total ?? row.totalConversations ?? row.conversations);
                  const compRaw = row.slaComplianceRate ?? row.compliancePct;
                  const hasComp = compRaw != null;
                  const compPct = num(compRaw);
                  const breached = num(row.slaBreached ?? row.breached ?? row.breachedCount);
                  const esc = num(row.escalated ?? row.escalatedCount);

                  return (
                    <tr key={i} className="transition-colors hover:bg-muted/40">
                      <td className="px-3 py-2.5">
                        <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium", cfg.variant)}>
                          {cfg.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">{convs}</td>
                      <td
                        className={cn(
                          "px-3 py-2.5 tabular-nums font-semibold",
                          hasComp ? complianceColor(compPct) : "text-muted-foreground",
                        )}
                        title={hasComp ? undefined : "Chưa có ticket hoàn tất trong kỳ"}
                      >
                        {hasComp ? `${compPct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-red-600">{breached}</td>
                      <td className="px-3 py-2.5 tabular-nums">{esc}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
