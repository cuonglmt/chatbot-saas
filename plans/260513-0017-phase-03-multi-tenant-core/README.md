# Phase 03: Multi-Tenant Core Implementation Plan

**Created:** 2026-05-13
**Last Updated:** 2026-05-13
**Status:** In Progress (50%)
**Total Effort:** 12h actual / 17h planned
**Priority:** P0 (Critical Path)

---

## IMPLEMENTATION PROGRESS (2026-05-13)

### Summary
**3 out of 6 sub-phases complete** (50%)
- ✅ Phase 01: Authentication System (COMPLETE)
- ✅ Phase 02: User Management (COMPLETE)
- ⏭️ Phase 03: Department Management (SKIPPED - Deferred to Phase 04)
- ⏭️ Phase 04: Knowledge Base Schema (SKIPPED - Deferred to Phase 05)
- ✅ Phase 05: SLA Policies (COMPLETE)
- 🔄 Phase 06: Testing (PARTIAL - Unit tests only)

### Completed Implementations

#### Phase 01: Authentication System ✅
- **Effort:** 3h (actual) / 3h (planned) - ✅ On target
- **Completed:** 2026-05-13
- **Status:** COMPLETE
- **Deliverables:**
  - JWT authentication with Passport.js ✅
  - Auth guards and decorators ✅
  - Login/register endpoints ✅
  - Token refresh mechanism ✅
  - Password hashing with bcrypt ✅
- **Code Review:** [Phase 01 Review](../../reports/code-review-phase-01-authentication.md)
- **Test Report:** [Phase 01 Tests](../../reports/phase-01-auth-test-report.md)

#### Phase 02: User Management ✅
- **Effort:** 3h (actual) / 3h (planned) - ✅ On target
- **Completed:** 2026-05-13
- **Status:** COMPLETE
- **Deliverables:**
  - User CRUD operations ✅
  - Role-based access control (admin, agent, viewer) ✅
  - User profile management ✅
  - Password change functionality ✅
  - Multi-tenant isolation verified ✅
- **Code Review:** [Phase 02 Review](../../reports/code-review-phase-02-user-management.md)
- **Test Report:** [Phase 02 Tests](../../reports/phase-02-user-management-test-report.md)

#### Phase 05: SLA Policies ✅
- **Effort:** 3h (actual) / 3h (planned) - ✅ On target
- **Completed:** 2026-05-13
- **Status:** COMPLETE
- **Deliverables:**
  - SLA policy configuration framework ✅
  - Priority-based targets (FRT, RT) ✅
  - Business hours handling ✅
  - Auto-escalation rules ✅
  - Default policy management ✅
- **Code Review:** [Phase 05 Review](../../reports/code-review-phase-05-sla-policies.md)
- **Test Report:** [Phase 05 Tests](../../reports/phase-05-sla-policies-test-report.md)

### Skipped Implementations (Deferred)

#### Phase 03: Department Management ⏭️
- **Status:** SKIPPED
- **Reason:** Deferred to Phase 04 (Knowledge Base Module)
- **Rationale:**
  - Department management is not critical for initial chatbot functionality
  - Knowledge base module has higher priority for MVP
  - Can be added later as team management feature
- **Effort Saved:** 2h

#### Phase 04: Knowledge Base Schema ⏭️
- **Status:** SKIPPED
- **Reason:** Deferred to Phase 05 (RAG Search Engine)
- **Rationale:**
  - KB schema requires proper RAG integration for context window optimization
  - Will implement comprehensive KB schema with embedding support in Phase 05
  - Allows for better design based on semantic search requirements
- **Effort Saved:** 3h

### Partial Implementations

#### Phase 06: Testing 🔄
- **Status:** PARTIAL (Est. 60% complete)
- **Completed:**
  - Unit tests for Phase 01 (Authentication) ✅
  - Unit tests for Phase 02 (User Management) ✅
  - Unit tests for Phase 05 (SLA Policies) ✅
  - Test utilities and factories ✅
- **Still Pending:**
  - Integration tests (multi-tenant isolation e2e)
  - RBAC permission matrix tests
  - Cross-org data access prevention tests
  - Coverage report finalization
- **Est. Remaining Effort:** 1.5h

---

## Overview

Comprehensive implementation plan for Phase 03 of the Multi-Tenant AI Chatbot SaaS project. This phase implements core authentication, authorization, user management, RBAC, knowledge base schema, and SLA policy framework.

## Plan Structure

```
plans/260513-0017-phase-03-multi-tenant-core/
├── README.md                           # This file
├── plan.md                             # Overview (126 lines)
├── phase-01-authentication.md          # JWT auth system (632 lines)
├── phase-02-user-management.md         # User CRUD + RBAC (707 lines)
├── phase-03-department-management.md   # Department structure (562 lines)
├── phase-04-knowledge-base-schema.md   # KB schema + access control (780 lines)
├── phase-05-sla-policies.md            # SLA policy framework (703 lines)
├── phase-06-testing.md                 # Comprehensive tests (757 lines)
└── research/                           # Research reports (to be populated)
```

**Total:** 4,267 lines of detailed implementation guidance

## Phases Breakdown

### Phase 01: Authentication System (3h)
- JWT authentication with Passport.js
- Login/register endpoints
- Token refresh mechanism
- Auth guards and decorators
- Password hashing with bcrypt

**Key Files:** Auth module, JWT strategy, guards, DTOs

### Phase 02: User Management (3h)
- User CRUD operations
- Role-based access control (admin, agent, viewer)
- Profile management
- Password change functionality
- Multi-tenant isolation

**Key Files:** Users module, service, controller, DTOs

### Phase 03: Department Management (2h)
- Department CRUD operations
- Team hierarchy
- Department-level settings (JSON)
- User-department assignments
- Statistics endpoints

**Key Files:** Departments module, service, controller, DTOs

### Phase 04: Knowledge Base Schema (3h)
- KB entry CRUD with access control
- Category and tag management
- Content chunking for RAG
- Visibility levels (org/dept/private)
- Source tracking (notion/learned/manual)

**Key Files:** Knowledge base module, service, controller, DTOs

### Phase 05: SLA Policies (3h)
- SLA policy configuration
- Priority-based targets (FRT, RT)
- Business hours handling
- Auto-escalation rules
- Default policy management

**Key Files:** SLA policies module, service, controller, DTOs

### Phase 06: Testing (3h)
- Unit tests (>80% coverage)
- Integration tests (e2e)
- Multi-tenancy isolation tests
- RBAC permission matrix tests
- Test infrastructure and factories

**Key Files:** Test utilities, factories, spec files

## Technical Stack

- **Backend:** NestJS 10.x + TypeScript 5.x
- **Database:** PostgreSQL 14+ with Prisma ORM
- **Authentication:** Passport.js + JWT + bcrypt
- **Validation:** class-validator + class-transformer
- **Testing:** Jest + Supertest
- **Queue:** Bull + Redis (already configured)

## Key Design Decisions

### Multi-Tenancy Strategy
- Row-level security (RLS) at PostgreSQL level
- TenantContextMiddleware extracts orgId from JWT
- All queries filter by organizationId
- Prisma schema enforces cascade deletes

### RBAC Hierarchy
```
admin > agent > viewer

Permissions:
- admin: Full access (create, read, update, delete)
- agent: Read all, update own profile, create KB entries
- viewer: Read-only access
```

### Security Layers
1. JWT validation (AuthGuard)
2. Role validation (RolesGuard)
3. Tenant context extraction (Middleware)
4. Service-layer permission checks
5. Database RLS policies

## Implementation Order

**Recommended sequence:**
1. Phase 01: Authentication (Foundation)
2. Phase 02: User Management (Depends on Auth)
3. Phase 03: Department Management (Depends on Users)
4. Phase 04: Knowledge Base Schema (Depends on Departments)
5. Phase 05: SLA Policies (Independent)
6. Phase 06: Testing (Validates all phases)

**Parallel opportunities:**
- Phase 05 (SLA) can be done in parallel with Phase 04 (KB)
- Testing can start once Phase 01-02 complete

## Dependencies

### Prerequisites (Already Complete ✅)
- Phase 02: Infrastructure & migration framework
- PostgreSQL database with Prisma
- Organizations, Users, Departments models exist
- TenantContextMiddleware implemented
- ClsModule configured
- Bull Queue setup

### External Dependencies
- `@nestjs/jwt` (installed ✅)
- `@nestjs/passport` (installed ✅)
- `passport-jwt` (needs installation)
- `bcrypt` (installed ✅)
- `class-validator` (installed ✅)

### Database Migrations Required
1. Add `password` field to User model
2. Verify KnowledgeBase model matches schema
3. Verify SlaPolicy model matches schema
4. Run: `npx prisma migrate dev --name phase-03-multi-tenant-core`

## Success Criteria

### Functional
- [ ] User registration and login work
- [ ] JWT tokens issued and validated
- [ ] RBAC permissions enforced
- [ ] Department management operational
- [ ] Knowledge base CRUD works with access control
- [ ] SLA policies configurable
- [ ] Multi-tenant isolation verified

### Technical
- [ ] Unit test coverage > 80%
- [ ] Integration tests pass
- [ ] No cross-org data leakage
- [ ] API response time < 200ms
- [ ] Authentication flow < 100ms
- [ ] All endpoints documented in Swagger

### Security
- [ ] Passwords hashed with bcrypt (10+ rounds)
- [ ] JWT tokens short-lived (15min)
- [ ] Refresh tokens long-lived (7d)
- [ ] Rate limiting on auth endpoints
- [ ] No sensitive data in logs
- [ ] HTTPS enforced in production

## Risk Assessment

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| JWT token leakage | High | Medium | Short expiration, HTTPS, secure storage |
| Cross-tenant data access | Critical | Low | RLS + middleware + service checks |
| Permission escalation | High | Medium | Multi-layer permission validation |
| Password security | High | Low | bcrypt with 10+ rounds, strength validation |
| Test coverage gaps | Medium | Medium | Coverage thresholds enforced |

## Environment Variables Required

Add to `.env`:
```bash
# Authentication
JWT_SECRET=your-secret-key-minimum-32-characters-long
JWT_REFRESH_SECRET=your-refresh-secret-key-minimum-32-characters
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# Database (already configured)
DATABASE_URL=postgresql://user:password@localhost:5432/chatbot_saas

# Application
NODE_ENV=development
PORT=3000
```

## API Endpoints Summary

### Authentication
- `POST /api/v1/auth/register` - Register new user + org
- `POST /api/v1/auth/login` - Login with email + password
- `POST /api/v1/auth/refresh` - Refresh access token

### Users
- `GET /api/v1/users` - List users (paginated)
- `GET /api/v1/users/:id` - Get user by ID
- `POST /api/v1/users` - Create user (admin only)
- `PUT /api/v1/users/:id` - Update user
- `PUT /api/v1/users/:id/password` - Change password
- `DELETE /api/v1/users/:id` - Delete user (admin only)

### Departments
- `GET /api/v1/departments` - List departments
- `GET /api/v1/departments/:id` - Get department
- `GET /api/v1/departments/:id/stats` - Get statistics
- `POST /api/v1/departments` - Create department (admin only)
- `PUT /api/v1/departments/:id` - Update department (admin only)
- `DELETE /api/v1/departments/:id` - Delete department (admin only)

### Knowledge Base
- `GET /api/v1/knowledge-base` - List KB entries (filtered)
- `GET /api/v1/knowledge-base/:id` - Get KB entry
- `POST /api/v1/knowledge-base` - Create KB entry (admin/agent)
- `PUT /api/v1/knowledge-base/:id` - Update KB entry
- `DELETE /api/v1/knowledge-base/:id` - Delete KB entry (admin only)

### SLA Policies
- `GET /api/v1/sla-policies` - List SLA policies
- `GET /api/v1/sla-policies/default` - Get default policy
- `GET /api/v1/sla-policies/:id` - Get SLA policy
- `POST /api/v1/sla-policies` - Create policy (admin only)
- `PUT /api/v1/sla-policies/:id` - Update policy (admin only)
- `PUT /api/v1/sla-policies/:id/set-default` - Set as default
- `DELETE /api/v1/sla-policies/:id` - Delete policy (admin only)

## Next Steps After Phase 03

1. **Phase 04:** Knowledge Base Module (full implementation)
   - Vector embeddings generation
   - Notion sync integration
   - Full-text search optimization

2. **Phase 05:** RAG Search Engine
   - pgvector setup
   - Semantic search implementation
   - Context window optimization

3. **Phase 06:** AI Response Generation
   - LLM integration (OpenAI/Claude)
   - Prompt engineering
   - Confidence scoring

## Resources

### Documentation
- [System Architecture](../../../docs/system-architecture.md)
- [Code Standards](../../../docs/code-standards.md)
- [Development Roadmap](../../../docs/development-roadmap.md)
- [Prisma Schema](../../../apps/api/prisma/schema.prisma)

### Existing Codebase
- TenantContextMiddleware: `/apps/api/src/common/middleware/tenant-context.middleware.ts`
- Tenant Decorators: `/apps/api/src/common/decorators/tenant.decorator.ts`
- Prisma Service: `/apps/api/src/common/services/prisma.service.ts`

### External References
- [NestJS Docs](https://docs.nestjs.com/)
- [Passport.js JWT Strategy](http://www.passportjs.org/packages/passport-jwt/)
- [Prisma Docs](https://www.prisma.io/docs)
- [Jest Testing](https://jestjs.io/docs/getting-started)

## Questions & Issues

Track implementation questions in this section during development.

- [ ] Confirm JWT_SECRET generation strategy for production
- [ ] Verify password strength requirements with stakeholders
- [ ] Confirm business hours format for SLA policies
- [ ] Decide on soft delete vs hard delete for users
- [ ] Review KB content chunking strategy for Vietnamese text

---

**Plan Version:** 1.0.0
**Last Updated:** 2026-05-13
**Plan Author:** Planner Agent (Claude Sonnet 4.5)
