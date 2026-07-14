import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import {
  Search, Plus, Users, Building2, Star, Shield, X, AlertCircle, UserCheck,
  ChevronLeft, ChevronRight,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { customersApi } from "@/lib/api";
import { CustomerRow } from "@/components/customers/customer-table-row";
import { CreateCustomerDialog } from "@/components/customers/customer-create-dialog";

export const Route = createFileRoute("/_authenticated/customers")({ component: CustomersPage });

function CustomersPage() {
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [createOpen, setCreateOpen] = useState(false);

  const queryParams = useMemo(() => {
    const params: Record<string, string | number | undefined> = { page, pageSize };
    if (search) params.search = search;
    if (tier !== "all") params.tier = tier;
    return params;
  }, [search, tier, page, pageSize]);

  const { data, isLoading } = useQuery({
    queryKey: ["customers", queryParams],
    queryFn: () => customersApi.list(queryParams),
  });

  const { data: countAll } = useQuery({
    queryKey: ["customers-count-all"],
    queryFn: () => customersApi.list({ pageSize: 1 }),
    staleTime: 30000,
  });
  const { data: countStrategic } = useQuery({
    queryKey: ["customers-count-strategic"],
    queryFn: () => customersApi.list({ pageSize: 1, tier: "strategic" }),
    staleTime: 30000,
  });
  const { data: countKey } = useQuery({
    queryKey: ["customers-count-key"],
    queryFn: () => customersApi.list({ pageSize: 1, tier: "key" }),
    staleTime: 30000,
  });
  const { data: countMedium } = useQuery({
    queryKey: ["customers-count-medium"],
    queryFn: () => customersApi.list({ pageSize: 1, tier: "medium" }),
    staleTime: 30000,
  });
  const { data: countSmall } = useQuery({
    queryKey: ["customers-count-small"],
    queryFn: () => customersApi.list({ pageSize: 1, tier: "small" }),
    staleTime: 30000,
  });

  const customers = (data as any)?.data ?? [];
  const total = (data as any)?.pagination?.total ?? 0;
  const totalAll = (countAll as any)?.pagination?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const tierCounts = {
    strategic: (countStrategic as any)?.pagination?.total ?? 0,
    key: (countKey as any)?.pagination?.total ?? 0,
    medium: (countMedium as any)?.pagination?.total ?? 0,
    small: (countSmall as any)?.pagination?.total ?? 0,
  };

  const handleTierClick = (t: string) => { setTier(t); setPage(1); };

  const statCards = [
    { key: "all", label: "Tổng khách hàng", value: totalAll, icon: <Users className="h-5 w-5 text-slate-600" />, iconBg: "bg-slate-100 dark:bg-slate-800" },
    { key: "strategic", label: "Strategic", value: tierCounts.strategic, icon: <Star className="h-5 w-5 text-purple-500" />, iconBg: "bg-purple-50 dark:bg-purple-950" },
    { key: "key", label: "Key", value: tierCounts.key, icon: <Shield className="h-5 w-5 text-blue-500" />, iconBg: "bg-blue-50 dark:bg-blue-950" },
    { key: "medium", label: "Medium", value: tierCounts.medium, icon: <Building2 className="h-5 w-5 text-slate-500" />, iconBg: "bg-slate-50 dark:bg-slate-900" },
    { key: "small", label: "Small", value: tierCounts.small, icon: <UserCheck className="h-5 w-5 text-gray-400" />, iconBg: "bg-gray-50 dark:bg-gray-900" },
  ];

  return (
    <div className="space-y-5 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
          <p className="text-sm text-muted-foreground">Quản lý khách hàng, phân tier & gán ASM phụ trách</p>
        </div>
        <Button onClick={() => setCreateOpen(true)} size="sm" className="gap-1.5">
          <Plus className="h-4 w-4" /> Thêm khách hàng
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {statCards.map((c) => (
          <Card
            key={c.key} role="button" tabIndex={0}
            className={`cursor-pointer transition-all hover:shadow-md ${tier === c.key ? "ring-2 ring-primary" : ""}`}
            onClick={() => handleTierClick(c.key)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleTierClick(c.key); } }}
          >
            <CardContent className="flex items-center gap-3 p-4">
              <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${c.iconBg}`}>{c.icon}</div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{c.label}</p>
                <p className="text-2xl font-bold tabular-nums leading-tight">{c.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Tìm kiếm tên, mã, email khách hàng..." className="pl-9" />
        </div>
        <Select value={tier} onValueChange={(v) => { setTier(v); setPage(1); }}>
          <SelectTrigger className="w-40 gap-1 text-xs">
            <span className="text-muted-foreground">Tier:</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả</SelectItem>
            <SelectItem value="strategic">Strategic</SelectItem>
            <SelectItem value="key">Key</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="small">Small</SelectItem>
          </SelectContent>
        </Select>
        {(tier !== "all" || search) && (
          <Button variant="ghost" size="sm" className="gap-1 text-xs text-muted-foreground" onClick={() => { setTier("all"); setSearch(""); setPage(1); }}>
            <X className="h-3 w-3" /> Xóa bộ lọc
          </Button>
        )}
      </div>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center py-20">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : customers.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-20">
            <AlertCircle className="h-10 w-10 text-muted-foreground/30" />
            <p className="text-sm text-muted-foreground">Không tìm thấy khách hàng nào</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30 text-xs text-muted-foreground">
                  <th className="px-4 py-3 text-left font-medium">Khách hàng</th>
                  <th className="px-3 py-3 text-left font-medium">Tier</th>
                  <th className="px-3 py-3 text-left font-medium">SLA Target</th>
                  <th className="px-3 py-3 text-left font-medium">ASM phụ trách</th>
                  <th className="px-3 py-3 text-left font-medium">Liên hệ</th>
                  <th className="px-3 py-3 text-center font-medium">Tickets</th>
                  <th className="w-10 px-2 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {customers.map((c: any) => <CustomerRow key={c.id} customer={c} />)}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && customers.length > 0 && total > pageSize && (
          <>
            <Separator />
            <div className="flex items-center justify-between px-4 py-3">
              <p className="text-xs text-muted-foreground">
                Hiển thị {(page - 1) * pageSize + 1} - {Math.min(page * pageSize, total)} trong {total} khách hàng
              </p>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                {getPageNumbers(page, totalPages).map((p, i) =>
                  p === "..." ? (
                    <span key={`d${i}`} className="px-1 text-xs text-muted-foreground">...</span>
                  ) : (
                    <Button key={p} variant={p === page ? "default" : "outline"} size="icon" className="h-8 w-8 text-xs" onClick={() => setPage(p as number)}>
                      {p}
                    </Button>
                  ),
                )}
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
              <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(Number(v)); setPage(1); }}>
                <SelectTrigger className="h-8 w-auto text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="20" className="text-xs">20 / trang</SelectItem>
                  <SelectItem value="50" className="text-xs">50 / trang</SelectItem>
                  <SelectItem value="100" className="text-xs">100 / trang</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </>
        )}
      </Card>

      <CreateCustomerDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

function getPageNumbers(current: number, total: number): (number | "...")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | "...")[] = [1];
  if (current > 3) pages.push("...");
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let i = start; i <= end; i++) pages.push(i);
  if (current < total - 2) pages.push("...");
  pages.push(total);
  return pages;
}
