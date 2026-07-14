import { RefreshCw, Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";
import { FilterBar } from "./filter-bar";

const DAYS_OPTIONS = [
  { value: 7, label: "7 ngày" },
  { value: 14, label: "14 ngày" },
  { value: 30, label: "30 ngày" },
  { value: 90, label: "90 ngày" },
  { value: 365, label: "Tất cả" },
];

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase())
    .join("");
}

interface DashboardHeaderProps {
  days: number;
  setDays: (d: number) => void;
  asmId: string | undefined;
  setAsmId: (v: string | undefined) => void;
  tier: string | undefined;
  setTier: (v: string | undefined) => void;
  lastUpdated: string;
  onRefresh: () => void;
}

export function DashboardHeader({
  days,
  setDays,
  asmId,
  setAsmId,
  tier,
  setTier,
  lastUpdated,
  onRefresh,
}: DashboardHeaderProps) {
  const { user } = useAuth();

  return (
    <div className="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tổng quan vận hành</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Cập nhật lần cuối: {lastUpdated}</p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Select value={String(days)} onValueChange={v => setDays(Number(v))}>
          <SelectTrigger className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DAYS_OPTIONS.map(o => (
              <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FilterBar asmId={asmId} setAsmId={setAsmId} tier={tier} setTier={setTier} />
        <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Thông báo">
          <Bell className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" onClick={onRefresh} className="h-8">
          <RefreshCw className="h-4 w-4" />
          Làm mới
        </Button>
        <Link to="/profile">
          <Avatar className="h-8 w-8 cursor-pointer">
            <AvatarFallback className="text-xs">
              {user ? initials(user.fullName ?? "") : "?"}
            </AvatarFallback>
          </Avatar>
        </Link>
      </div>
    </div>
  );
}
