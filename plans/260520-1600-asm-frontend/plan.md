---
title: "ASM Frontend Features"
description: "Rewrite Dashboard & SLA pages + add Customers, Escalations, Workload pages using real ASM backend APIs"
status: pending
priority: P1
effort: 10.5h
branch: master
tags: [frontend, asm, dashboard, sla, customers, escalations, workload, recharts]
created: 2026-05-20
---

# ASM Frontend Features

## Overview

Implement 6 phases to surface the new ASM backend (analytics, customers, escalations, asm-workload, sla-risk) in the React frontend.

## Phases

| # | Phase | Effort | Status |
|---|-------|--------|--------|
| 1 | [API Layer + Sidebar](./phase-01-api-layer-sidebar.md) | ~1h | pending |
| 2 | [Dashboard Rewrite](./phase-02-dashboard-rewrite.md) | ~3h | pending |
| 3 | [SLA Analytics Rewrite](./phase-03-sla-analytics-rewrite.md) | ~3h | pending |
| 4 | [Customers Page](./phase-04-customers-page.md) | ~1.5h | pending |
| 5 | [Escalations Page](./phase-05-escalations-page.md) | ~1h | pending |
| 6 | [Workload Page](./phase-06-workload-page.md) | ~1h | pending |

## Key Dependencies

- Backend: all ASM modules deployed (analytics, customers, escalations, asm-workload, sla-risk) - confirmed in memory
- Frontend: `@tanstack/react-query`, `recharts`, `shadcn/ui` already installed
- Route files auto-registered by TanStack Router file-based routing (routeTree.gen.ts auto-generated on `npm run dev`)

## File Size Constraint

Every route file MUST stay under 200 lines. Extract sub-components to:
- `apps/web/src/components/dashboard/` - dashboard section components
- `apps/web/src/components/sla/` - SLA chart/table components
- `apps/web/src/components/customers/` - customer form/table
- `apps/web/src/components/escalations/` - escalation list/form

## API Base Path

All new endpoints: `/api/v1/{resource}` via `apiRequest` from `api-client.ts`
