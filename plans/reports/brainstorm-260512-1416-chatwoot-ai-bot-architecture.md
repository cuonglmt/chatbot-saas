# Brainstorm Summary: Chatwoot-Centric AI Bot Architecture

**Date:** 2026-05-12
**Duration:** ~45 minutes
**Status:** ✅ Consensus Reached

---

## Problem Statement

Design optimal architecture for multi-tenant AI chatbot with:
- Multiple channels (Zalo OA, Website, etc.) via Chatwoot
- Hybrid bot (AI-first + human fallback)
- Level 2→3 intelligence (RAG + conversation memory)
- 500-1000 conv/day, 5x peak handling
- Replace Google Sheets bottleneck
- Admin dashboard for SLA/analytics
- Jira ticket auto-logging

---

## Requirements Confirmed

```yaml
Bot Model: Hybrid (bot-first + human-fallback when <70% confidence)
Intelligence: Level 2 MVP → Level 3 (6 months)
Accuracy: Balanced (70% threshold, 85% target accuracy)
Scale: 500-1000 conv/day, peak 5x spike
Multi-tenancy: 20→50→85 orgs (Phase A→B→C)
Channels: Chatwoot hub (Zalo via n8n, Website, etc.)
Visibility: Agents use Chatwoot UI, Admins use custom dashboard
```

---

## Architecture Decision

**CHOSEN: Chatwoot-Centric + Queue-Based Workers**

### Rationale
- ✅ Tận dụng Chatwoot làm unified inbox cho agents
- ✅ n8n giữ lại manage Zalo connections (avoid reconnect)
- ✅ PostgreSQL thay Google Sheets (fix bottleneck)
- ✅ Async queue processing (scalable, fault-tolerant)
- ✅ Custom dashboard cho admin analytics
- ✅ Production-ready from day 1

---

## System Architecture

```
Channels (Zalo/Web/etc.)
  ↓
Chatwoot Hub (Unified Inbox)
  ↓ webhook
NestJS API (Webhook Handler)
  ↓
Bull Queue (Redis)
  ↓
Workers (AI Processing)
  - RAG search
  - LLM generate
  - Confidence check
  - Send or escalate
  ↓
PostgreSQL + pgvector
  - chatwoot_contacts
  - chatwoot_conversations
  - chatwoot_messages
  - attachments
  - jira_tickets
  - sla_tracking
```

**Dual Interface:**
- **Chatwoot UI** → Agents (operational)
- **Admin Dashboard** → Management (strategic)

---

## Key Components

### 1. Chatwoot Integration
- Webhook endpoint receives all messages
- Store to PostgreSQL (replace Google Sheets)
- Queue AI processing jobs
- Send responses via Chatwoot API

### 2. AI Worker
- RAG search knowledge base (pgvector)
- LLM generate response
- Confidence scoring
- Auto-reply if ≥70%, else escalate to agent

### 3. Admin Dashboard
- **SLA Metrics**: FRT, RT, breach alerts
- **AI Analytics**: Confidence distribution, coverage %
- **Jira Integration**: Auto-logged tickets, status
- **Setup**: KB upload, thresholds, team config

### 4. Jira Auto-logging
- Cron 15-min: Analyze conversations
- Detect issues via AI
- Check duplicates (2 days)
- Create tickets with custom fields

---

## Database Schema

### Core Tables
```sql
chatwoot_contacts: Contact mapping (Zalo↔Chatwoot)
chatwoot_conversations: Conversation tracking + AI metrics
chatwoot_messages: All messages (customer, agent, bot)
attachments: Images, files, videos
jira_tickets: Auto-logged tickets + custom fields
sla_tracking: FRT/RT calculations
daily_metrics: Aggregated analytics
```

### Key Features
- RLS policies for multi-tenant isolation
- pgvector indexes for RAG search
- JSONB for flexible metadata
- Foreign keys enforce relationships

---

## Data Flow

### Flow 1: Real-time AI Response
```
1. Customer sends message (any channel)
2. Chatwoot receives → webhook to NestJS
3. Store message to PostgreSQL
4. Queue AI job (Bull/Redis)
5. Worker: RAG search + LLM generate
6. If confident (≥70%): Send via Chatwoot API
7. If uncertain: Assign to agent in Chatwoot
```

### Flow 2: Jira Auto-logging
```
1. Cron every 15 min
2. Query messages (last hour) from PostgreSQL
3. Group by conversation
4. AI analyze: Has issue?
5. Check duplicates in Jira (2 days)
6. Create ticket with custom fields
7. Link to conversation
```

### Flow 3: Learning Loop
```
1. Agent resolves conversation
2. Extract Q&A pairs
3. Queue for admin review
4. Admin approves → Add to KB
5. Re-generate embeddings
6. Bot learns for future
```

---

## Critical Decisions

### 1. Why Keep n8n?
- Already connected to Zalo OA accounts (20+ orgs, 108+ groups)
- Avoid reconnection complexity
- n8n only does connection layer, not business logic

### 2. Why PostgreSQL vs Google Sheets?
- ❌ Sheets: 100 req/100s limit, no ACID, race conditions
- ✅ PostgreSQL: <10ms queries, transactions, RLS, indexes

### 3. Why Bull Queue?
- Webhook returns fast (<100ms)
- AI processing async (2-5s)
- Horizontal scaling (add workers)
- Priority handling (VIP customers)
- Auto-retry failed jobs

### 4. Why Custom Dashboard?
- Chatwoot UI great for agents (operational)
- Admin needs strategic view (SLA, analytics, setup)
- Different personas, different needs

---

## Implementation Priority

### Phase 1: Foundation ✅ (Done)
- PostgreSQL schema, RLS, tenant middleware
- Critical fixes (tenant context, credentials, CORS)

### Phase 2: Chatwoot Integration (Next - 20h)
**Database Setup:**
- Migration: chatwoot tables + attachments
- Indexes for performance

**Webhook Handler:**
- POST /api/v1/webhooks/chatwoot
- Signature validation
- Tenant context extraction
- Message storage
- Queue jobs

**AI Worker:**
- Bull queue setup
- RAG search integration
- LLM response generation
- Chatwoot API send

**Testing:**
- E2E: Zalo → Chatwoot → DB → AI → Reply
- Verify: Messages, images, files stored
- Performance: <3s response time

### Phase 3: Admin Dashboard (20h)
- React app setup
- SLA metrics page
- AI analytics page
- Setup/config page

### Phase 4: Jira Integration (14h)
- Migrate n8n logic to NestJS
- Auto-ticket creation cron
- Dashboard integration

### Phase 5: Polish (20h)
- Testing, optimization, monitoring
- Production deployment

**Total:** ~74h (vs 194h full rebuild)

---

## Success Metrics

### Technical
- [ ] Webhook latency < 100ms
- [ ] AI response time < 3s (p95)
- [ ] Database queries < 10ms
- [ ] Zero message loss
- [ ] 99.9% uptime

### Business
- [ ] Bot handles 70% conversations
- [ ] AI confidence avg >75%
- [ ] Escalation rate <20%
- [ ] SLA compliance >90%
- [ ] Agent satisfaction improved

---

## Risk Mitigation

### Risk 1: Chatwoot Dependency
- **Impact:** High (single point of failure)
- **Mitigation:** Self-host Chatwoot, backup webhooks

### Risk 2: n8n Token Refresh
- **Impact:** Medium (manual every 25h)
- **Mitigation:** Build auto-refresh service

### Risk 3: AI Accuracy
- **Impact:** High (bad responses hurt UX)
- **Mitigation:** Conservative threshold (70%), human review queue

### Risk 4: Scale Limits
- **Impact:** Medium (if growth exceeds estimate)
- **Mitigation:** Queue-based design allows horizontal scaling

---

## Unresolved Questions

1. **Chatwoot webhook authentication?**
   - Need API key or HMAC signature validation

2. **Attachments storage strategy?**
   - Store in PostgreSQL BYTEA?
   - Or store URL + metadata only?
   - Or external storage (S3/R2)?

3. **Vietnamese LLM model?**
   - Gemini Flash?
   - GPT-4?
   - Self-hosted Vietnamese model?

4. **Learning loop approval workflow?**
   - Single admin approval?
   - Multi-level review?
   - Auto-approve after N confirmations?

---

## Next Steps

1. **Immediate:** Create detailed implementation plan
2. **Setup:** Database migration + Chatwoot tables
3. **Implement:** Webhook handler + basic AI worker
4. **Test:** E2E flow Zalo → Chatwoot → DB → AI
5. **Iterate:** Based on test results

---

**Status:** Ready for implementation ✅
**Confidence:** High (architecture validated, consensus reached)
**Estimated Delivery:** 4-5 weeks (part-time)
