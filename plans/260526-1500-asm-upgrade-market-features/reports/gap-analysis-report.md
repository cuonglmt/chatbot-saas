# Gap Analysis Report: He Thong Hien Tai vs ASM Hang Dau

**Date**: 2026-05-26
**Market Research**: 8 platforms analyzed (Zendesk, Salesforce, Freshdesk, HubSpot, ServiceNow, Jira SM, Intercom, Zoho Desk)

---

## 1. Feature Matrix: Current vs Market Leaders

| Feature | Our System | Zendesk | Salesforce | Freshdesk | HubSpot | Gap |
|---------|-----------|---------|------------|-----------|---------|-----|
| **Ticket Management** | ✅ Full | ✅ | ✅ | ✅ | ✅ | None |
| **SLA Tracking** | ✅ Tier-based | ✅ AI-pred | ✅ Advanced | ✅ | ✅ Basic | Business hours |
| **Business Hours SLA** | ❌ 24/7 only | ✅ | ✅ | ✅ | ✅ | **P0 - Phase 01** |
| **Predictive SLA Breach** | ❌ | ✅ Only | ❌ | ❌ | ❌ | **P0 - Phase 02** |
| **Customer Management** | ✅ Tier/VIP/ASM | ✅ | ✅ | ✅ | ✅ | None |
| **Customer Health Score** | ❌ | ❌ | ✅ | ❌ | ✅ Best | **P1 - Phase 03** |
| **Notifications** | ❌ | ✅ | ✅ | ✅ | ✅ | **P1 - Phase 04** |
| **CSAT/NPS** | ❌ (fields exist) | ✅ | ✅ | ✅ | ✅ | **P1 - Phase 05** |
| **Sentiment Analysis** | ❌ | ✅ Best | ✅ | ❌ | ❌ | **P2 - Phase 06** |
| **Intelligent Routing** | ❌ (fixed ASM) | ✅ | ✅ Best | ✅ | ❌ | **P2 - Phase 07** |
| **Customer Lifecycle** | ❌ (isActive only) | ❌ | ✅ | ❌ | ✅ Best | **P2 - Phase 08** |
| **SLA Pause/Resume** | ❌ | ✅ | ✅ | ✅ | ❌ | **P3 - Phase 09** |
| **Custom SLA/Customer** | ❌ (tier only) | ✅ | ✅ | ✅ | ❌ | **P3 - Phase 10** |
| **Escalation (Auto)** | ✅ | ✅ | ✅ | ✅ | ✅ | None |
| **Escalation (Workflow)** | ⚠️ Basic | ✅ | ✅ | ✅ | ✅ | Minor |
| **Workload Balancing** | ✅ | ✅ | ✅ | ❌ | ❌ | None |
| **AI Conversation Analysis** | ✅ Multi-LLM | ✅ 18B | ✅ | ✅ | ❌ | None |
| **Knowledge Base (RAG)** | ✅ pgvector | ✅ | ✅ | ✅ | ✅ | None |
| **Analytics/Dashboards** | ✅ 18+ endpoints | ✅ | ✅ | ✅ | ✅ | None |
| **CSV Export** | ✅ | ✅ | ✅ | ✅ | ✅ | None |
| **Multi-channel** | ✅ via Chatwoot | ✅ Best | ✅ | ✅ | ✅ | None |
| **Jira Integration** | ✅ Deep | ❌ | ❌ | ❌ | ❌ | **Advantage** |
| **Scheduler/Automation** | ✅ n8n-style | ✅ | ✅ | ✅ | ✅ | None |

## 2. Scoring Summary

| Category | Current Score | After Upgrades | Market Leader Score |
|----------|--------------|----------------|-------------------|
| Ticket Management | 9/10 | 9/10 | 9/10 (Jira SM) |
| SLA Management | 6/10 | **9/10** | 9/10 (Salesforce) |
| Customer Intelligence | 5/10 | **8/10** | 9/10 (HubSpot) |
| Automation | 8/10 | **9/10** | 9/10 (Zendesk) |
| AI/ML | 7/10 | **9/10** | 9/10 (Zendesk) |
| Analytics | 8/10 | **9/10** | 9/10 (Salesforce) |
| Notifications | 0/10 | **8/10** | 9/10 (All) |
| Overall | **6.1/10** | **8.7/10** | 9/10 |

## 3. Competitive Positioning After Upgrades

### Unique Advantages (vs market)
1. **Predictive SLA Breach** - Only Zendesk has this (and it's their premium tier)
2. **Deep Jira Integration** - No other ASM platform has native Jira ticket creation
3. **Multi-LLM Chain** - Fault-tolerant AI with auto-fallback (unique)
4. **Vietnamese-first** - UI, AI analysis, prompts all in Vietnamese
5. **RAG-powered KB** - pgvector semantic search (competitive with Zendesk)

### Remaining Gaps (post-upgrade)
1. Omnichannel native (rely on Chatwoot)
2. Autonomous AI agent (Intercom Fin does 20-30% auto-resolution)
3. Field operations / dispatch
4. Mobile app
5. 200+ marketplace integrations

## 4. Implementation Priority Matrix

```
                  HIGH IMPACT
                      |
    Phase 02          |  Phase 01
    (Predictive)      |  (Business Hours)
    Phase 04          |
    (Notifications)   |
                      |
LOW EFFORT ───────────┼──────────── HIGH EFFORT
                      |
    Phase 10          |  Phase 07
    (Custom SLA)      |  (Routing)
    Phase 08          |
    (Lifecycle)       |
                      |
                  LOW IMPACT
```

## 5. Total Estimated Effort

| Phase | Feature | Effort | Priority |
|-------|---------|--------|----------|
| 01 | Business Hours SLA | 1-2 days | P0 |
| 02 | Predictive SLA Breach | 2-3 days | P0 |
| 03 | Customer Health Score | 2 days | P1 |
| 04 | Notification System | 2-3 days | P1 |
| 05 | CSAT/NPS Tracking | 1.5 days | P1 |
| 06 | Sentiment Analysis | 1.5 days | P2 |
| 07 | Intelligent Routing | 2 days | P2 |
| 08 | Customer Lifecycle | 1 day | P2 |
| 09 | SLA Pause/Resume | 1 day | P3 |
| 10 | Custom SLA per Customer | 0.5 day | P3 |
| **Total** | | **15-19 days** | |

### Sprint Plan
- **Sprint 1 (Week 1)**: Phase 01 + 02 (Business Hours + Predictive SLA) = 3-5 days
- **Sprint 2 (Week 2)**: Phase 03 + 04 + 05 (Health + Notifications + CSAT) = 5.5-8 days
- **Sprint 3 (Week 3)**: Phase 06 + 07 + 08 (Sentiment + Routing + Lifecycle) = 4.5 days
- **Sprint 4 (Week 4)**: Phase 09 + 10 (Pause + Custom SLA) = 1.5 days + polish/testing

## 6. Database Schema Changes Summary

### New Models (6)
1. `Holiday` - Business hours holidays
2. `CustomerHealthScore` - Health score history
3. `Notification` - In-app notifications
4. `NotificationPreference` - User notification settings
5. `CsatSurvey` - Customer satisfaction surveys
6. `CustomerLifecycleEvent` - Lifecycle audit trail
7. `SlaPause` - SLA pause/resume tracking

### Modified Models (3)
1. `JiraTicket` - +breachProbability, predictedResolveAt, riskFactors, sentimentScore, sentimentLabel, urgencyLevel, totalPausedMinutes, isPaused
2. `Customer` - +healthScore, healthStatus, lifecycleStage, lifecycleChangedAt, customFrtMinutes, customRtMinutes
3. `ChatwootConversation` - +sentimentScore, sentimentLabel, urgencyLevel
4. `User` - +skills[], maxConcurrentTickets

### New Modules (4)
1. `customer-health/` - Health score calculation + cron
2. `notifications/` - Notification engine + email
3. `csat/` - CSAT/NPS survey system
4. `routing/` - Intelligent ticket routing (or integrate into scheduler)
