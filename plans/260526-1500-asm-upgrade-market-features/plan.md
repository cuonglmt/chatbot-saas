# ASM Upgrade: Market-Level Features

**Date**: 2026-05-26
**Status**: Planning
**Priority**: High

## Context

Gap analysis giua he thong hien tai va cac ASM hang dau (Zendesk, Salesforce, Freshdesk, HubSpot, Intercom) cho thay he thong da co 95% core features nhung thieu cac tinh nang competitive differentiator.

### He thong da co
- Customer management (tier/VIP/ASM assignment)
- Escalation (auto + manual, 4 reasons)
- SLA Risk tracking (tier-based RT/FRT)
- ASM Workload balancing (4 endpoints)
- Analytics (18+ endpoints, CSV export)
- Jira/Chatwoot integration
- AI conversation analysis (multi-provider chain)
- Knowledge Base with RAG (pgvector)
- Scheduler (auto ticket creation from conversations)

### Thieu (theo market research)
10 tinh nang duoc sap xep theo uu tien va ROI

## Phases Overview

| Phase | Ten | Uu tien | Trang thai | Dependencies |
|-------|-----|---------|------------|--------------|
| 01 | Business Hours SLA | P0 - Critical | Complete | None |
| 02 | Predictive SLA Breach Detection | P0 - Critical | Pending | Phase 01 |
| 03 | Customer Health Scoring | P1 - High | Pending | None |
| 04 | Notification System | P1 - High | Pending | Phase 01, 02 |
| 05 | CSAT/NPS Tracking | P1 - High | Pending | None |
| 06 | Sentiment Analysis | P2 - Medium | Pending | None |
| 07 | Intelligent Routing | P2 - Medium | Pending | Phase 03 |
| 08 | Customer Lifecycle | P2 - Medium | Pending | Phase 03 |
| 09 | SLA Pause/Resume | P3 - Low | Complete | Phase 01 |
| 10 | Custom SLA per Customer | P3 - Low | Pending | Phase 01, 09 |

## Impact Assessment

| Feature | Market Gap | Competitive Advantage | Effort |
|---------|-----------|----------------------|--------|
| Business Hours SLA | Chi Zendesk/Salesforce lam tot | Table stakes | Medium |
| Predictive SLA Breach | Chi Zendesk co | Huge differentiator | High |
| Customer Health Score | Chi HubSpot/Salesforce co | High value | Medium |
| Notification System | Tat ca deu co | Table stakes | Medium |
| CSAT/NPS | Tat ca deu co | Table stakes | Low |
| Sentiment Analysis | Zendesk/Intercom lead | Competitive | Medium |
| Intelligent Routing | Salesforce/Zendesk lead | Competitive | High |
| Customer Lifecycle | HubSpot lead | High value | Low |
| SLA Pause/Resume | Salesforce/ServiceNow co | Nice to have | Low |
| Custom SLA per Customer | Enterprise feature | High value | Low |

## Technical Architecture Changes

### Database (Prisma Schema)
- BusinessHoursConfig model (or JSON in SlaPolicy)
- CustomerHealthScore model
- Notification + NotificationPreference models
- CsatSurvey + CsatResponse models
- SentimentLog model (per message)
- CustomerLifecycleEvent model
- SlaPause model
- CustomerSlaOverride model

### New Modules
- `notifications/` - Email + in-app notification engine
- `customer-health/` - Health score calculation
- `csat/` - Survey + NPS tracking
- `sentiment/` - LLM-based sentiment analysis

### Modified Modules
- `sla-risk/` - Business hours, pause/resume, predictive breach
- `customers/` - Lifecycle states, health score display
- `scheduler/` - Sentiment extraction, routing logic
- `analytics/` - New analytics endpoints

## Research Reports
- [ASM Market Research](../reports/asm-market-research-260526.md)
- [ASM Executive Summary](../reports/asm-executive-summary.md)
