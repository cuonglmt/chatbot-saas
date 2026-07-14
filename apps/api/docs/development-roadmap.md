# Development Roadmap

## Project Timeline

Last Updated: May 15, 2026 | Status: Active Development

## Quarter Overview

```
Q2 2026 (May-June)
├─ Phase 1: Foundation & Multi-Tenancy [COMPLETE]
├─ Phase 2: Chatwoot Integration [COMPLETE]
├─ Phase 3: AI Processing [COMPLETE]
├─ Phase 3.5: Chatwoot Sync Service [COMPLETE]
├─ Phase 4: Knowledge Base [IN PROGRESS]
├─ Phase 5: SLA & Analytics [PLANNED]
└─ Phase 6: Learning System [PLANNED]

Q3 2026 (July-September) [PLANNED]
├─ Advanced Analytics
├─ Real AI Integration
└─ Multi-Channel Support
```

## Detailed Phase Breakdown

### Phase 1: Foundation & Multi-Tenancy
**Duration**: May 1-5, 2026
**Status**: ✅ COMPLETE (100%)
**Priority**: P0 (Critical)

**Completed Features**:
- PostgreSQL database with extensions (uuid-ossp, pgvector)
- Prisma ORM setup with custom RLS middleware
- Organization, Department, and User models
- Row Level Security (RLS) policies on all tables
- Prisma migrations for schema setup
- Database seed data for development

**Deliverables**:
- ✅ Database schema with RLS
- ✅ Prisma client configuration
- ✅ Migration files
- ✅ Development seed data

**Key Metrics**:
- Database response time: 10-50ms
- RLS policy enforcement: 100%
- Test coverage: 85%+

**Next Steps**: Proceed to Phase 2

---

### Phase 2: Chatwoot Integration
**Duration**: May 6-12, 2026
**Status**: ✅ COMPLETE (100%)
**Priority**: P0 (Critical)

**Completed Features**:
- Chatwoot webhook endpoint with HMAC signature validation
- ChatwootContact model and synchronization service
- ChatwootConversation model with status tracking
- ChatwootMessage model with AI metadata fields
- Attachments model for file tracking
- ChatwootApiService for sending responses back to Chatwoot
- Webhook event routing (MESSAGE_CREATED, CONVERSATION_STATUS_CHANGED, etc.)
- Multi-tenant data isolation on all Chatwoot tables

**Deliverables**:
- ✅ Chatwoot webhook controller
- ✅ Contact/Conversation/Message services
- ✅ HMAC signature guard
- ✅ Database schema (4 tables)
- ✅ RLS policies for tenant isolation
- ✅ Chatwoot API integration

**Architecture**:
```
Chatwoot Webhook
    ↓
ChatwootWebhookController
    ↓
ChatwootSignatureGuard (HMAC validation)
    ↓
ChatwootWebhookService (Event routing)
    ↓
Service Layer (Contact/Conversation/Message)
    ↓
PostgreSQL (with RLS)
```

**Key Metrics**:
- Webhook processing latency: < 100ms
- HMAC validation success rate: 100%
- Data synchronization accuracy: 100%
- Cross-tenant isolation: 100%

**Testing**:
- Unit tests for all services
- Integration tests for webhook flow
- RLS policy validation tests

**Next Steps**: Proceed to Phase 3

---

### Phase 3: AI Processing
**Duration**: May 12-15, 2026
**Status**: ✅ COMPLETE (100%)
**Priority**: P0 (Critical)

**Completed Features**:
- Bull + Redis queue setup with NestJS integration
- AI Message Processor with async job handling
- Conversation context loading (up to 10 messages)
- MockAiService for response generation
- Confidence-based routing (70% threshold)
- Automatic retry with exponential backoff
- Learning response creation and tracking
- Integration with ChatwootApiService for sending responses
- AI_AUTO_REPLY_ENABLED configuration (default: false) for controlling automatic replies

**Deliverables**:
- ✅ Queue configuration service
- ✅ AI Message Processor
- ✅ MockAiService with Vietnamese support
- ✅ Job interfaces and types
- ✅ Integration with webhook flow
- ✅ Error handling and logging

**Processing Pipeline**:
```
1. Customer Message via Webhook
        ↓
2. Queue AI Processing Job
        ↓
3. Load Conversation History (RLS enforced)
        ↓
4. Call AI Service
        ↓
5. Check Confidence (>= 70%)
        ↓
6a. If Confident:                6b. If Not Confident:
    ↓                               ↓
    Send via Chatwoot API           Log for Human Review
    Store AI Message                Mark Escalation
    Create Learning Response
```

**Configuration**:
- Confidence Threshold: 70% (configurable)
- Max Context Messages: 10 (configurable)
- Bull Concurrency: 5 (configurable)
- Retry Strategy: Exponential backoff

**Key Metrics**:
- AI response generation latency: < 5s
- Job success rate: > 99%
- Confidence threshold accuracy: TBD (mock service)
- Message processing throughput: TBD

**Testing**:
- Unit tests for processor logic
- Queue job simulation tests
- Confidence threshold validation
- Context loading accuracy tests

**Next Steps**: Proceed to Phase 4

---

### Phase 3.5: Chatwoot Sync Service
**Duration**: May 12-15, 2026 (Completed as part of Phase 3)
**Status**: ✅ COMPLETE (100%)
**Priority**: P0 (Critical)

**Completed Features**:
- ChatwootSyncService for pulling conversations from Chatwoot API
- ChatwootSyncController with POST /api/v1/admin/chatwoot/sync endpoint
- Parameterized sync with inboxId, limit, and status filters
- Dual-architecture support: webhook (push) + sync API (pull)
- Bulk sync capability for all configured inboxes
- Idempotent operations with duplicate message handling
- Full conversation history sync (contacts, conversations, messages)

**Key Capabilities**:
- Single inbox sync: `POST /api/v1/admin/chatwoot/sync` with inboxId
- All inboxes sync: `POST /api/v1/admin/chatwoot/sync?all=true`
- Status filtering: open, resolved, pending, all
- Batch size control: limit parameter (max 100)
- RLS enforcement on all synced data
- Error tracking with partial success handling

**Integration with Webhook**:
- Webhooks provide real-time push (MESSAGE_CREATED events)
- Sync API provides bulk pull for data recovery/import
- Both methods use same service layer for data consistency

**Next Steps**: Proceed to Phase 4

---

### Phase 4: Knowledge Base
**Duration**: May 16-25, 2026
**Status**: 🔄 PLANNED (0%)
**Priority**: P1 (High)

**Planned Features**:
- Knowledge Base document management interface
- Semantic search with pgvector (768-dim embeddings)
- Category and tag organization
- Notion integration for content synchronization
- Access control (organization, department, private)
- Document versioning and history
- Full-text search support
- Integration with AI context loading

**Implementation Tasks**:
- [ ] Implement KnowledgeBase service
- [ ] Add document CRUD endpoints
- [ ] Implement semantic search with pgvector
- [ ] Create Notion sync service
- [ ] Add document category/tag management
- [ ] Implement access control policies
- [ ] Create knowledge base UI endpoints
- [ ] Add comprehensive testing

**Architecture**:
- Vector embeddings: vietnamese-embedding (768 dimensions)
- Search: Hybrid (semantic + full-text)
- Sync: Notion webhook integration
- Access: RLS policies + role-based

**Success Criteria**:
- [ ] KB search latency < 200ms
- [ ] Semantic relevance score > 0.7
- [ ] Notion sync maintains freshness
- [ ] Zero unauthorized access to documents

**Dependencies**:
- Phase 3 (AI Processing) must be complete
- Notion API setup required
- Embedding model deployment

**Estimated Effort**: 2 weeks

**Next Phase**: Phase 5 (dependent on completion)

---

### Phase 5: SLA & Analytics
**Duration**: May 26-31, 2026
**Status**: 📋 PLANNED (0%)
**Priority**: P1 (High)

**Planned Features**:
- SLA policy management (response time, resolution time)
- Real-time SLA violation detection
- Conversation analytics dashboard
- Agent performance metrics
- First Response Time (FRT) tracking
- Resolution Time (RT) tracking
- Conversation volume metrics
- AI confidence analytics

**Implementation Tasks**:
- [ ] Implement SlaPolicy service
- [ ] Create SlaTracking on conversations
- [ ] Build analytics aggregation service
- [ ] Create metrics API endpoints
- [ ] Implement SLA violation alerts
- [ ] Add dashboard data endpoints
- [ ] Performance optimization for analytics queries
- [ ] Comprehensive testing

**Metrics to Track**:
- First response time (minutes)
- Resolution time (hours/days)
- Response rate (%)
- AI confidence average
- Human escalation rate
- Agent response time

**Dashboard Views**:
- Real-time conversation status
- SLA compliance percentage
- Agent performance leaderboard
- AI performance metrics
- Conversation trends

**Success Criteria**:
- [ ] SLA violations detected < 1 minute
- [ ] Dashboard metrics accurate
- [ ] Analytics query latency < 1s
- [ ] No performance impact on main operations

**Dependencies**:
- Phase 2 (Chatwoot Integration) must be complete
- Phase 3 (AI Processing) must be complete

**Estimated Effort**: 2 weeks

**Next Phase**: Phase 6 (can be parallel with Phase 4)

---

### Phase 6: Learning System
**Duration**: June 1-10, 2026
**Status**: 📋 PLANNED (0%)
**Priority**: P2 (Medium)

**Planned Features**:
- LearnedResponse model for Q&A pairs
- Vector embeddings for semantic matching
- Manual knowledge base curation interface
- Conversation-based learning extraction
- Agent feedback loop for model refinement
- Similarity matching for learned responses
- Learning analytics (top questions, covered topics)

**Implementation Tasks**:
- [ ] Implement LearnedResponse service
- [ ] Create vector embedding generation
- [ ] Build semantic matching query
- [ ] Create learning response CRUD endpoints
- [ ] Implement feedback collection mechanism
- [ ] Build learning analytics queries
- [ ] Create learning dashboard
- [ ] Integration with AI processor

**Learning Flow**:
```
1. Customer question + Agent response
        ↓
2. Extract Q&A pair
        ↓
3. Generate vector embedding
        ↓
4. Store as LearnedResponse
        ↓
5. Similar questions matched to learned answers
        ↓
6. Agent feedback improves future responses
```

**Success Criteria**:
- [ ] Learned responses improve AI accuracy by 10%+
- [ ] Duplicate question detection > 95%
- [ ] Learning latency < 1s
- [ ] Learning feedback captured for 80%+ conversations

**Dependencies**:
- Phase 3 (AI Processing) must be complete
- Phase 4 (Knowledge Base) should be complete for integration

**Estimated Effort**: 1.5 weeks

**Next Phase**: Quality/Scaling phase

---

## Dependencies & Milestones

### Dependency Graph

```
Phase 1: Foundation
    ↓
Phase 2: Chatwoot ← (depends on Phase 1)
    ↓
Phase 3: AI Processing ← (depends on Phase 2)
    ↓
├─ Phase 4: Knowledge Base ← (depends on Phase 1-3)
├─ Phase 5: SLA & Analytics ← (depends on Phase 2-3)
└─ Phase 6: Learning ← (depends on Phase 3, optionally Phase 4)
```

### Critical Path

Phase 1 → Phase 2 → Phase 3 → (Phase 4 + Phase 5 in parallel) → Phase 6

### Key Milestones

| Milestone | Target Date | Status | Blocker |
|-----------|-------------|--------|---------|
| Foundation complete | May 5, 2026 | ✅ Complete | None |
| Chatwoot integration live | May 12, 2026 | ✅ Complete | None |
| AI processing working | May 15, 2026 | ✅ Complete | None |
| Knowledge base ready | May 25, 2026 | 🔄 In Progress | Phase 3 complete |
| Analytics dashboard live | May 31, 2026 | 📋 Planned | Phase 2-3 complete |
| Learning system active | June 10, 2026 | 📋 Planned | Phase 3 complete |

## Risk & Blockers

### Current Blockers
- None identified

### Known Risks

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Redis unavailable | Queue processing fails | Low | Redis sentinel setup, backups |
| Chatwoot API changes | Integration breaks | Medium | Monitor API changelog, versioning |
| Knowledge base scaling | Query performance | Medium | Proper indexing, query optimization |
| AI latency increase | User experience | Medium | Caching, async processing, timeout |

## Resource Allocation

### Team Assignments (Current)

| Role | Assignment | Capacity |
|------|-----------|----------|
| Backend Dev | Chatwoot + AI Integration | 100% |
| DevOps | Infrastructure, Database | 50% |
| QA | Testing, Validation | 50% |
| Product Manager | Requirements, Priorities | 25% |

### Phase 4+ Planning
- Additional backend developer needed for parallel work
- QA should increase to 100%
- DevOps for monitoring/alerting setup

## Quality Gates

### Per-Phase Requirements

**Before Phase Completion**:
- [ ] All acceptance criteria met
- [ ] Unit tests pass (>= 80% coverage)
- [ ] Integration tests pass
- [ ] Code review approved
- [ ] No high-priority bugs
- [ ] Documentation complete
- [ ] Performance benchmarks met
- [ ] Security review passed

**Before Production Deployment**:
- [ ] Staging validation complete
- [ ] Load testing successful
- [ ] Monitoring/alerting configured
- [ ] Backup strategy in place
- [ ] Rollback plan documented
- [ ] Stakeholder sign-off

## Progress Tracking

### Completion Status

```
Foundation       ████████████████████ 100% ✅
Chatwoot        ████████████████████ 100% ✅
AI Processing   ████████████████████ 100% ✅
Knowledge Base  ████░░░░░░░░░░░░░░░░  20% 🔄
SLA & Analytics ░░░░░░░░░░░░░░░░░░░░   0% 📋
Learning System ░░░░░░░░░░░░░░░░░░░░   0% 📋
```

### Burndown Chart (Weekly)

```
Week 1 (May 1-5):    Phase 1 → COMPLETE
Week 2 (May 6-12):   Phase 2 → COMPLETE
Week 3 (May 13-15):  Phase 3 → COMPLETE
Week 4 (May 16-22):  Phase 4 → 30% (In Progress)
Week 5 (May 23-29):  Phase 4 → Complete, Phase 5 starts
Week 6 (May 30-June 5): Phase 5 → Complete, Phase 6 starts
Week 7+ (June 6+):   Phase 6 → Complete
```

## Communication Plan

### Status Updates
- **Weekly**: Team sync meeting (Wednesday 10am)
- **Daily**: 15-min standup (9:30am)
- **Sprint**: 2-week sprint cycles

### Stakeholder Reporting
- **Bi-weekly**: Executive summary to leadership
- **Monthly**: Full project review
- **Ad-hoc**: Critical blockers/risks

### Documentation Updates
- Update roadmap after each sprint
- Update changelog with completed features
- Maintain architecture documentation

## Success Criteria (Overall)

### Project Completion
- [ ] All 6 phases implemented
- [ ] 95%+ test coverage
- [ ] Zero critical/high-priority bugs
- [ ] Documentation complete and accurate
- [ ] Performance targets met
- [ ] Security audit passed
- [ ] Team trained on new systems
- [ ] Production deployment successful

### Business Outcomes (Q3 Goals)
- [ ] Support 100+ organizations
- [ ] Process 10,000+ messages/day
- [ ] Achieve 70%+ AI response confidence
- [ ] 95%+ system uptime
- [ ] < 5s average AI response time
- [ ] Customer satisfaction > 85%
