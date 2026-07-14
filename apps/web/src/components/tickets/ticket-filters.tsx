import { Search, SlidersHorizontal, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { STATUS_OPTIONS } from "@/lib/ticket-status";

export interface TicketFilters {
  search: string;
  status: string;
  slaRisk: string;
  module: string;
  asmId: string;
  customerName: string;
}

interface TicketFiltersBarProps {
  filters: TicketFilters;
  onFilterChange: (key: keyof TicketFilters, value: string) => void;
  onClearFilters: () => void;
  showFilters: boolean;
  onToggleFilters: () => void;
}

const FILTER_STATUS_OPTIONS = [
  { value: "all", label: "Tất cả" },
  ...STATUS_OPTIONS,
];

const SLA_RISK_OPTIONS = [
  { value: "all", label: "Tất cả" },
  { value: "on_track", label: "On Track" },
  { value: "at_risk", label: "At Risk" },
  { value: "breached", label: "Breached" },
];

const MODULE_OPTIONS = [
  { value: "all", label: "Tất cả" },
  { value: "COS", label: "COS" },
  { value: "STM", label: "STM" },
  { value: "SWM", label: "SWM" },
  { value: "default", label: "General" },
];

export function TicketFiltersBar({
  filters,
  onFilterChange,
  onClearFilters,
  showFilters,
  onToggleFilters,
}: TicketFiltersBarProps) {
  const hasActiveFilters =
    filters.status !== "all" ||
    filters.slaRisk !== "all" ||
    filters.module !== "all" ||
    filters.asmId !== "" ||
    filters.customerName !== "";

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filters.search}
            onChange={(e) => onFilterChange("search", e.target.value)}
            placeholder="Tìm kiếm ticket, tiêu đề, mô tả, ID..."
            className="pl-9"
          />
        </div>
        <Button
          variant={showFilters ? "secondary" : "outline"}
          size="sm"
          onClick={onToggleFilters}
          className="gap-1.5"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Bộ lọc
        </Button>
      </div>

      {showFilters && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-3">
          <FilterSelect
            label="Trạng thái"
            value={filters.status}
            options={FILTER_STATUS_OPTIONS}
            onChange={(v) => onFilterChange("status", v)}
          />
          <FilterSelect
            label="SLA Risk"
            value={filters.slaRisk}
            options={SLA_RISK_OPTIONS}
            onChange={(v) => onFilterChange("slaRisk", v)}
          />
          <FilterSelect
            label="Module"
            value={filters.module}
            options={MODULE_OPTIONS}
            onChange={(v) => onFilterChange("module", v)}
          />

          <div className="relative">
            <Input
              value={filters.customerName}
              onChange={(e) => onFilterChange("customerName", e.target.value)}
              placeholder="Customer..."
              className="h-8 w-36 text-xs"
            />
          </div>

          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={onClearFilters} className="h-8 gap-1 text-xs text-muted-foreground">
              <X className="h-3 w-3" /> Xóa bộ lọc
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 w-auto min-w-[120px] gap-1 text-xs">
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className="text-xs">
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
