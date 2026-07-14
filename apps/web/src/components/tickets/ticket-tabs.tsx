import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { TicketStats } from "@/lib/api-types";

interface TicketTabsProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  stats: TicketStats;
  sortBy: string;
  onSortChange: (value: string) => void;
}

export function TicketTabs({ activeTab, onTabChange, stats, sortBy, onSortChange }: TicketTabsProps) {
  const tabs = [
    { value: "all", label: "Tất cả ticket", count: stats.total },
    { value: "sla_risk", label: "SLA Risk", count: stats.slaRisk ?? 0 },
    { value: "pending", label: "Pending quá lâu", count: stats.pendingTooLong ?? 0 },
    { value: "waiting", label: "Chờ khách hàng", count: stats.waitingCustomer ?? 0 },
    { value: "escalated", label: "Escalated", count: stats.escalated ?? 0 },
  ];

  return (
    <div className="flex items-center justify-between">
      <Tabs value={activeTab} onValueChange={onTabChange}>
        <TabsList className="h-9 bg-transparent p-0 gap-0">
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              className="rounded-none border-b-2 border-transparent px-4 py-2 text-xs font-medium data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
            >
              {tab.label}
              <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-[10px] font-semibold tabular-nums">
                {tab.count}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Select value={sortBy} onValueChange={onSortChange}>
        <SelectTrigger className="h-8 w-auto gap-1 text-xs">
          <span className="text-muted-foreground">Sắp xếp:</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="updatedAt" className="text-xs">Mới nhất</SelectItem>
          <SelectItem value="createdAt" className="text-xs">Ngày tạo</SelectItem>
          <SelectItem value="priority" className="text-xs">Độ ưu tiên</SelectItem>
          <SelectItem value="slaBreachAt" className="text-xs">SLA deadline</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
