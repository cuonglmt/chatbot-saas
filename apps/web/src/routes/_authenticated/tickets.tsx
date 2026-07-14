import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ticketsApi } from "@/lib/api";
import type { JiraTicket, TicketStats } from "@/lib/api-types";
import { TicketStatCards } from "@/components/tickets/ticket-stat-cards";
import { TicketFiltersBar, type TicketFilters } from "@/components/tickets/ticket-filters";
import { TicketTabs } from "@/components/tickets/ticket-tabs";
import { TicketTable } from "@/components/tickets/ticket-table";
import { TicketPagination } from "@/components/tickets/ticket-pagination";
import { TicketSidebar } from "@/components/tickets/ticket-sidebar";
import { TicketDetailSheet } from "@/components/tickets/ticket-detail-sheet";
import { CreateTicketDialog } from "@/components/tickets/ticket-create-dialog";

export const Route = createFileRoute("/_authenticated/tickets")({ component: TicketsPage });

function TicketsPage() {
  const childMatch = useMatch({ from: "/_authenticated/tickets/$id", shouldThrow: false });
  const newMatch = useMatch({ from: "/_authenticated/tickets/new", shouldThrow: false });
  if (childMatch || newMatch) return <Outlet />;
  return <TicketsList />;
}

const DEFAULT_FILTERS: TicketFilters = {
  search: "",
  status: "all",
  slaRisk: "all",
  module: "all",
  asmId: "",
  customerName: "",
};

function TicketsList() {
  const [filters, setFilters] = useState<TicketFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [activeTab, setActiveTab] = useState("all");
  const [sortBy, setSortBy] = useState("updatedAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedTicket, setSelectedTicket] = useState<JiraTicket | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Track which stat card is visually active (separate from activeTab)
  const [activeStatCard, setActiveStatCard] = useState("all");

  const queryParams = useMemo(() => {
    const params: Record<string, string | number | undefined> = {
      page, limit: pageSize, sortBy, sortOrder,
    };
    if (filters.search) params.search = filters.search;
    if (filters.status !== "all") params.status = filters.status;
    if (filters.slaRisk !== "all") params.slaRisk = filters.slaRisk;
    if (filters.module !== "all") params.module = filters.module;
    if (filters.customerName) params.customerName = filters.customerName;
    if (filters.asmId) params.asmId = filters.asmId;

    // Tab overrides (clear conflicting filter bar values)
    if (activeTab === "sla_risk") { params.slaRisk = "at_risk"; delete params.status; }
    if (activeTab === "waiting") { params.status = "on_hold"; delete params.slaRisk; }
    if (activeTab === "escalated") { params.slaRisk = "breached"; delete params.status; }
    if (activeTab === "pending") { params.status = "to_do"; params.sortBy = "createdAt"; params.sortOrder = "asc"; }

    return params;
  }, [filters, activeTab, sortBy, sortOrder, page, pageSize]);

  const { data: ticketsData, isLoading } = useQuery({
    queryKey: ["tickets", queryParams],
    queryFn: () => ticketsApi.list(queryParams as Record<string, string | number | undefined>),
  });

  const { data: statsRaw } = useQuery({
    queryKey: ["tickets-stats"],
    queryFn: () => ticketsApi.stats(),
  });

  const list: JiraTicket[] = ticketsData?.data ?? [];
  const total = ticketsData?.pagination?.total ?? ticketsData?.data?.length ?? 0;
  const stats: TicketStats = statsRaw ?? { total: 0, open: 0, inProgress: 0, completed: 0 };

  const handleFilterChange = (key: keyof TicketFilters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const handleClearFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setActiveTab("all");
    setActiveStatCard("all");
    setPage(1);
  };

  const handleStatCardClick = (key: string) => {
    setActiveStatCard(key);
    setPage(1);
    // Map stat card to tab + filter
    if (key === "all") { setActiveTab("all"); setFilters((p) => ({ ...p, status: "all", slaRisk: "all" })); }
    else if (key === "open") { setActiveTab("all"); setFilters((p) => ({ ...p, status: "to_do", slaRisk: "all" })); }
    else if (key === "in progress") { setActiveTab("all"); setFilters((p) => ({ ...p, status: "in_progress", slaRisk: "all" })); }
    else if (key === "waiting") { setActiveTab("waiting"); setFilters((p) => ({ ...p, status: "all", slaRisk: "all" })); }
    else if (key === "sla_risk") { setActiveTab("sla_risk"); setFilters((p) => ({ ...p, status: "all", slaRisk: "all" })); }
    else if (key === "done") { setActiveTab("all"); setFilters((p) => ({ ...p, status: "done", slaRisk: "all" })); }
  };

  const handleSortColumn = (field: string) => {
    if (sortBy === field) setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    else { setSortBy(field); setSortOrder("desc"); }
    setPage(1);
  };

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setActiveStatCard(tab === "all" ? "all" : tab);
    // Reset filter bar when switching tabs to avoid conflicts
    setFilters((p) => ({ ...p, status: "all", slaRisk: "all" }));
    setPage(1);
  };

  return (
    <div className="flex gap-6 p-6">
      <div className="min-w-0 flex-1 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Tickets</h1>
            <p className="text-sm text-muted-foreground">Quản lý & theo dõi toàn bộ ticket đã đồng bộ từ Jira</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5 text-xs">
              <CalendarDays className="h-4 w-4" /> 7 ngày qua
            </Button>
            <Button onClick={() => setCreateOpen(true)} size="sm" className="gap-1.5">
              <Plus className="h-4 w-4" /> Tạo ticket mới
            </Button>
          </div>
        </div>

        <TicketStatCards stats={stats} activeFilter={activeStatCard} onFilterClick={handleStatCardClick} />

        <TicketFiltersBar
          filters={filters}
          onFilterChange={handleFilterChange}
          onClearFilters={handleClearFilters}
          showFilters={showFilters}
          onToggleFilters={() => setShowFilters(!showFilters)}
        />

        <TicketTabs
          activeTab={activeTab}
          onTabChange={handleTabChange}
          stats={stats}
          sortBy={sortBy}
          onSortChange={(field) => { setSortBy(field); setSortOrder("desc"); setPage(1); }}
        />

        <Card className="overflow-hidden">
          <TicketTable
            tickets={list}
            isLoading={isLoading}
            onTicketClick={setSelectedTicket}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortChange={handleSortColumn}
          />
          {!isLoading && list.length > 0 && total > pageSize && (
            <>
              <Separator />
              <TicketPagination
                page={page}
                pageSize={pageSize}
                total={total}
                onPageChange={setPage}
                onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
              />
            </>
          )}
        </Card>
      </div>

      <div className="hidden w-72 shrink-0 xl:block">
        <TicketSidebar days={7} />
      </div>

      <TicketDetailSheet ticket={selectedTicket} onClose={() => setSelectedTicket(null)} />
      <CreateTicketDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
