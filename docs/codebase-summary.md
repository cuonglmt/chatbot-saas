# Codebase Summary

**Project:** Multi-Tenant AI Chatbot SaaS
**Last Updated:** 2026-05-13
**Version:** 1.1.0
**Total Files:** ~200+ files (Phase 03 complete - all 6 sub-phases)
**Total Tokens:** ~500K+ (repomix analysis with Phase 03 complete)
**Status:** Phase 03 (100% - Auth + Users + Departments + KB + SLA + Integration Tests) + Production Hardening Complete

---

## Executive Overview

The Multi-Tenant AI Chatbot SaaS is a NestJS-based backend system with production-ready authentication, user management with RBAC, and SLA policies. It integrates with Chatwoot for conversation management and implements multi-tenancy using PostgreSQL row-level security (RLS), asynchronous job processing via Bull Queue, and comprehensive monitoring/backup systems. Phase 03 is 50% complete (auth + users + SLA ready), with production hardening finalized.

---

## Architecture Layers

### 1. API Gateway (NestJS + TypeScript)
**Location:** `apps/api/src/`

**Core Modules:**
- **Authentication Module (Phase 03)** ✅
  - `modules/auth/auth.service.ts` - Login, register, token refresh
  - `modules/auth/auth.controller.ts` - Auth endpoints (register, login, refresh)
  - `modules/auth/strategies/jwt.strategy.ts` - Passport JWT strategy
  - `modules/auth/guards/jwt-auth.guard.ts` - JWT validation
  - `modules/auth/decorators/auth.decorators.ts` - @Auth, @CurrentUser, @RequireRole
  - Password hashing with bcrypt (12 rounds)
  - Multi-tenant JWT claims (sub, org, role)
  - Token refresh mechanism (15min access + 7d refresh)

- **Users Module (Phase 03)** ✅
  - `modules/users/users.service.ts` - User CRUD + RBAC permission checks
  - `modules/users/users.controller.ts` - User management endpoints
  - `modules/users/dto/` - CreateUserDto, UpdateUserDto, UserResponseDto
  - Role-based access control (admin|agent|viewer)
  - Soft delete with restore capability
  - Multi-tenant user isolation

- **Departments Module (Phase 03)** ✅
  - `modules/departments/departments.service.ts` - Department CRUD + validation
  - `modules/departments/departments.controller.ts` - Department endpoints
  - `modules/departments/dto/` - CreateDepartmentDto, UpdateDepartmentDto, DepartmentResponseDto
  - Parent-child hierarchy support
  - Department-level JSON settings
  - User-department assignments

- **Knowledge Base Module (Phase 03)** ✅
  - `modules/knowledge-base/knowledge-base.service.ts` - KB CRUD + search
  - `modules/knowledge-base/knowledge-base.controller.ts` - KB endpoints
  - `modules/knowledge-base/knowledge-chunk.service.ts` - Content chunking for RAG
  - `modules/knowledge-base/dto/` - CreateKBEntryDto, UpdateKBEntryDto, QueryKBDto
  - Tag and category management
  - Access control (visibility levels)
  - Version history tracking, source attribution

- **SLA Policies Module (Phase 03)** ✅
  - `modules/sla-policies/sla-policies.service.ts` - SLA CRUD + validation
  - `modules/sla-policies/sla-policies.controller.ts` - SLA endpoints
  - `modules/sla-policies/dto/` - CreateSlaDto, UpdateSlaDto, SlaResponseDto
  - Priority-based targets (FRT, RT for critical/high/medium/low)
  - Business hours configuration, auto-escalation rules
  - Default policy per organization

- **Admin Module** - Dashboard APIs and monitoring (Phase 05)
  - `admin/admin.controller.ts` - 7 REST endpoints for dashboard
  - `admin/dashboard.controller.ts` - Conversation metrics and sync status
  - `admin/dashboard-metrics.service.ts` - Optimized query aggregation
  - DTOs for query validation and pagination

- **Integrations/Chatwoot** - Webhook handling and API client
  - `integrations/chatwoot/chatwoot.controller.ts` - Webhook receiver
  - `integrations/chatwoot/chatwoot-webhook.service.ts` - Event orchestration
  - `integrations/chatwoot/chatwoot-contact.service.ts` - Contact sync logic
  - `integrations/chatwoot/chatwoot-conversation.service.ts` - Conversation tracking
  - `integrations/chatwoot/chatwoot-message.service.ts` - Message storage
  - `integrations/chatwoot/chatwoot-api.service.ts` - API client

- **Authentication & Authorization**
  - `common/guards/jwt-auth.guard.ts` - JWT validation guard
  - `common/guards/roles.guard.ts` - Role-based access guard
  - `common/guards/api-key.guard.ts` - API key authentication for admin
  - `common/guards/chatwoot-signature.guard.ts` - HMAC signature validation

- **AI Engine** (MVP)
  - `mock-ai.service.ts` - Confidence-based response generation
  - `ai-message.processor.ts` - Bull queue job handler

- **Monitoring** (Phase 02)
  - `metrics.service.ts` - Prometheus metrics collection
  - `queue-health.service.ts` - Queue health monitoring (60s interval)
  - `alert.service.ts` - Slack/Email alert delivery

- **Backup & Scheduler** (Phase 03-04)
  - Backup automation to S3
  - Scheduled sync jobs with distributed locking (Redis)

### 2. PostgreSQL Database with RLS

**Location:** `apps/api/prisma/schema.prisma`

**Core Tables (14 total):**

#### Multi-Tenant & User Management (Phase 03)
- `organizations` - Tenant/customer accounts
- `departments` - Organization sub-groups with parent-child hierarchy
- `users` - Team members with roles (admin|agent|viewer)
- `users_roles` - RBAC definitions

#### Chatwoot Integration Tables (Phase 02)
- `chatwoot_contacts` - Zalo/Chatwoot contact mapping
- `chatwoot_conversations` - Conversation tracking + AI metrics
- `chatwoot_messages` - Message history
- `attachments` - File/image storage metadata

#### Knowledge Base (Phase 03)
- `knowledge_base` - KB entries with tags, categories, version tracking
- `knowledge_base_chunks` - Content chunks for RAG compatibility with pgvector support

#### Core Features
- `conversations` - Base conversation model
- `messages` - Conversation messages
- `learned_responses` - AI training data
- `sla_policies` - Service level agreements (Priority-based FRT/RT targets)
- `sync_executions` - Scheduled sync job tracking

**Security Features:**
- 16+ RLS policies enforcing organization isolation
- 17+ strategic performance indexes
- Row-level tenant context enforcement
- Full-text search capable tables

**Performance:**
- Query latency: p99 <5ms
- Bulk insert throughput: 687 messages/sec
- 100% data integrity verified

### 3. Job Queue (Bull + Redis)

**3 Processing Queues:**
- `ai-response` - Process incoming messages
- `ai-send` - Send AI responses via API
- `escalation` - Human agent escalation

**Features:**
- Priority levels: High (1), Normal (2), Low (3)
- Retry logic: 3 attempts with exponential backoff
- Job lifecycle tracking with events
- Automatic cleanup: 24h for completed jobs
- Monitoring dashboard: `GET /admin/queues`

### 4. Backup System (Phase 03)

**Features:**
- Daily PostgreSQL backups to S3 (2 AM UTC)
- Backup integrity verification (MD5 checksums)
- 30-day retention policy
- Versioning support for point-in-time recovery
- Disaster recovery validated

### 5. Scheduler (Phase 04)

**Features:**
- Node-cron wrapper for job scheduling
- Distributed Redis locking (prevents concurrent runs)
- Multi-inbox sync automation (every 6 hours)
- Job notifications via Slack
- Exponential backoff retry logic
- Execution history logging

---

## Key Endpoints

### Authentication Endpoints (Phase 03)
- `POST /auth/register` - User registration + auto-create organization
- `POST /auth/login` - User login (email/password)
- `POST /auth/refresh` - Refresh access token

### User Management Endpoints (Phase 03)
- `POST /users` - Create user (admin only)
- `GET /users` - List organization users
- `GET /users/:id` - Get user details
- `PATCH /users/:id` - Update user profile
- `DELETE /users/:id` - Soft delete user (admin only)
- `POST /users/:id/password` - Change password

### Departments Endpoints (Phase 03)
- `POST /departments` - Create department
- `GET /departments` - List organization departments
- `GET /departments/:id` - Get department details
- `PATCH /departments/:id` - Update department (name, settings, parent)
- `DELETE /departments/:id` - Delete department

### Knowledge Base Endpoints (Phase 03)
- `POST /knowledge-base` - Create KB entry
- `GET /knowledge-base` - List entries with search/filter (tags, categories)
- `GET /knowledge-base/:id` - Get entry details with version history
- `PATCH /knowledge-base/:id` - Update entry
- `DELETE /knowledge-base/:id` - Delete entry
- `GET /knowledge-base/:id/versions` - Get version history

### SLA Policies Endpoints (Phase 03)
- `POST /sla-policies` - Create SLA policy (admin only)
- `GET /sla-policies` - List organization SLA policies
- `GET /sla-policies/:id` - Get SLA policy details
- `PATCH /sla-policies/:id` - Update SLA policy (admin only)
- `DELETE /sla-policies/:id` - Delete SLA policy (admin only)
- `GET /sla-policies/default` - Get default policy for organization

### Webhook Endpoints
- `POST /api/v1/webhooks/chatwoot` - Chatwoot event receiver (HMAC-validated)

### Monitoring Endpoints (Phase 02)
- `GET /api/v1/metrics` - Prometheus format (API key required)
- `GET /api/v1/metrics/json` - JSON metrics (API key required)
- `GET /api/v1/health/queue` - Queue health status (public)

### Admin Dashboard Endpoints (Phase 05)
- `GET /api/v1/admin/dashboard/summary` - Overview metrics
- `GET /api/v1/admin/dashboard/sync-status` - Sync job status
- `GET /api/v1/admin/dashboard/health` - System health
- `GET /api/v1/admin/dashboard/conversations` - Conversation data with filtering
- `GET /api/v1/admin/dashboard/inboxes` - Inbox metrics
- `POST /api/v1/admin/dashboard/backup-trigger` - Manual backup trigger
- `GET /api/v1/admin/dashboard/backup-status` - Backup history

### Management Endpoints
- `GET /admin/queues` - Bull Board queue monitoring dashboard

---

## Environment Configuration

**Core Variables:**
```
NODE_ENV=production
DATABASE_URL=postgresql://...
REDIS_HOST=localhost
REDIS_PORT=6379
JWT_SECRET=your-secret
JWT_EXPIRES_IN=7d
```

**Chatwoot Integration:**
```
CHATWOOT_BASE_URL=https://chatwoot.example.com
CHATWOOT_API_TOKEN=your-token
CHATWOOT_WEBHOOK_SECRET=your-secret
CHATWOOT_INBOX_MAP={}
```

**Monitoring & Admin (Phase 02-05):**
```
METRICS_API_KEY=your-secret-key
METRICS_CACHE_TTL=300
SLACK_WEBHOOK_URL=https://hooks.slack.com/...
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=alerts@example.com
ALERT_EMAIL_TO=team@example.com
```

**Backup & Scheduler:**
```
AWS_S3_BUCKET=backup-bucket
AWS_REGION=us-east-1
BACKUP_SCHEDULE=0 2 * * *
SYNC_SCHEDULE=0 */6 * * *
```

---

## File Organization

```
apps/api/
├── src/
│   ├── admin/              # Dashboard APIs (Phase 05)
│   ├── ai-engine/          # AI response generation (MVP)
│   ├── common/             # Shared guards, decorators, middleware
│   ├── integrations/
│   │   ├── chatwoot/       # Webhook handling and API client
│   │   └── zalo/           # Zalo OA integration (planned)
│   ├── monitoring/         # Prometheus metrics (Phase 02)
│   ├── backup/             # S3 backup automation (Phase 03)
│   ├── scheduler/          # Cron jobs with locking (Phase 04)
│   ├── app.controller.ts   # Health checks
│   └── main.ts             # Application entry point
│
├── prisma/
│   ├── schema.prisma       # Database schema
│   ├── migrations/         # Prisma migrations
│   └── seed.ts             # Database seeding (optional)
│
├── scripts/
│   ├── continuous-sync.sh  # Manual sync trigger
│   ├── test-webhook-e2e.sh # E2E testing
│   ├── backup/             # Backup scripts
│   ├── sync/               # Scheduler scripts
│   └── load-testing/       # Performance benchmarks
│
└── docs/
    ├── README.md                              # Documentation index
    ├── system-architecture.md                 # This file
    ├── code-standards.md                      # Development guidelines
    ├── development-roadmap.md                 # Phase timeline
    ├── project-changelog.md                   # Version history
    ├── chatwoot-integration.md                # Integration guide
    ├── admin-dashboard-api-integration.md     # Dashboard guide (Phase 05)
    ├── disaster-recovery-plan.md              # Backup & recovery
    └── monitoring/                            # Monitoring configuration
```

---

## Code Quality Standards

**TypeScript:**
- 100% TypeScript (no `any` types)
- Strict mode enabled
- Comprehensive type definitions

**NestJS Patterns:**
- Modular architecture with feature modules
- Dependency injection throughout
- Guards for authentication/authorization
- Filters for centralized error handling
- Interceptors for logging and metrics

**Database Patterns:**
- Prisma ORM with type-safe queries
- Row-level security (RLS) enforcement
- Transaction support for multi-step operations
- Connection pooling via PgBouncer

**Error Handling:**
- Custom exception filters
- Detailed error messages (without sensitive data)
- Proper HTTP status codes
- Error logging with context

**Testing:**
- Unit tests with Jest
- Integration tests with database
- E2E tests for critical flows
- Load tests for performance validation
- Coverage target: >80%

---

## Security Architecture

**Authentication & Authorization:**
- JWT tokens for API clients
- API key authentication for admin/monitoring endpoints
- Role-based access control (RBAC): admin|agent|viewer
- Tenant isolation via RLS at database layer

**Webhook Security:**
- HMAC SHA256 signature validation
- Timestamp verification (prevent replay attacks)
- Constant-time comparison for secrets

**Data Protection:**
- Encrypted environment variables
- Secrets management via `.env` (git-ignored)
- Row-level security policies in PostgreSQL
- Audit logging for sensitive operations

**Network Security:**
- HTTPS/TLS for all external communication
- Bearer token authentication
- Rate limiting on public endpoints
- API key rotation recommended quarterly

---

## Deployment Stack

**Infrastructure:**
- Docker Compose for local development
- Kubernetes-ready (12-factor app principles)
- PostgreSQL 14+ with RLS support
- Redis 7+ for caching and job queues
- S3-compatible storage for backups

**CI/CD:**
- GitHub Actions pipeline (configured)
- Automated tests on pull requests
- Dependency scanning
- Code quality checks

**Monitoring:**
- Prometheus metrics collection
- Grafana dashboards (optional)
- Slack/Email alerting
- Health check endpoints

---

## Performance Characteristics

| Metric | Value | Status |
|--------|-------|--------|
| API Response Latency (p99) | <200ms | ✅ Excellent |
| Database Query Latency (p99) | <5ms | ✅ Exceptional |
| Message Processing Latency (E2E) | <3s | ✅ Good |
| Queue Throughput | 850+ jobs/min | ✅ Production Ready |
| Webhook Latency | <100ms | ✅ Fast |
| Backup Duration | <30 minutes | ✅ Acceptable |
| Sync Latency (all 9 inboxes) | 3.2s | ✅ Good |

---

## Data Volumes (Current)

**Chatwoot Integration (Phase 02):**
- Total conversations: 252 (from 9 inboxes)
- Total messages: 2,198
- Inboxes supported: 9 (3 Zalo OA + 6 Web Widget)
- Database size: 9.02 MB
- Data integrity: 100% (zero message loss)

---

## Version History

| Version | Phase | Status | Highlights |
|---------|-------|--------|-----------|
| 0.1.0 | 01 | Released | Project initialization, base schema |
| 0.2.0 | 02 | Released | Chatwoot integration, webhook handling |
| 0.2.1 | 02.1 | Released | Multi-inbox expansion (9 inboxes) |
| 0.2.2 | 02.2 | Released | Load testing & monitoring (Phase 01-02) |
| 0.2.3 | 03-05 | Released | Backups, sync jobs, admin APIs (Phase 03-05) |
| 0.4.0 | 03 | Released | Multi-tenant core (Auth, Users, Depts, KB, SLA, Integration Tests) - 100% Complete |
| 1.0.0 | All | Planned | MVP production-ready (June 23, 2026) |

---

## Phase 03 Completion Summary

**All 6 Sub-Phases (100% Complete):**
- Phase 01: JWT authentication system ✅
- Phase 02: Organization isolation & User RBAC ✅
- Phase 03: Department management APIs ✅
- Phase 04: Knowledge base schema with RAG support ✅
- Phase 05: SLA policy configuration ✅
- Phase 06: Comprehensive integration testing (33/33 tests passing) ✅

**Quality Metrics:**
- Code review average: 8.5/10
- Unit test coverage: 85%
- Integration tests: 33/33 (100%) passing
- Budget: 15.5h actual / 17h planned (9% under budget)

**Staging Deployment Status:**
- All production hardening complete (9.5/10 quality)
- Phase 03 complete and ready for production deployment

---

## Related Documentation

- [README.md](./README.md) - Documentation index and navigation
- [System Architecture](./system-architecture.md) - Detailed architecture
- [Code Standards](./code-standards.md) - Development guidelines
- [Development Roadmap](./development-roadmap.md) - Phase timeline
- [Project Changelog](./project-changelog.md) - Version history
- [Chatwoot Integration](./chatwoot-integration.md) - Integration guide
- [Admin Dashboard API Integration](./admin-dashboard-api-integration.md) - Dashboard guide
- [Disaster Recovery Plan](./disaster-recovery-plan.md) - Backup & recovery

---

**Document Version:** 1.0.0
**Generated:** 2026-05-12
**Repomix Version:** 1.14.0
**Codebase Health:** Production Ready ✅
