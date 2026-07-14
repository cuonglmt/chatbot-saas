import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { asmWorkloadApi } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";

const TIERS = ["strategic", "key", "medium", "small"];

interface FilterBarProps {
  asmId: string | undefined;
  setAsmId: (v: string | undefined) => void;
  tier: string | undefined;
  setTier: (v: string | undefined) => void;
}

export function FilterBar({ asmId, setAsmId, tier, setTier }: FilterBarProps) {
  const { data: balance = [] } = useQuery({
    queryKey: ["asm-workload-balance"],
    queryFn: () => asmWorkloadApi.balance(),
    staleTime: 5 * 60 * 1000,
  });

  const asms = (balance as Array<{ asmId?: string; asmName?: string; userId?: string; name?: string }>)
    .map(r => ({ id: r.asmId ?? r.userId ?? "", name: r.asmName ?? r.name ?? r.asmId ?? "" }))
    .filter(r => r.id);

  return (
    <div className="flex items-center gap-2">
      <Select value={asmId ?? "all"} onValueChange={v => setAsmId(v === "all" ? undefined : v)}>
        <SelectTrigger className="h-8 w-36 text-xs">
          <SelectValue placeholder="Tất cả ASM" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Tất cả ASM</SelectItem>
          {asms.map(a => (
            <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={tier ?? "all"} onValueChange={v => setTier(v === "all" ? undefined : v)}>
        <SelectTrigger className="h-8 w-32 text-xs">
          <SelectValue placeholder="Tier KH" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Tất cả tier</SelectItem>
          {TIERS.map(t => (
            <SelectItem key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
