# System Architecture

**Project:** Multi-Tenant AI Chatbot SaaS
**Version:** 1.0.4
**Last Updated:** 2026-05-17
**Status:** Phase 02 Complete + Phase 03 Complete + Production Hardening Complete + Jira Integration Complete

---

## Table of Contents

1. [High-Level Overview](#high-level-overview)
2. [System Components](#system-components)
3. [Data Architecture](#data-architecture)
4. [Integration Architecture](#integration-architecture)
5. [Security Architecture](#security-architecture)
6. [Deployment Architecture](#deployment-architecture)
7. [Technology Stack](#technology-stack)
8. [Monitoring Architecture](#monitoring-architecture-separate-docs)

---

## High-Level Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    External Systems                         │
├─────────────────┬─────────────────┬──────────────────────────┤
│   Zalo OA       │   Chatwoot      │   Knowledge Base (Notion)│
│   Webhook       │   Instance      │   (Vector embeddings)    │
└────────┬────────┴────────┬────────┴────────────┬─────────────┘
         │                 │                     │
         ▼                 ▼                     ▼
┌─────────────────────────────────────────────────────────────┐
│         NestJS API Gateway (Multi-tenant)                   │
├─────────────────────────────────────────────────────────────┤
│ • Webhook handlers (Zalo, Chatwoot)                         │
│ • Tenant context extraction                                 │
│ • Authentication & Authorization                            │
│ • Rate limiting & monitoring                                │
└────┬──────────────────┬──────────────────┬──────────────────┘
     │                  │                  │
     ▼                  ▼                  ▼
┌────────────┐   ┌─────────────┐   ┌──────────────┐
│ Bull Queue │   │ PostgreSQL  │   │  Redis Cache │
│ (Redis)    │   │  + RLS      │   │   + Pub/Sub  │
└────┬───────┘   └─────────────┘   └──────────────┘
     │
     ▼
┌────────────────────────────────────────┐
│ Worker Process (AI Processing)         │
├────────────────────────────────────────┤
│ • AI message processor                 │
│ • Confidence-based routing             │
│ • Conversation context loading         │
│ • Response generation & sending        │
└────────────────────────────────────────┘
```

**Key Architecture Principles:**
- **Multi-tenancy:** Row-level security (RLS) at database layer
- **Async Processing:** Bull Queue for scalable job processing
- **Event-Driven:** Pub/Sub for real-time updates
- **Modular Design:** Separate services per entity domain
- **Security-First:** Webhook signature validation, encrypted tokens

---

## System Components

### 1. API Gateway (NestJS)

**Modules:**
- `auth`: JWT authentication with Passport.js, token refresh (Phase 03) ✅
  - Login/register endpoints, password hashing (bcrypt 12 rounds)
  - 15min access tokens + 7d refresh tokens
- `users`: User CRUD + RBAC (admin/agent/viewer roles) (Phase 03) ✅
  - User management, profile updates, password changes
  - Role-based permission enforcement at service layer
  - Multi-tenant user isolation
- `departments`: Department hierarchy and team management (Phase 03) ✅
  - Department CRUD operations, parent-child hierarchy
  - Department-level settings (JSON configuration)
  - User-department assignments, soft delete support
- `knowledge-base`: Knowledge base schema and content management (Phase 03) ✅
  - KB entry CRUD with content chunking for RAG
  - Category and tag management system
  - Access control per entry (visibility levels: private/team/public)
  - Full-text search, version tracking, source attribution
- `sla-policies`: SLA policy configuration framework (Phase 03) ✅
  - Priority-based FRT/RT targets
  - Business hours support, auto-escalation rules
- `organizations`: Tenant management, settings
- `integrations/chatwoot`: Chatwoot webhook handling and synchronization
- `integrations/jira`: Jira ticket management and bidirectional sync (Phase Complete)
- `conversations`: Conversation management
- `ai-engine`: AI response generation (future phase)
- `admin`: Admin dashboard APIs and monitoring endpoints (Phase 05)
- `monitoring`: Prometheus metrics collection (Phase 02)
- `backup`: PostgreSQL backup automation (Phase 03)
- `scheduler`: Scheduled sync jobs with distributed locking (Phase 04)

**Key Responsibilities:**
- Receive and validate webhooks
- Extract tenant context from requests
- Queue async jobs
- Serve APIs for web/mobile clients
- Health checks and monitoring

**Tech Stack:**
- Node.js + TypeScript
- NestJS (framework)
- Prisma ORM
- Bull (job queue)

---

### 2. PostgreSQL Database

**Multi-tenant Strategy:** Row-level security (RLS)
- All tables include `organization_id` column
- RLS policies enforce organization isolation
- Single database, multiple organizations

**Core Models:**

#### Organization & Users (Phase 03)
```
organizations
├── id (UUID, PK)
├── name
├── slug (unique)
├── settings (JSONB)
├── subscription_tier
├── created_at
└── updated_at

users
├── id (UUID, PK)
├── organization_id (FK)
├── email (unique per org)
├── password_hash (bcrypt)
├── full_name
├── role (admin|agent|viewer)
├── chatwoot_agent_id
├── is_active (boolean)
├── is_deleted (soft delete)
├── created_at
└── updated_at

departments
├── id (UUID, PK)
├── organization_id (FK)
├── name
├── parent_id (FK, optional - for hierarchy)
├── settings (JSONB)
├── created_at
└── updated_at

sla_policies
├── id (UUID, PK)
├── organization_id (FK)
├── name
├── is_default (boolean, one per org)
├── priorities (JSONB)
│   ├── critical: { frt_minutes, rt_hours }
│   ├── high: { frt_minutes, rt_hours }
│   ├── medium: { frt_minutes, rt_hours }
│   └── low: { frt_minutes, rt_hours }
├── business_hours (JSONB)
│   ├── start (HH:MM)
│   ├── end (HH:MM)
│   └── timezone
├── created_at
└── updated_at

knowledge_base
├── id (UUID, PK)
├── organization_id (FK)
├── title
├── content (text, full content)
├── category (string, for filtering)
├── tags (array, searchable)
├── visibility (private|team|public)
├── source (notion|learned|manual)
├── created_by (FK to users)
├── version_number (integer)
├── created_at
└── updated_at

knowledge_base_chunks
├── id (UUID, PK)
├── knowledge_base_id (FK)
├── chunk_index (integer, sequence)
├── chunk_content (text, RAG chunk)
├── embedding (vector, optional for pgvector)
├── created_at
└── updated_at
```

#### Chatwoot Integration Tables (New in Phase 02)
```
chatwoot_contacts
├── id (UUID, PK)
├── organization_id (FK)
├── inbox_id
├── contact_id (Chatwoot contact ID)
├── display_name
├── phone
├── email
├── avatar_url
├── custom_attributes (JSONB)
├── created_at
└── updated_at

chatwoot_conversations
├── id (UUID, PK)
├── organization_id (FK)
├── conversation_id (Chatwoot ID)
├── contact_id (FK to chatwoot_contacts)
├── inbox_id
├── status (open|resolved|pending)
├── ai_handled_count
├── ai_confidence_avg
├── human_takeover_count
├── metrics (JSONB)
├── created_at
└── updated_at

chatwoot_messages
├── id (UUID, PK)
├── organization_id (FK)
├── conversation_id (FK to chatwoot_conversations)
├── message_id (Chatwoot message ID)
├── sender_type (contact|agent|bot)
├── sender_id
├── content
├── message_type (incoming|outgoing)
├── created_at
└── updated_at

attachments
├── id (UUID, PK)
├── organization_id (FK)
├── message_id (FK to chatwoot_messages)
├── attachment_id (Chatwoot ID)
├── file_type (image|video|file)
├── file_url
├── file_name
├── file_size
└── created_at
```

#### Jira Integration Tables (New in Phase Complete)
```
jira_tickets
├── id (UUID, PK)
├── organization_id (FK)
├── conversation_id (FK to chatwoot_conversations, optional)
├── jira_issue_key (unique identifier từ Jira)
├── jira_issue_id (Jira internal ID)
├── customer_name
├── customer_id_jira (Jira customer ID)
├── summary
├── description
├── priority (High|Medium|Low)
├── issue_type (Task|Bug|Story)
├── status (open|in_progress|resolved|closed)
├── pic_id_jira (Person in Charge - Jira agent ID)
├── assignee_id (FK to users, optional)
├── time_raised (ticket creation time)
├── time_response (first response time)
├── time_completed (resolution time)
├── is_duplicate (boolean)
├── duplicate_of (FK to jira_tickets, optional)
├── metadata (JSONB)
├── created_at
└── updated_at
```

**Performance Optimizations:**
- Indexes on frequently queried columns (organization_id, inbox_id, conversation_id)
- Partial indexes for status queries
- Connection pooling (via Prisma)
- VACUUM and ANALYZE automation

---

### 3. Redis & Bull Queue

**Queue System:**
- **Primary Queues:**
  - `ai-response`: Process messages needing AI response
  - `ai-send`: Send AI responses via Chatwoot API
  - `escalation`: Handle escalation to human agents

- **Job Lifecycle:** Created → Waiting → Active → Completed/Failed
- **Retry Logic:** Max 3 attempts, exponential backoff (1s, 5s, 15s)
- **Priority Levels:** High (1), Normal (2), Low (3)
- **Job Cleanup:** Completed jobs removed after 24 hours

**Bull Board Dashboard:**
- Accessible at `/admin/queues`
- Monitor queue health, job counts, retry status
- Manual job management interface

---

### 4. Worker Process (AI Engine)

**Responsibilities:**
- Process jobs from Bull queues
- Load conversation history
- Generate AI responses with confidence scoring
- Route based on confidence (auto-respond vs escalate)
- Update conversation metrics
- Send responses via Chatwoot API

**Processing Flow:**
```
Job from Queue
    ↓
Load Conversation Context (last 10 messages)
    ↓
Generate AI Response + Confidence Score
    ↓
Confidence ≥ 70%?
    ├─ YES → Send response + update metrics
    └─ NO → Escalate to human agent
    ↓
Send to Chatwoot API
    ↓
Update Database (metrics, status)
```

---

## Data Architecture

### Multi-Tenancy Implementation

**Row-Level Security (RLS):**
```sql
-- All queries filtered by organization_id
SELECT * FROM chatwoot_conversations
WHERE organization_id = current_user_org_id;

-- RLS Policies prevent cross-tenant data access
CREATE POLICY "Organizations can only view their own data"
ON chatwoot_conversations
FOR SELECT
USING (organization_id = current_setting('app.current_org_id')::uuid);
```

**Tenant Context Extraction:**
```typescript
// TenantContext extracted from:
1. JWT token: sub (user_id) → org_id via users table
2. Webhook header: X-Chatwoot-Signature validated
3. Inbox mapping: inbox_id → org_id configuration
```

### Data Flow

```
External System        NestJS API              Database
┌───────────────┐
│ Zalo/Chatwoot │
│  Webhook      │
└────────┬──────┘
         │
         ▼
    ┌──────────────────────────┐
    │ Validate Signature       │
    │ Extract Tenant Context   │
    │ Parse Payload            │
    └──────┬───────────────────┘
           │
           ▼
    ┌──────────────────────────┐
    │ Store in DB              │        ┌─────────────────┐
    │ (contacts, conversations,│───────→│ PostgreSQL      │
    │  messages, attachments)  │        │ with RLS        │
    └──────┬───────────────────┘        └─────────────────┘
           │
           ▼
    ┌──────────────────────────┐
    │ Queue Job               │        ┌─────────────────┐
    │ (ai-response)           │───────→│ Bull Queue      │
    └──────────────────────────┘        │ (Redis)         │
                                        └─────────────────┘
```

---

## Integration Architecture

### Chatwoot Integration

**Webhook Handler:**
- Endpoint: `POST /api/v1/webhooks/chatwoot`
- Authentication: HMAC SHA256 signature validation
- Response time: <100ms
- Idempotency: Duplicate webhook detection via message_id

**Supported Events:**
- `message_created`: New message from contact/agent
- `conversation_updated`: Status changes (open/resolved/pending)
- `contact_updated`: Contact information changes

**Workflow:**

```
1. Webhook Received
   └─ Validate HMAC signature
   └─ Extract tenant context from inbox_id

2. Store Message Data
   └─ Upsert contact in chatwoot_contacts
   └─ Upsert conversation in chatwoot_conversations
   └─ Insert message in chatwoot_messages
   └─ Store attachments if present

3. Queue AI Processing (if incoming message from contact)
   └─ Create job in ai-response queue
   └─ Set priority based on VIP status
   └─ Attach conversation context

4. Return 200 OK (<100ms)
```

**Chatwoot API Integration:**
- List/create contacts
- List/create conversations
- Send messages
- Update conversation status
- Assign to agents

---

### Jira Integration (Complete)

**Purpose:** Automated ticket management cho customer support escalation với bidirectional sync.

**Architecture:**
```
Conversation → JiraTriggerService → JiraApiService → Jira Cloud
                                           ↓
                                    JiraTicketService
                                           ↓
                                      PostgreSQL
                                           ↑
Jira Cloud → Webhook → JiraWebhookService ┘
```

**API Endpoints:**

**Protected Endpoints (JWT + Organization Guard):**
- `POST /jira/tickets` - Create ticket
- `GET /jira/tickets` - List với pagination
- `GET /jira/tickets/:id` - Get ticket details
- `PATCH /jira/tickets/:id` - Update ticket
- `DELETE /jira/tickets/:id` - Delete (admin only)
- `POST /jira/tickets/trigger/:conversationId` - Manual trigger
- `GET /jira/tickets/config/trigger` - Get trigger config
- `PATCH /jira/tickets/config/trigger` - Update config (admin)
- `POST /jira/tickets/trigger/batch` - Batch trigger (admin)
- `GET /jira/tickets/stats` - Statistics

**Public Endpoint:**
- `POST /webhooks/jira` - Webhook receiver (signature validation)

**Features:**
- Multi-tenant isolation (organizationId filtering)
- Duplicate detection (per conversation)
- SLA time tracking (timeRaised, timeResponse, timeCompleted)
- Auto-creation triggers:
  - Escalated status detection
  - Low confidence threshold (< 0.5)
- Bidirectional sync via webhooks:
  - Status updates (open → in_progress → resolved)
  - Assignee changes
  - Comment synchronization
- Role-based access control (admin/agent/viewer)
- Audit logging cho mọi operations

**Authentication:**
- Jira API: Basic Auth (email + API token)
- API Endpoints: JWT authentication
- Webhooks: HMAC-SHA256 signature validation

**Workflow - Auto Ticket Creation:**
```
1. Conversation Event
   └─ Evaluate trigger conditions
      ├─ Escalated status? → Create ticket
      └─ Low confidence? → Create ticket

2. JiraTriggerService
   └─ Check duplicate (conversationId lookup)
   └─ Build ticket data from conversation
   └─ Call JiraTicketService.create()

3. JiraTicketService
   └─ Call JiraApiService.createIssue()
   └─ Save to PostgreSQL (jira_tickets)
   └─ Log audit entry

4. JiraApiService
   └─ POST to Jira REST API v3
   └─ Return jiraIssueKey (e.g., SUPPORT-123)
```

**Workflow - Webhook Sync:**
```
1. Jira Cloud Event (issue updated)
   └─ Send webhook to /webhooks/jira

2. JiraSignatureGuard
   └─ Validate HMAC-SHA256 signature
   └─ Allow or reject request

3. JiraWebhookService
   └─ Parse event (jira:issue_updated)
   └─ Find ticket by jiraIssueKey
   └─ Update status, assignee in DB
   └─ Track time metrics (timeResponse, timeCompleted)
   └─ Return 200 OK (prevent retries)
```

**Performance:**
- API response time: <500ms (P95)
- Webhook processing: <100ms
- Database queries: Indexed on organizationId, jiraIssueKey, conversationId
- Pagination: Max 100 items per page

**Security:**
- Credentials in environment variables
- No sensitive data in logs
- Webhook signature validation (HMAC-SHA256)
- Multi-tenant isolation at DB layer
- Input validation on all DTOs

---

### Zalo OA Integration (Future Phase)

**Planned Architecture:**
```
Zalo OA Webhook
    ↓
MAC Signature Validation
    ↓
Extract Sender/Recipient
    ↓
Find/Create Contact in Chatwoot
    ↓
Find/Create Conversation
    ↓
Send Message via Chatwoot API
    ↓
Store in PostgreSQL
```

---

## Monitoring Architecture

The monitoring system provides real-time visibility into queue health, job processing metrics, and system performance. For comprehensive monitoring documentation, see the [Monitoring Guide](./monitoring/index.md).

**Key Components:**
- **MetricsService**: Collects queue metrics and performance data
- **MetricsController**: Exposes metrics in Prometheus and JSON formats (GET `/api/v1/metrics`)
- **QueueHealthService**: Performs health checks every 60 seconds
- **QueueHealthController**: Provides queue health status (GET `/api/v1/health/queue`)
- **AlertService**: Sends notifications via Slack/Email

**Configuration Overview:**
- Environment variables required: `METRICS_API_KEY`
- Optional: `SLACK_WEBHOOK_URL`, `SMTP_*` email settings
- Metrics collected every 15 seconds
- Health checks run every 60 seconds

**Endpoints:**
- `GET /api/v1/metrics` - Prometheus format (requires API key)
- `GET /api/v1/metrics/json` - JSON format (requires API key)
- `GET /api/v1/health/queue` - Health status (public)

**See detailed documentation:**
- [Monitoring Architecture](./monitoring/architecture.md) - Full design details
- [API Reference](./monitoring/api-reference.md) - Endpoint specifications
- [Configuration Guide](./monitoring/configuration.md) - Setup instructions

---

## Security Architecture

### Authentication & Authorization

**JWT Authentication Flow (Phase 03):**
```
User Registration/Login
        ↓
  Validate Credentials
        ↓
  Hash Password (bcrypt)
        ↓
  Create Organization (if new user)
        ↓
  Issue JWT Tokens
   ├─ Access Token: 15 minutes
   └─ Refresh Token: 7 days
        ↓
  Client stores tokens securely
        ↓
  Include access token in Authorization header
```

**JWT Token Claims:**
```typescript
{
  sub: user_id,          // User ID
  org: organization_id,  // Organization ID
  role: "admin|agent|viewer",
  iat: issued_at,
  exp: expires_at
}
```

**Token Validation:**
- `AuthGuard` validates JWT signature and expiry
- `TenantInterceptor` extracts organization_id from token
- All queries filtered by organization_id
- Expired tokens rejected with 401 Unauthorized

**API Endpoints (Phase 03):**
- `POST /auth/register` - Register new user + organization
- `POST /auth/login` - Login with email/password
- `POST /auth/refresh` - Refresh access token
- `POST /users/:id/password` - Change password

**Role-Based Access Control (RBAC):**
- `admin`: Full access (users, SLA, settings, all conversations)
- `agent`: Read conversations, create KB, update own profile
- `viewer`: Read-only access to conversations and KB

**Permission Enforcement Points:**
1. Route-level: `@RequireRole('admin')` decorator
2. Controller-level: Check JWT token presence
3. Service-level: Verify role before mutations
4. Database-level: RLS policies enforce organization isolation

### Webhook Security

**Signature Validation (HMAC SHA256):**
```typescript
const crypto = require('crypto');

// Chatwoot sends: X-Chatwoot-Signature header
const signature = req.headers['x-chatwoot-signature'];
const timestamp = req.headers['x-chatwoot-timestamp'];

const payload = `${timestamp}.${JSON.stringify(req.body)}`;
const expectedSignature = crypto
  .createHmac('sha256', CHATWOOT_WEBHOOK_SECRET)
  .update(payload)
  .digest('hex');

if (!timingSafeEqual(signature, expectedSignature)) {
  throw new UnauthorizedException('Invalid signature');
}
```

### Data Protection

**In Transit:**
- HTTPS/TLS for all API connections
- Webhook signature validation
- API token validation for Chatwoot API calls

**At Rest:**
- PostgreSQL encryption (at provider level)
- Sensitive values in environment variables
- No sensitive data in application logs

### Rate Limiting

- Queue-based rate limiting for API calls
- Throttle guards on public endpoints
- Per-tenant rate limits configured in settings

---

## Deployment Architecture

### Environment Setup

**Development:**
- PostgreSQL: Local or Docker
- Redis: Local or Docker
- NestJS: `npm run start:dev`
- Bull Board: `http://localhost:3000/admin/queues`

**Production:**
- PostgreSQL: Managed database (Supabase, AWS RDS)
- Redis: Managed cache (Redis Cloud, AWS ElastiCache)
- NestJS: Docker container, load balanced
- Worker: Separate container, scaled as needed

### Service Deployment

```yaml
Services:
  - API Gateway (NestJS)
    - Port: 3000
    - Replicas: Auto-scaling (2-10)
    - Health check: /health
    - Graceful shutdown: 30s timeout

  - Worker Process
    - Processes jobs from Bull queues
    - Replicas: Auto-scaling (1-5)
    - Memory: 512MB minimum

  - Database
    - PostgreSQL 14+
    - Automated backups
    - Connection pooling
    - RLS enforcement

  - Cache
    - Redis 6+
    - Persistence enabled
    - Pub/Sub for real-time updates
```

### Monitoring & Observability

**Health Checks:**
- `/health`: API health status
- `/health/db`: Database connectivity
- `/health/queue`: Bull queue health indicator

**Logging:**
- Structured JSON logs (Winston)
- Log levels: debug, info, warn, error
- Sensitive data redaction
- Log aggregation (CloudWatch, ELK)

**Metrics:**
- Queue depth, job counts, failure rates
- API response times, error rates
- Database query performance
- Memory and CPU usage

---

## Technology Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| **Runtime** | Node.js | 20.x |
| **Language** | TypeScript | 5.x |
| **Framework** | NestJS | 10.x |
| **ORM** | Prisma | 5.x |
| **Database** | PostgreSQL | 14+ |
| **Cache/Queue** | Redis + Bull | 6.x / 5.x |
| **API Testing** | Jest + Supertest | 29.x |
| **Package Manager** | npm | 9.x |

---

## Architecture Decision Records (ADRs)

### ADR-001: Multi-Tenancy at Database Layer
**Decision:** Implement RLS policies at PostgreSQL level rather than application layer
**Rationale:** Stronger isolation, prevents accidental cross-tenant access, performance optimized
**Trade-offs:** Slightly more complex queries, but much safer

### ADR-002: Bull Queue for Async Processing
**Decision:** Use Bull for job queuing instead of in-memory processing
**Rationale:** Enables horizontal scaling, job persistence, failure handling, monitoring
**Trade-offs:** Adds Redis dependency, slight latency increase

### ADR-003: Signature Validation for Webhooks
**Decision:** Validate HMAC SHA256 signatures from Chatwoot
**Rationale:** Prevents unauthorized webhook calls, industry standard
**Trade-offs:** Requires secret management

### ADR-004: Prometheus-Based Metrics Collection
**Decision:** Use Prometheus client library for metrics with custom queue instrumentation
**Rationale:** Industry standard, supports horizontal scaling, integrates with existing monitoring stacks
**Trade-offs:** Requires separate Prometheus server or managed service

### ADR-005: Proactive Queue Health Monitoring
**Decision:** Automatic health checks every 60 seconds with Slack/Email alerts
**Rationale:** Early detection of issues before they impact users, prevents cascading failures
**Trade-offs:** Alert cooldowns needed to prevent alert fatigue

### ADR-006: API Key Protection for Metrics Endpoint
**Decision:** Protect /api/v1/metrics with API key guard (optional in dev, mandatory in prod)
**Rationale:** Prevents metrics data exposure, protects system internals from external visibility
**Trade-offs:** Requires key management and rotation strategy

### ADR-007: Jira Integration with Bidirectional Sync
**Decision:** Implement Jira ticket management với webhook-based bidirectional sync
**Rationale:** Enables seamless escalation workflow, keeps data in sync across systems, reduces manual work
**Trade-offs:** Additional complexity for webhook signature validation, requires ngrok for local testing
**Implementation:** REST API v3 for ticket CRUD, webhook handler for status sync, multi-tenant isolation at DB layer

---

**Document Version:** 1.0.4
**Next Update:** After AI Engine Implementation
**Last Reviewed:** 2026-05-17
