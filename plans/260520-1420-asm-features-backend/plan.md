---
title: "ASM Features Backend Implementation"
description: "Backend implementation of Customer management, ASM assignment, enhanced ticket classification, SLA risk engine, escalation tracking, customer KB, ASM workload metrics, and analytics API."
status: reviewed
priority: P1
effort: 22h
branch: master
tags: [asm, customer, sla, escalation, analytics, jira, nestjs, prisma]
created: 2026-05-20
reviewed: 2026-05-20
---

# ASM Features Backend - Overview Plan

## Phases

| # | Phase | Files | Effort | Status |
|---|-------|-------|--------|--------|
| 01 | [Database Schema](./phase-01-database-schema.md) | schema.prisma + migration | 3h | done |
| 02 | [Customer Module](./phase-02-customer-module.md) | customers module CRUD + ASM assignment | 3h | done |
| 03 | [Enhanced Ticket Classification](./phase-03-ticket-classification.md) | JiraTicket fields + AI analyzer updates | 2.5h | done |
| 04 | [SLA Risk Engine](./phase-04-sla-risk-engine.md) | SLA countdown, breach detection, aging | 3.5h | done |
| 05 | [Escalation Tracking](./phase-05-escalation-tracking.md) | Escalation entity + auto-rules | 2.5h | done |
| 06 | [Customer KB Visibility](./phase-06-customer-kb.md) | KB customer scope + recommendations | 2h | done |
| 07 | [Analytics API](./phase-07-analytics-api.md) | SLA trends, heatmap, customer group stats | 3h | done |
| 08 | [ASM Workload Metrics](./phase-08-asm-workload.md) | Workload aggregate endpoints | 2.5h | done |

## Code Review Findings (2026-05-20)

See full report: [reports/260520-1454-code-review.md](./reports/260520-1454-code-review.md)

**Must fix before commit:**
- C-1: `jira-ticket.service.ts` passes `'system-scheduler'` (non-UUID) to `audit_logs.user_id` UUID column — runtime crash on every scheduled ticket creation
- H-2: `auto-escalation.service.ts` — both cron queries missing `organizationId` filter (cross-tenant scope)
- H-3: `PATCH /customers/:id/assign-asm` — raw `@Body('asmId')` bypasses UUID validation

**Should fix:**
- H-1: `sla-breach-updater.service.ts` — cross-org cron query (document or scope)
- H-4: `validateAsmBelongsToOrg` — no role check, any viewer can be assigned as ASM
- H-5/H-6/H-7: N+1 queries in analytics endpoints (compliance trend, by-ASM, FRT-by-module)
- M-2/M-3/M-4: Missing transactions and TOCTOU in update paths

## Key Dependencies

```
Phase 01 (DB schema) → All phases (new fields/models needed first)
Phase 02 (Customer) → Phase 03 (customerId FK on JiraTicket)
Phase 02 (Customer) → Phase 04 (customer tier SLA targets)
Phase 02 (Customer) → Phase 07 (customer group analytics)
Phase 03 (Ticket Classification) → Phase 04 (module-aware SLA)
Phase 04 (SLA Risk) → Phase 07 (SLA analytics)
Phase 05 (Escalation) → Phase 07 (escalation metrics)
Phase 02 + Phase 04 → Phase 08 (ASM workload)
```

## New Modules to Create

```
apps/api/src/modules/customers/          # Phase 02
apps/api/src/modules/sla-risk/           # Phase 04
apps/api/src/modules/escalations/        # Phase 05
apps/api/src/modules/analytics/          # Phase 07
apps/api/src/modules/asm-workload/       # Phase 08
```

## Existing Files Modified

- `apps/api/prisma/schema.prisma` — new Customer, Escalation models; new fields on JiraTicket, KnowledgeBase
- `apps/api/src/ai-engine/conversation-analyzer.service.ts` — add issueSubCategory to IssueData
- `apps/api/src/integrations/jira/jira-ticket.service.ts` — populate customerId/asmId on create
- `apps/api/src/integrations/jira/jira-ticket-query.service.ts` — new filter fields
- `apps/api/src/integrations/jira/dto/list-jira-tickets.dto.ts` — add module/asm/customer filters
- `apps/api/src/scheduler/ticket-scheduler.service.ts` — populate customerId/asmId via contact lookup
- `apps/api/src/modules/knowledge-base/knowledge-base.service.ts` — customer visibility filter
- `apps/api/src/app.module.ts` — register new modules

## Non-Goals (Backend Only)

- No frontend components
- No Zalo/Notion integration changes
- No changes to existing Chatwoot webhook flow
- No Queue/Bull changes
