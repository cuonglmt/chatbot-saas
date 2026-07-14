import { Crown, Mail, Phone, MoreVertical, Star, Shield, Building2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SLA_TARGETS, getInitials, getAvatarColor } from "./customer-constants";

const TIER_CONFIG: Record<string, { label: string; color: string; bg: string; icon: React.ReactNode }> = {
  strategic: { label: "Strategic", color: "text-purple-700", bg: "bg-purple-100 dark:bg-purple-900/40", icon: <Star className="h-3.5 w-3.5" /> },
  key: { label: "Key", color: "text-blue-700", bg: "bg-blue-100 dark:bg-blue-900/40", icon: <Shield className="h-3.5 w-3.5" /> },
  medium: { label: "Medium", color: "text-slate-700", bg: "bg-slate-100 dark:bg-slate-800", icon: <Building2 className="h-3.5 w-3.5" /> },
  small: { label: "Small", color: "text-gray-600", bg: "bg-gray-100 dark:bg-gray-800", icon: <Users className="h-3.5 w-3.5" /> },
};

function getTier(tier: string) {
  return TIER_CONFIG[tier] ?? TIER_CONFIG.small;
}

export function CustomerRow({ customer: c }: { customer: Record<string, any> }) {
  const t = getTier(c.tier);
  const slaTarget = SLA_TARGETS[c.tier] ?? "\u2014";

  return (
    <tr className="cursor-pointer transition-colors hover:bg-muted/40 group">
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-semibold text-white ${getAvatarColor(c.name)}`}>
            {getInitials(c.name)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-medium truncate">{c.name}</span>
              {c.isVip && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
            </div>
            {c.code && <p className="text-xs text-muted-foreground truncate">{c.code}</p>}
          </div>
        </div>
      </td>

      <td className="px-3 py-3">
        <Badge variant="outline" className={`gap-1 border-0 text-[11px] font-medium ${t.color} ${t.bg}`}>
          {t.icon} {t.label}
        </Badge>
      </td>

      <td className="px-3 py-3">
        <span className={`text-xs font-medium ${c.tier === "strategic" ? "text-purple-600" : c.tier === "key" ? "text-blue-600" : "text-muted-foreground"}`}>
          {slaTarget}
        </span>
      </td>

      <td className="px-3 py-3">
        {c.asm?.fullName ? (
          <div className="flex items-center gap-2">
            <div className="grid h-6 w-6 place-items-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
              {getInitials(c.asm.fullName)}
            </div>
            <span className="text-sm">{c.asm.fullName}</span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">Chưa gán</span>
        )}
      </td>

      <td className="px-3 py-3">
        <div className="flex flex-col gap-0.5">
          {c.email && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Mail className="h-3 w-3" /> {c.email}</span>}
          {c.phone && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Phone className="h-3 w-3" /> {c.phone}</span>}
          {!c.email && !c.phone && <span className="text-xs text-muted-foreground">{"\u2014"}</span>}
        </div>
      </td>

      <td className="px-3 py-3 text-center">
        {c.stats?.totalTickets != null ? (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-muted px-2 text-xs font-semibold tabular-nums">
            {c.stats.totalTickets}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">{"\u2014"}</span>
        )}
      </td>

      <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity" aria-label="Customer actions">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onClick={() => toast.info("Tính năng đang phát triển")}>Xem chi tiết</DropdownMenuItem>
            <DropdownMenuItem onClick={() => toast.info("Tính năng đang phát triển")}>Chỉnh sửa</DropdownMenuItem>
            <DropdownMenuItem onClick={() => toast.info("Tính năng đang phát triển")}>Gán ASM</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}
