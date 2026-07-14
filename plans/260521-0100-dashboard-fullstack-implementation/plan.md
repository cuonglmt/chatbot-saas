---
title: "Dashboard Fullstack Implementation"
description: "Complete dashboard overhaul: new backend analytics endpoints, AI/KB monitoring, enhanced frontend sections matching design mockup, and new nav pages."
status: needs-fixes
priority: P1
effort: 9.5h
branch: master
tags: [dashboard, analytics, ai-monitoring, kb, frontend, backend, vietnamese]
created: 2026-05-21
reviewed: 2026-05-21
---

# Dashboard Fullstack Implementation

## Overview

End-to-end implementation to bring the operational dashboard up to the design mockup:
- Backend: 2 new DB tables + 6 new analytics endpoint groups
- Frontend: enhanced header with filters, all 6 sections enriched, 4 new pages, sidebar updates

## Phases

| # | Phase | Effort | Status |
|---|-------|--------|--------|
| 1 | [Backend — DB Schema (ai_request_log, kb_query_log)](./phase-01-backend-db-schema.md) | 30min | completed |
| 2 | [Backend — New Analytics Endpoints](./phase-02-backend-analytics-endpoints.md) | 2h | completed |
| 3 | [Frontend — Sidebar & Navigation](./phase-03-frontend-sidebar-nav.md) | 30min | completed |
| 4 | [Frontend — Dashboard Header Enhancement](./phase-04-frontend-dashboard-header.md) | 1h | completed |
| 5 | [Frontend — Dashboard Sections Enhancement](./phase-05-frontend-dashboard-sections.md) | 3h | completed |
| 6 | [Frontend — New Pages](./phase-06-frontend-new-pages.md) | 2h | completed |
| 7 | [Integration Testing & Polish](./phase-07-integration-testing.md) | 1h | needs-fixes |

## Code Review Findings (2026-05-21)

See full report: [code-review-260521-dashboard-fullstack.md](../reports/code-review-260521-dashboard-fullstack.md)

### Fixes Required Before Done

- [ ] **H1** `sla-section.tsx`: field names `frtAvg`/`responseTimeAvg`/`resolutionTimeAvg` don't match API keys `avgFrt`/`avgRt` — SLA timing KPIs always show 0
- [ ] **H2** `AiRequestLog`/`KbQueryLog` tables never written to — AI provider stats and KB usage endpoints permanently empty; add instrumentation to `ConversationAnalyzerService` and search service (or document as Phase 8)
- [ ] **H3** `getSlaKpi`: `asmId`/`tier` filter params silently ignored — apply filters or add UI note
- [ ] **M1+M2** `downloadCsv`: append anchor to DOM before click; check `resp.ok` before blob conversion
- [ ] **M3** `WorkloadSection`: pass `asmId` into `asmWorkloadApi.balance()` call
- [ ] **M4** Extract duplicated `getSince` to `analytics.utils.ts`
- [ ] **L4** `sla-section.tsx`: hardcoded "7 ngày" label doesn't update with `days` prop

**Total effort:** ~9.5h

## Key Dependencies

- Phase 1 must complete before Phase 2 (migration needed for new service queries)
- Phase 2 must complete before Phase 5/6 (frontend consumes new endpoints)
- Phase 3 can run parallel to Phase 2
- Phase 4 can run parallel to Phase 2
- Phase 5 depends on Phase 4 (filter props flow from header → sections)
- Phase 6 depends on Phase 2 (AI monitoring page needs new endpoints)
- Phase 7 depends on all prior phases

## Research Reports

- [Backend Gap Analysis](./research/researcher-01-backend-gaps.md)
- [Frontend Gap Analysis](./research/researcher-02-frontend-gaps.md)

## Architecture Summary

```
apps/api/
  prisma/schema.prisma              ← Phase 1: add AiRequestLog, KbQueryLog
  src/modules/analytics/
    analytics-ai.service.ts         ← Phase 2: new
    analytics-export.service.ts     ← Phase 2: new
    analytics.controller.ts         ← Phase 2: extend
    analytics.module.ts             ← Phase 2: extend
  src/modules/health/
    health.controller.ts            ← Phase 2: new /health/detail
  src/scheduler/
    ticket-scheduler.service.ts     ← Phase 2: extend status

apps/web/
  src/components/app-sidebar.tsx    ← Phase 3: rename groups, add items
  src/routes/_authenticated/
    ai-monitoring.tsx               ← Phase 6: new
    reports.tsx                     ← Phase 6: new
    documents.tsx                   ← Phase 6: new
  src/components/dashboard/
    dashboard-header.tsx            ← Phase 4: new (extracted from dashboard.tsx)
    date-range-picker.tsx           ← Phase 4: new
    filter-bar.tsx                  ← Phase 4: new
    sla-section.tsx                 ← Phase 5: enhance
    ticket-section.tsx              ← Phase 5: enhance
    workload-section.tsx            ← Phase 5: enhance
    ai-section.tsx                  ← Phase 5: enhance
    kb-section.tsx                  ← Phase 5: enhance
    executive-section.tsx           ← Phase 5: enhance
  src/routes/_authenticated/
    dashboard.tsx                   ← Phase 4+5: wire filters
  src/lib/api.ts                    ← Phase 2+6: extend analyticsApi
```
