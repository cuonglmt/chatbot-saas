# Phase 1: API Layer + Sidebar

## Overview
- **Priority:** P1 - blocks all other phases
- **Effort:** ~1h
- **Status:** pending

## Context Links
- `apps/web/src/lib/api.ts` - existing API functions (pattern to follow)
- `apps/web/src/components/app-sidebar.tsx` - current flat navigation
- Backend controllers confirmed: analytics, customers, escalations, asm-workload, sla-risk

## Requirements

### API Layer (`apps/web/src/lib/api.ts`)
Add 6 new API namespace objects following the existing pattern (no mock fallbacks - these are new ASM endpoints):

```
analyticsApi   - /api/v1/analytics/sla/* and /api/v1/analytics/tickets/*
slaRiskApi     - /api/v1/sla-risk/*
customersApi   - /api/v1/customers (CRUD + assign-asm + link/unlink contacts)
escalationsApi - /api/v1/escalations (list, stats, get, create, resolve)
asmWorkloadApi - /api/v1/asm-workload/*
```

### API Types (`apps/web/src/lib/api-types.ts`)
Add TypeScript interfaces:
- `Customer` (id, name, code, email, phone, tier, isVip, asmId, notes, createdAt, updatedAt)
- `Escalation` (id, ticketId, escalatedBy, escalatedAt, reason, reasonDetail, fromStatus, toStatus, resolvedAt, resolvedBy, createdAt)
- `SlaKpiResponse`, `ComplianceTrendPoint`, `CustomerGroupSla`, `AsmSlaRow`
- `TicketKpiResponse`, `TicketDistribution`, `AiOverview`, `FrtByModule`
- `SlaRiskCounts`, `PendingAging`, `WorkloadBalance`, `SlaPerformance`
- `AnalyticsQuery` (days?: number, asmId?: string, customerId?: string, module?: string, priority?: string)

### Sidebar (`apps/web/src/components/app-sidebar.tsx`)
Restructure from flat list to 4 grouped sections matching screenshot:

**VAN HANH (Operation):** Dashboard, Conversations, Tickets, Customers, SLA, Escalations, Workload
**TRI THUC & AI (AI & Knowledge):** AI Monitoring (placeholder), Knowledge Base
**BAO CAO (Reports):** placeholder items (not implemented yet - just visible)
**HE THONG (System):** Integrations (placeholder), Settings, Users, Profile

### Route Stubs
Create 3 empty route files (minimal, just the route export + "Coming soon" card):
- `apps/web/src/routes/_authenticated/customers.tsx`
- `apps/web/src/routes/_authenticated/escalations.tsx`
- `apps/web/src/routes/_authenticated/workload.tsx`

## Implementation Steps

### Step 1: api-types.ts additions
Append to existing `apps/web/src/lib/api-types.ts`:

```typescript
export interface Customer {
  id: string;
  name: string;
  code?: string;
  email?: string;
  phone?: string;
  tier: 'strategic' | 'key' | 'medium' | 'small';
  isVip: boolean;
  asmId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Escalation {
  id: string;
  ticketId: string;
  escalatedBy?: string;
  escalatedAt: string;
  reason: string;       // sla_breach | pending_too_long | manual | ai_low_confidence
  reasonDetail?: string;
  fromStatus: string;
  toStatus: string;
  resolvedAt?: string;
  resolvedBy?: string;
  createdAt: string;
  // joined fields from backend:
  ticket?: { jiraIssueKey: string; summary: string };
  escalatedByUser?: { fullName: string };
}

export interface AnalyticsQuery {
  days?: number;
  asmId?: string;
  customerId?: string;
  module?: string;
  priority?: string;
}

// SLA KPI shape from /analytics/sla/kpi
export interface SlaKpiResponse {
  totalConversations: { count: number; changePct: number };
  slaComplianceRate: { pct: number; changePct: number };
  slaBreached: { count: number; changePct: number };
  avgFrt: { seconds: number; changePct: number };
  avgRt: { seconds: number; changePct: number };
  escalated: { count: number; changePct: number };
}

// Trend point from /analytics/sla/compliance-trend
export interface ComplianceTrendPoint {
  date: string;
  compliancePct: number;
  breachedCount: number;
}

// Row from /analytics/sla/by-customer-group
export interface CustomerGroupSla {
  tier: string;
  total: number;
  breached: number;
  escalated: number;
  compliancePct: number;
}

// Row from /analytics/sla/by-asm
export interface AsmSlaRow {
  asmId: string;
  asmName: string;
  total: number;
  breached: number;
  compliancePct: number;
  escalated: number;
}

// /analytics/tickets/kpi
export interface TicketKpiResponse {
  total: number;
  open: { count: number; pct: number };
  inProgress: { count: number; pct: number };
  waitingCustomer: { count: number; pct: number };
  slaRisk: { count: number; pct: number };
  done: { count: number; pct: number };
}

// /analytics/tickets/distribution
export interface TicketDistribution {
  category: string;
  count: number;
  percentage: number;
}

// /analytics/tickets/ai-overview
export interface AiOverview {
  aiResponseRate: number;
  aiConfidence: number;
  escalationRate: number;
  autoResolvedRate: number;
  total: number;
  aiHandled: number;
  escalated: number;
}

// /analytics/tickets/frt-by-module
export interface FrtByModule {
  module: string;
  avgFrtSeconds: number;
  count: number;
}

// /sla-risk/counts
export interface SlaRiskCounts {
  breached: number;
  nearBreach: number;    // < 2h
  pendingTooLong: number;
  waitingCustomer: number;
}

// /sla-risk/pending-aging
export interface PendingAging {
  gt24h: number;
  gt2d: number;
  gt5d: number;
  gt7d: number;
}

// /asm-workload/balance row
export interface WorkloadBalance {
  asmId: string;
  asmName: string;
  open: number;
  inProgress: number;
  total: number;
  slaBreached: number;
}

// /asm-workload/sla-performance row
export interface SlaPerformance {
  asmId: string;
  asmName: string;
  compliancePct: number;
  avgFrtSeconds: number;
  escalated: number;
  total: number;
}
```

### Step 2: api.ts additions

Append to `apps/web/src/lib/api.ts`:

```typescript
// ===== Analytics =====
export const analyticsApi = {
  slaKpi: (query: AnalyticsQuery = {}) =>
    apiRequest<SlaKpiResponse>('/api/v1/analytics/sla/kpi', {
      query: query as Record<string, string | number | undefined>,
    }),
  complianceTrend: (query: AnalyticsQuery = {}) =>
    apiRequest<ComplianceTrendPoint[]>('/api/v1/analytics/sla/compliance-trend', {
      query: query as Record<string, string | number | undefined>,
    }),
  slaByCustomerGroup: (query: AnalyticsQuery = {}) =>
    apiRequest<CustomerGroupSla[]>('/api/v1/analytics/sla/by-customer-group', {
      query: query as Record<string, string | number | undefined>,
    }),
  slaByAsm: (query: AnalyticsQuery = {}) =>
    apiRequest<AsmSlaRow[]>('/api/v1/analytics/sla/by-asm', {
      query: query as Record<string, string | number | undefined>,
    }),
  topWorstCustomers: (query: AnalyticsQuery = {}) =>
    apiRequest<unknown[]>('/api/v1/analytics/sla/top-worst-customers', {
      query: query as Record<string, string | number | undefined>,
    }),
  slaHeatmap: () =>
    apiRequest<unknown[]>('/api/v1/analytics/sla/heatmap'),
  ticketKpi: (query: AnalyticsQuery = {}) =>
    apiRequest<TicketKpiResponse>('/api/v1/analytics/tickets/kpi', {
      query: query as Record<string, string | number | undefined>,
    }),
  ticketDistribution: (query: AnalyticsQuery = {}) =>
    apiRequest<TicketDistribution[]>('/api/v1/analytics/tickets/distribution', {
      query: query as Record<string, string | number | undefined>,
    }),
  aiOverview: (query: AnalyticsQuery = {}) =>
    apiRequest<AiOverview>('/api/v1/analytics/tickets/ai-overview', {
      query: query as Record<string, string | number | undefined>,
    }),
  frtByModule: (query: AnalyticsQuery = {}) =>
    apiRequest<FrtByModule[]>('/api/v1/analytics/tickets/frt-by-module', {
      query: query as Record<string, string | number | undefined>,
    }),
};

// ===== SLA Risk =====
export const slaRiskApi = {
  counts: () => apiRequest<SlaRiskCounts>('/api/v1/sla-risk/counts'),
  pendingAging: () => apiRequest<PendingAging>('/api/v1/sla-risk/pending-aging'),
  tierTargets: () => apiRequest<unknown>('/api/v1/sla-risk/tier-targets'),
  countdowns: (query?: { asmId?: string; tier?: string }) =>
    apiRequest<unknown[]>('/api/v1/sla-risk/countdowns', {
      query: query as Record<string, string | undefined>,
    }),
};

// ===== Customers =====
export const customersApi = {
  list: (query: { page?: number; pageSize?: number; search?: string; tier?: string } = {}) =>
    apiRequest<PaginatedResponse<Customer>>('/api/v1/customers', {
      query: query as Record<string, string | number | undefined>,
    }),
  get: (id: string) => apiRequest<Customer>(`/api/v1/customers/${id}`),
  create: (body: Partial<Customer>) =>
    apiRequest<Customer>('/api/v1/customers', { method: 'POST', body }),
  update: (id: string, body: Partial<Customer>) =>
    apiRequest<Customer>(`/api/v1/customers/${id}`, { method: 'PATCH', body }),
  remove: (id: string) => apiRequest<void>(`/api/v1/customers/${id}`, { method: 'DELETE' }),
  assignAsm: (id: string, asmId: string | null) =>
    apiRequest<Customer>(`/api/v1/customers/${id}/assign-asm`, { method: 'PATCH', body: { asmId } }),
};

// ===== Escalations =====
export const escalationsApi = {
  list: (query: { page?: number; pageSize?: number; status?: string; reason?: string } = {}) =>
    apiRequest<PaginatedResponse<Escalation>>('/api/v1/escalations', {
      query: query as Record<string, string | number | undefined>,
    }),
  stats: () => apiRequest<unknown>('/api/v1/escalations/stats'),
  get: (id: string) => apiRequest<Escalation>(`/api/v1/escalations/${id}`),
  create: (body: { ticketId: string; reason: string; reasonDetail?: string }) =>
    apiRequest<Escalation>('/api/v1/escalations', { method: 'POST', body }),
  resolve: (id: string, body: { resolution?: string }) =>
    apiRequest<Escalation>(`/api/v1/escalations/${id}/resolve`, { method: 'PATCH', body }),
};

// ===== ASM Workload =====
export const asmWorkloadApi = {
  balance: (query?: { days?: number }) =>
    apiRequest<WorkloadBalance[]>('/api/v1/asm-workload/balance', {
      query: query as Record<string, number | undefined>,
    }),
  slaPerformance: (query?: { days?: number }) =>
    apiRequest<SlaPerformance[]>('/api/v1/asm-workload/sla-performance', {
      query: query as Record<string, number | undefined>,
    }),
  asmDetail: (asmId: string, query?: { days?: number }) =>
    apiRequest<unknown>(`/api/v1/asm-workload/${asmId}/detail`, {
      query: query as Record<string, number | undefined>,
    }),
  asmTickets: (asmId: string, query?: { days?: number }) =>
    apiRequest<unknown>(`/api/v1/asm-workload/${asmId}/tickets`, {
      query: query as Record<string, number | undefined>,
    }),
};
```

### Step 3: Sidebar restructure

Replace flat `items` array with grouped structure. Import new icons:
- `BarChart3` (Workload), `AlertTriangle` (Escalations), `UserCheck` (Customers), `Brain` (AI Monitoring), `FileText` (Reports), `Plug` (Integrations)

Render 4 `SidebarGroup` blocks with `SidebarGroupLabel` for each group.

Non-implemented items (AI Monitoring, Reports, Integrations) use `href="#"` and `opacity-50 pointer-events-none` styling.

### Step 4: Route stubs

Each stub (customers.tsx, escalations.tsx, workload.tsx) is ~15 lines:
```typescript
import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/customers")({
  component: CustomersPage,
});

function CustomersPage() {
  return (
    <div className="mx-auto max-w-7xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight mb-6">Customers</h1>
      <Card>
        <CardHeader><CardTitle>Loading...</CardTitle></CardHeader>
        <CardContent><p className="text-muted-foreground">Implementation in phase 4.</p></CardContent>
      </Card>
    </div>
  );
}
```

## Related Code Files

**Modify:**
- `apps/web/src/lib/api.ts` - append 5 API objects
- `apps/web/src/lib/api-types.ts` - append type definitions
- `apps/web/src/components/app-sidebar.tsx` - grouped navigation

**Create:**
- `apps/web/src/routes/_authenticated/customers.tsx`
- `apps/web/src/routes/_authenticated/escalations.tsx`
- `apps/web/src/routes/_authenticated/workload.tsx`

## Todo

- [ ] Append types to `api-types.ts`
- [ ] Append API functions to `api.ts` (import new types at top)
- [ ] Restructure `app-sidebar.tsx` into 4 groups
- [ ] Create `customers.tsx` stub
- [ ] Create `escalations.tsx` stub
- [ ] Create `workload.tsx` stub
- [ ] Run `npx tsc --noEmit` to verify no type errors

## Success Criteria
- Sidebar renders 4 labeled groups, active item highlights correctly
- All 3 new routes accessible without 404
- `npx tsc --noEmit` passes

## Risk
- api-types.ts may already have conflicting names - check before appending
- routeTree.gen.ts auto-regenerates only when dev server runs; `tsc` check uses gen file
