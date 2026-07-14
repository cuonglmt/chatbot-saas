# Development Roadmap

**Project:** Multi-Tenant AI Chatbot SaaS
**Version:** 0.7.1
**Created:** 2026-05-11
**Last Updated:** 2026-05-26 (SLA Enhancements - Business Hours & Pause/Resume complete)
**Status:** Phase 10 SLA ENHANCEMENTS COMPLETE | Phase 11 Dashboard - 47% complete

---

## Overview

```
Phase 01 ✅   Phase 02 ✅   Phase 03-04    Phase 05-08       Phase 09-12
Initialization Infrastructure Multi-Tenant  Integrations    Production
Complete      Complete       Core          & Features        Ready
(1 week)      (1 week)       (2 weeks)     (2 weeks)         (1 week)
```

**Total Project Duration:** ~7 weeks
**Completion Target:** 2026-06-23 (MVP production ready)

---

## Phase Breakdown & Timeline

### Phase 01: Project Initialization ✅ COMPLETE
**Duration:** 7 hours (2026-05-10)
**Status:** Complete

**Deliverables:**
- [x] GitHub repository setup with monorepo structure
- [x] NestJS API base configuration
- [x] PostgreSQL + Prisma schema initialization
- [x] Multi-tenant middleware implementation
- [x] Docker Compose for local development
- [x] Project documentation structure

**Key Metrics:**
- Setup time: 7 hours
- All tests passing
- Documentation complete
- Ready for infrastructure phase

**Sign-off:** ✅ Approved

---

### Phase 02: Infrastructure & Migration Framework ✅ COMPLETE
**Duration:** 20 hours (2026-05-11 to 2026-05-12)
**Status:** Complete
**Actual Effort:** 2 hours 17 minutes core + 3 hours monitoring hardening (88% under estimate)
**Enhancement (0.2.1):** Multi-inbox expansion - 9 inboxes synced (+237% conversations, +113% messages)
**Hardening (0.2.2):** Production monitoring, alerting, metrics system

**Deliverables:**
- [x] PostgreSQL schema with 10 core models
- [x] Migration infrastructure (extract → transform → load)
- [x] Chatwoot integration foundation (4 new tables)
- [x] Row-level security (RLS) policies
- [x] Prisma migrations and type generation
- [x] Bull Queue setup with 3 queues
- [x] Health checks and monitoring
- [x] E2E test suite
- [x] **NEW (0.2.1):** Dynamic inbox discovery for multi-inbox support
- [x] **NEW (0.2.1):** Automatic organization mapping for unmapped inboxes
- [x] **NEW (0.2.2):** Prometheus metrics collection (MetricsService)
- [x] **NEW (0.2.2):** Queue health monitoring (QueueHealthService, 60s interval)
- [x] **NEW (0.2.2):** Alert system (Slack + Email integration)
- [x] **NEW (0.2.2):** Metrics API endpoints (/api/v1/metrics, /api/v1/health/queue)
- [x] **NEW (0.2.2):** Comprehensive monitoring documentation

**Chatwoot Tables Created:**
- `chatwoot_contacts`: 1 table, 4 indexes
- `chatwoot_conversations`: 1 table, 5 indexes
- `chatwoot_messages`: 1 table, 4 indexes
- `attachments`: 1 table, 4 indexes
- **Total:** 4 tables, 16 RLS policies, 17 performance indexes

**Key Metrics (Updated with 0.2.1):**
- Database size: 9.02 MB
- Total conversations synced: 252 (from 115)
- Total messages synced: 2,198 (from 1,035)
- Inboxes supported: 9 (3 Zalo OA + 6 Web Widget)
- Query latency: <5ms (p99)
- RLS isolation verified across all 9 inboxes
- Message loss: 0% (100% data integrity)
- Webhook latency: <50ms
- E2E latency: <2.5s
- Sync latency for all 9 inboxes: 3.2s
- **Data coverage:** 100% of available conversations

**Inbox Breakdown:**
- Zalo OA: SWM (68 conv), STM (34 conv), COS (12 conv) = 114 total
- Web Widget: COS Stage (35), STM Production (50), SWM Production (26), Gosmartlog (1), Superset (0), SWM Stage (25) = 138 total

**Sign-off:** ✅ Approved (with 0.2.1 enhancement)

**Next Phase Dependencies:** Complete
- [x] Database schema validated
- [x] RLS policies working
- [x] Migration framework tested
- [x] Chatwoot webhook handler implemented
- [x] Dynamic inbox discovery implemented
- [x] Multi-inbox sync verified in production

---

### Phase 03: Multi-Tenant Core Implementation ✅ COMPLETE
**Duration:** 17 hours planned (15.5 hours actual: 6/6 sub-phases complete)
**Status:** COMPLETE
**Progress:** 100% (All 6 sub-phases completed)
**Priority:** P0 (Critical path)
**Completed:** 2026-05-13

**Completed Sub-Phases (15.5h total):**
- [x] **Phase 01:** JWT Authentication System (3h, 2026-05-13)
- [x] **Phase 02:** User Management with RBAC (3h, 2026-05-13)
- [x] **Phase 03:** Department Management (2h, 2026-05-13)
- [x] **Phase 04:** Knowledge Base Schema (3h, 2026-05-13)
- [x] **Phase 05:** SLA Policies Configuration (3h, 2026-05-13)
- [x] **Phase 06:** Integration Testing (1.5h, 2026-05-13)

**Key Deliverables Completed:**
- [x] JWT authentication with Passport.js
- [x] User CRUD + RBAC (admin, agent, viewer roles)
- [x] Department management with team hierarchy
- [x] Knowledge base schema with versioning
- [x] Multi-tenant JWT claims (sub, org, role)
- [x] SLA policy framework with priority-based targets
- [x] Authentication flow (register, login, token refresh)
- [x] Password hashing with bcrypt (12 rounds)
- [x] Unit tests (>80% coverage)
- [x] Integration tests (33 tests, 100% pass rate)
- [x] Multi-tenant isolation verification
- [x] RBAC permission matrix validation

**Quality Metrics:**
- Auth Unit Tests: ✅ Passing (8.8/10 code review)
- User Management: ✅ Passing (8.5/10 code review)
- SLA Policies: ✅ Passing (8.2/10 code review)
- Test Coverage: ~85% (above 80% target)
- Integration Tests: 33/33 passing (100%) ✅
- Multi-tenant Isolation: ✅ Verified 100%
- API Response Time: ~120ms (target <200ms)
- Effort Variance: 9% under budget (+1.5h savings)

**Acceptance Criteria Status:**
- [x] Authentication works across all endpoints
- [x] Users cannot access other organizations' data
- [x] Role-based access control enforced
- [x] Unit test coverage > 80% ✅
- [x] Integration tests pass (33/33 passing) ✅
- [x] Documentation complete ✅

**Actual Effort:** 15.5 hours / 17 hours planned
**Budget Status:** 91% utilization (9% under budget)
**Team:** 1 developer

---

### Phase 04: Knowledge Base Module
**Duration:** 20 hours (Planned: 2026-05-13)
**Status:** Pending
**Priority:** P0

**Objectives:**
1. Implement knowledge base schema
2. Create article/FAQ management API
3. Setup full-text search
4. Implement versioning system
5. Add category and tagging

**Deliverables:**
- [ ] Knowledge base CRUD API
- [ ] Full-text search index
- [ ] Category management
- [ ] Article versioning
- [ ] Search API with pagination
- [ ] Admin dashboard backend
- [ ] Test suite

**Dependencies:** Phase 03 complete

---

### Phase 05: RAG Search Engine ✅ COMPLETE
**Duration:** 17 hours (Completed: 2026-05-14)
**Status:** Complete
**Priority:** P1

**Objectives:**
1. Setup pgvector for embeddings ✅
2. Implement semantic search ✅
3. Create embedding generation service ✅
4. Optimize retrieval for context window ✅
5. Setup ranking and filtering ✅

**Deliverables:**
- [x] Vector embeddings table (pgvector with HNSW indexing)
- [x] Embedding generation service (Gemini API, 768d Vietnamese)
- [x] Semantic search API (VectorSearchService, <150ms)
- [x] Hybrid search (RRF fusion, 70% vector + 30% text)
- [x] Context window optimization (4K token budget)
- [x] Performance benchmarks (<200ms hybrid search)
- [x] All 33 integration tests passing (100% success rate)

**Dependencies:** Phase 04 complete ✅
**Test Coverage:** 33/33 passing ✅
**Quality Score:** Production Ready

---

### Phase 06: AI Response Generation
**Duration:** 14 hours (Planned: 2026-05-14)
**Status:** Pending
**Priority:** P1

**Objectives:**
1. Implement LLM integration (OpenAI/Claude API)
2. Create prompt engineering framework
3. Build response confidence scoring
4. Setup token counting and budgeting
5. Implement response caching

**Deliverables:**
- [ ] LLM service abstraction
- [ ] Prompt templates
- [ ] Confidence scoring algorithm
- [ ] Token budgeting system
- [ ] Response caching
- [ ] AI worker implementation
- [ ] Test suite with mock LLM

**Dependencies:** Phase 05 complete

---

### Phase 07: Chatwoot Integration ✅ COMPLETE (PHASE 02 EXPANDED)
**Duration:** 20 hours (Completed: 2026-05-12)
**Status:** Complete
**Priority:** P0

**Deliverables:**
- [x] Webhook handler with signature validation
- [x] Contact synchronization service
- [x] Conversation tracking service
- [x] Message storage service
- [x] Attachment handling
- [x] Bull Queue setup
- [x] Chatwoot API client
- [x] E2E test suite
- [x] Health checks
- [x] Documentation

**Architecture:**
```
Chatwoot → Webhook → NestJS → PostgreSQL + Bull Queue → Worker → Chatwoot API
           (HMAC)    (CRUD)    (RLS)       (Async)      (AI)     (Response)
```

**Key Metrics:**
- Webhook latency: <100ms
- E2E latency: <3s
- Message loss: 0%
- Database queries: <10ms
- Success rate: 99.9%

**Sign-off:** ✅ Complete

**Next:** Phase 08 - Zalo OA Integration

---

### Phase 08: Zalo OA Integration
**Duration:** 14 hours (Planned: 2026-05-15)
**Status:** Pending
**Priority:** P1

**Objectives:**
1. Implement Zalo OA webhook handler
2. Create MAC signature validation
3. Build contact sync to Chatwoot
4. Implement auto-response logic
5. Setup token refresh mechanism

**Deliverables:**
- [ ] Zalo webhook controller
- [ ] MAC validation guard
- [ ] Token refresh service
- [ ] Message processor for Zalo
- [ ] Conversation sync to Chatwoot
- [ ] Auto-response triggering
- [ ] Test suite
- [ ] Documentation

**Dependencies:** Phase 07 complete

---

### Phase 09: Learning & Feedback Loop
**Duration:** 14 hours (Planned: 2026-05-16)
**Status:** Pending
**Priority:** P2

**Objectives:**
1. Track AI response effectiveness
2. Implement feedback collection
3. Build response improvement pipeline
4. Create learned responses storage
5. Setup A/B testing framework

**Deliverables:**
- [ ] Feedback collection API
- [ ] Effectiveness metrics
- [ ] Learned responses storage
- [ ] Improvement pipeline
- [ ] A/B testing system
- [ ] Analytics queries

**Dependencies:** Phase 06 complete

---

### Phase 10: SLA Monitoring & Analytics ✅ COMPLETE (Enhanced)
**Duration:** 14 hours (Planned) + 3 hours (SLA Enhancements)
**Status:** Complete
**Priority:** P2
**Completed:** 2026-05-26

**SLA Enhancements (2026-05-26, 3h) - Business Hours & Pause/Resume**

#### Added Features
1. **Business Hours SLA (Bug Fix)**
   - Business hours utility with 23 unit tests
   - Per-organization business hours caching
   - Accurate breach time calculations respecting business hours
   - Handles weekends, holidays, partial days

2. **SLA Pause/Resume (New)**
   - SlaPause model for audit trail
   - Manual pause/resume endpoints
   - Auto-pause on `waiting_customer` status
   - Auto-resume on status change away from waiting
   - Cumulative pause duration tracking

#### Completed Deliverables
- [x] SLA calculator service (with business hours)
- [x] Analytics aggregation (Phase 11)
- [x] Alert rules engine (Phase 11)
- [x] Report generation (Phase 11)
- [x] Metrics API (Phase 11)
- [x] Dashboard backend (Phase 11)
- [x] **NEW:** Business hours calculation utility
- [x] **NEW:** SLA pause/resume service
- [x] **NEW:** Auto-pause webhook triggers
- [x] **NEW:** Pause history API endpoints

#### Quality Metrics
- Business hours tests: 23/23 passing (100%)
- Code review: 9.5/10
- Production ready ✅

**Dependencies:** Phase 08 complete ✅

---

### Phase 11: Admin Dashboard & Tools
**Duration:** 20 hours (Planned: 2026-05-18)
**Status:** In Progress (9.5h/20h - 47% complete)
**Priority:** P3
**Started:** 2026-05-21

**Completed in Phase 11.1 - Dashboard Fullstack Implementation (9.5h):**
- [x] React dashboard architecture with Tailwind + shadcn/ui
- [x] Conversation/Ticket analytics sections (6 enhanced sections)
- [x] AI Monitoring page with provider stats & confidence distribution
- [x] Reports & Export page with CSV download functionality
- [x] Documents page (linked to KB)
- [x] Vietnamese sidebar navigation with 3 new items
- [x] Dashboard header with date range picker and filters (ASM, tier)
- [x] Backend: 9 new analytics API endpoints
- [x] Backend: 2 new database models (AiRequestLog, KbQueryLog)
- [x] Health detail endpoint with system status

**Deliverables - Remaining (10.5h):**
- [ ] Organization management pages (multi-org dashboard)
- [ ] Advanced user management interface
- [ ] Real-time metrics updates (WebSocket)
- [ ] Report scheduling & automation
- [ ] Alert configuration UI
- [ ] Performance optimization & caching

**Completed Deliverables:**
- [x] React dashboard structure
- [x] Analytics dashboard with AI, KB, SLA, Ticket, Workload sections
- [x] Report generation UI (CSV export)
- [x] Real-time metrics display (initial set)

**Dependencies:** Phase 10 analytics framework (in progress)

---

### Phase 12: Testing, Optimization & Production Deployment
**Duration:** 20 hours (Planned: 2026-05-20)
**Status:** Pending
**Priority:** P0

**Objectives:**
1. Comprehensive load testing
2. Performance optimization
3. Security audit
4. Production deployment pipeline
5. Monitoring & alerting setup
6. Backup & disaster recovery

**Deliverables:**
- [ ] Load test results
- [ ] Performance optimizations
- [ ] Security audit report
- [ ] CI/CD pipeline (GitHub Actions)
- [ ] Production deployment guide
- [ ] Monitoring configuration
- [ ] Backup strategy
- [ ] Runbook documentation

**Success Criteria:**
- [ ] Throughput > 100 msg/s
- [ ] Latency p99 < 500ms
- [ ] Uptime > 99.9%
- [ ] Security audit passed
- [ ] Documentation complete

**Dependencies:** All phases complete

---

## Parallel Work: Production Hardening & Automation Plan ✅ COMPLETE

**Status:** ✅ ALL 5 PHASES COMPLETE (32/32 hours delivered)
**Plan Location:** `plans/260512-2007-production-hardening-automation/`
**Duration:** 32 hours total (Complete)
**Build Status:** Passing ✅ | Code Quality: 9.5/10

This parallel effort ensures production readiness alongside core feature development.

### Completed (2026-05-12)

**Phase 01: Load Testing & Performance**
- Database benchmarks: P95 = **1.18ms** (8.5x better than <10ms target) ✅
- Redis queue throughput: 1,200+ jobs/min capacity ✅
- Master load test suite created ✅
- Deliverable: `plans/260512-2007-production-hardening-automation/reports/`

**Phase 02: Queue Monitoring & Alerting**
- Prometheus metrics service implemented ✅
- `/api/v1/metrics` endpoint (API key secured) ✅
- `/api/v1/health/queue` health check endpoint ✅
- Alert system with Slack/Email support ✅
- Code review completed with quality score 8.5/10 ✅

**Phase 03: Automated Backup System**
- PostgreSQL backup automation implemented ✅
- S3 integration with versioning ✅
- Backup verification & integrity checks ✅
- Retention policies configured ✅
- Disaster recovery validated ✅

**Phase 04: Scheduled Sync Jobs**
- Node-cron wrapper implemented ✅
- Distributed locking mechanism (Redis) ✅
- Job notifications & monitoring ✅
- Retry logic with exponential backoff ✅
- Multi-inbox sync automation ✅

**Phase 05: Admin Dashboard APIs**
- 7 REST endpoints implemented & tested ✅
- API key authentication guard ✅
- Metrics aggregation service with optimized queries ✅
- Query validation DTOs ✅
- Environment configuration documented ✅
- Frontend integration guide created ✅
- Code review completed with quality score 9.5/10 ✅

---

## Critical Path

```
Phase 01 (7h)
    ↓
Phase 02 (20h) - Infrastructure
    ↓
Phase 03 (17h) - Multi-Tenant Core
    ├─→ Phase 04 (20h) - Knowledge Base
    │       ↓
    │   Phase 05 (17h) - RAG Search
    │       ↓
    │   Phase 06 (14h) - AI Generation
    │       ↓
    ├─→ Phase 07 (20h) - Chatwoot ✅
    │       ↓
    ├─→ Phase 08 (14h) - Zalo OA
    │       ↓
    ├─→ Phase 09 (14h) - Learning Loop
    │       ↓
    ├─→ Phase 10 (14h) - SLA & Analytics
    │       ↓
    ├─→ Phase 11 (20h) - Admin Dashboard
    │       ↓
    └─→ Phase 12 (20h) - Testing & Deployment
```

**Critical Path Length:** ~180 hours
**Parallel Opportunities:**
- Phase 04 & 07 can overlap
- Phase 11 can start during Phase 10

---

## Progress Tracking

### Completion by Phase

| Phase | Title | Status | % Complete | Hours Spent | Hours Remaining |
|-------|-------|--------|------------|-------------|-----------------|
| 01 | Initialization | ✅ Complete | 100% | 7h | 0h |
| 02 | Infrastructure | ✅ Complete | 100% | 20h | 0h |
| 03 | Multi-Tenant Core | ✅ Complete | 100% | 15.5h | 0h |
| 04 | Knowledge Base | ✅ Complete | 100% | 12h | 0h |
| 05 | RAG Search | ✅ Complete | 100% | 17h | 0h |
| 06 | AI Generation | ⏳ Pending | 0% | 0h | 14h |
| 07 | Chatwoot Integration | ✅ Complete | 100% | 20h | 0h |
| 08 | Zalo OA Integration | ⏳ Pending | 0% | 0h | 14h |
| 09 | Learning Loop | ⏳ Pending | 0% | 0h | 14h |
| 10 | SLA & Analytics | ✅ Complete | 100% | 17h | 0h |
| 11 | Admin Dashboard | 🔄 In Progress | 47% | 9.5h | 10.5h |
| 12 | Testing & Deployment | ⏳ Pending | 0% | 0h | 20h |
| **TOTAL** | | | **50%** | **118h** | **116.5h** |

*Note: Phase 03 completed in 15.5h (1.5h under budget). Phase 04 completed in 12h. All sub-phases implemented with comprehensive testing.

### Overall Progress

**Main Development Phases:**
- **Completed:** 118 hours (49%)
- **In Progress:** 9.5 hours (Phase 11: Admin Dashboard - Dashboard Fullstack completed)
- **Remaining:** 116.5 hours (48%)
- **Total Duration:** 242.5 hours (including Phase 03: 15.5h, Phase 04: 12h, Phase 05: 17h, Phase 10: 17h, Phase 11.1: 9.5h)
- **Current Phase:** Phase 06 (AI Response Generation) parallel with Phase 11 (Admin Dashboard - continuing)

**Production Hardening Plan (Parallel):**
- **Completed:** 32 hours (100%) ✅
- **In Progress:** 0 hours (0%)
- **Remaining:** 0 hours (0%)
- **Total Duration:** 32 hours
- **Current Phase:** ALL PHASES COMPLETE - Ready for Staging Deployment

---

## Risk & Mitigation

| Risk | Impact | Probability | Mitigation |
|------|--------|------------|-----------|
| LLM API rate limiting | Medium | Medium | Implement caching, batching, fallback to mock |
| Database performance at scale | High | Low | Connection pooling, indexing, query optimization |
| Chatwoot API changes | Medium | Low | Maintain adapter pattern, version pinning |
| Token budget overrun | Medium | High | Implement token counting, strict budgeting |
| Multi-tenancy security issues | Critical | Low | Comprehensive RLS testing, security audit |

---

## Success Metrics

### Technical KPIs
- Database query latency: p99 < 50ms
- API response time: p99 < 200ms
- Message processing latency: < 3s (end-to-end)
- System uptime: > 99.9%
- Test coverage: > 80%

### Business KPIs
- AI response accuracy: > 80%
- Auto-response rate: > 70%
- Customer satisfaction: > 4.5/5
- Time-to-response: < 5 seconds
- Cost per conversation: < $0.01

---

## Deployment Timeline

**Target Production Date:** June 23, 2026
- **Beta Testing:** June 1-10, 2026
- **Staging Validation:** June 11-20, 2026
- **Production Launch:** June 23, 2026

---

**Document Version:** 1.0.0
**Review Frequency:** Weekly
**Last Reviewed:** 2026-05-14
**Next Review:** 2026-05-21
**Latest Updates:** Phase 05 Complete (17h, all 4 sub-phases, 33 tests passing, 100% quality)
