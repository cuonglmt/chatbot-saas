import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, num } from "@/lib/utils";

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function complianceColor(pct: number): string {
  if (pct >= 90) return "text-emerald-600";
  if (pct >= 75) return "text-amber-600";
  return "text-red-600";
}

interface AsmTableProps {
  data: Array<Record<string, unknown>>;
}

export function AsmTable({ data }: AsmTableProps) {
  const convCount = (r: Record<string, unknown>) =>
    num(r.total ?? r.totalTickets ?? r.totalConversations ?? r.conversations);
  const sorted = [...data].sort((a, b) => convCount(b) - convCount(a));

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">SLA theo ASM</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {sorted.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Không có dữ liệu</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  {["ASM", "Conv.", "Đúng SLA", "Trễ SLA", "Escalated"].map((h) => (
                    <th key={h} className="px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {sorted.map((row, i) => {
                  const name = String(row.asmName ?? row.name ?? "Unknown");
                  const convs = convCount(row);
                  const compRaw = row.slaComplianceRate ?? row.compliancePct;
                  const hasComp = compRaw != null;
                  const compPct = num(compRaw);
                  const breached = num(row.slaBreached ?? row.breached ?? row.breachedCount);
                  const esc = num(row.escalated ?? row.escalatedCount);

                  return (
                    <tr key={i} className="transition-colors hover:bg-muted/40">
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-7 w-7 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center shrink-0 font-medium">
                            {initials(name)}
                          </div>
                          <span className="truncate max-w-[120px]" title={name}>{name}</span>
                        </div>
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
