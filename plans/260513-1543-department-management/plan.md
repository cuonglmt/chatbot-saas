---
title: "Department Management Module Implementation"
description: "Complete deferred Phase 03 Department CRUD with multi-tenant RLS, RBAC, and E2E tests"
status: pending
priority: P2
effort: 2h
branch: master
tags: [phase-03, department, crud, multi-tenant, rbac]
created: 2026-05-13
---

# Department Management Module Implementation Plan

## Context

Department Management was strategically deferred from Phase 03 MVP to reduce scope. Now implementing to complete 100% of Phase 03 requirements. Departments are organizational units for user assignment with full multi-tenant isolation.

**Work context:** /Users/thuclesy/chatbot-saas
**Reports:** /Users/thuclesy/chatbot-saas/plans/reports/
**Plans:** /Users/thuclesy/chatbot-saas/plans/

## Existing Schema

```prisma
model Department {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  name           String
  organizationId String   @map("organization_id") @db.Uuid
  description    String?
  createdAt      DateTime @default(now()) @map("created_at")
  updatedAt      DateTime @updatedAt @map("updated_at")

  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  users          User[]

  @@unique([organizationId, name])
  @@index([organizationId])
  @@map("departments")
}
```

**Schema Status:** ✅ Already migrated (no DB changes needed)

## Architecture Overview

```
┌─────────────────┐
│  departments    │
│  Controller     │ ← JwtAuthGuard + RolesGuard
└────────┬────────┘
         │
         ↓
┌─────────────────┐
│  departments    │
│  Service        │ ← Business logic + RLS enforcement
└────────┬────────┘
         │
         ↓
┌─────────────────┐
│  PrismaService  │ ← Multi-tenant queries
└─────────────────┘
```

## Implementation Phases

### Phase 01: Module Structure (20 min)
- Create module file structure
- Setup DTOs with validation
- Configure module imports/exports

### Phase 02: Service Layer (30 min)
- Implement CRUD operations
- Add multi-tenant filtering
- Integrate audit logging
- Handle unique constraint validation

### Phase 03: Controller & API (25 min)
- Setup REST endpoints
- Add RBAC guards
- Implement request validation
- Add pagination support

### Phase 04: E2E Tests (35 min)
- Write multi-tenant isolation tests
- Test RBAC enforcement
- Validate unique constraints
- Test user-department assignment

### Phase 05: Integration & Verification (10 min)
- Register module in AppModule
- Run full test suite
- Verify compile & build
- Code review

## File Structure

```
apps/api/src/modules/departments/
├── departments.module.ts
├── departments.service.ts
├── departments.controller.ts
├── dto/
│   ├── index.ts
│   ├── create-department.dto.ts
│   ├── update-department.dto.ts
│   ├── list-departments-query.dto.ts
│   └── department-response.dto.ts
└── interfaces/
    └── department.interface.ts

test/
└── departments.e2e-spec.ts
```

## Key Requirements

### Multi-Tenancy
- All queries MUST filter by `organizationId`
- RLS enforcement via WHERE clauses
- No cross-tenant data access

### RBAC Rules
- **Admin:** Full CRUD access
- **Agent:** Read-only access
- **Viewer:** Read-only access
- Only admin can create/update/delete

### Validation Rules
- Name: Required, 2-100 chars, unique per organization
- Description: Optional, max 500 chars
- OrganizationId: Auto-injected from JWT token

### API Endpoints

```
GET    /api/v1/departments       - List (paginated)
GET    /api/v1/departments/:id   - Get single
POST   /api/v1/departments       - Create (admin only)
PATCH  /api/v1/departments/:id   - Update (admin only)
DELETE /api/v1/departments/:id   - Delete (admin only)
```

## Test Scenarios

1. **Multi-tenant Isolation**
   - Org A cannot see Org B departments
   - Department IDs checked across orgs

2. **RBAC Enforcement**
   - Admin can create/update/delete
   - Agent/Viewer can only read
   - 403 on unauthorized mutations

3. **Unique Constraints**
   - Cannot create duplicate names in same org
   - CAN create same name in different orgs

4. **Cascade Behavior**
   - Deleting department nullifies user.departmentId
   - Audit logs preserved

5. **User Assignment**
   - Users can be assigned to departments
   - Validated in UsersService (already implemented)

## Success Criteria

- [ ] All CRUD operations working
- [ ] Multi-tenant isolation verified
- [ ] RBAC guards enforced
- [ ] Unique constraints working
- [ ] E2E tests passing (>90% coverage)
- [ ] No compile errors
- [ ] Code review score >8.5/10

## Dependencies

- ✅ Prisma schema migrated
- ✅ UsersModule supports departmentId
- ✅ Auth & RBAC guards available
- ✅ AuditLogService available
- ✅ Multi-tenant test infrastructure

## Risks & Mitigation

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Name conflict across orgs | Low | Unique constraint is composite (orgId + name) |
| User assignment validation | Low | Already handled in UsersService |
| Test data cleanup | Low | Use existing cleanup utilities |

## Acceptance Criteria

1. Admin can create/update/delete departments
2. All users can list/read departments in their org
3. Cannot access departments from other orgs
4. Duplicate names blocked per organization
5. E2E test suite passes
6. No TypeScript errors
7. Build passes

## Estimated Effort

**Total: 2 hours**

- Phase 01: 20 min
- Phase 02: 30 min
- Phase 03: 25 min
- Phase 04: 35 min
- Phase 05: 10 min

## Next Steps After Completion

1. Update Phase 03 roadmap to 100%
2. Update project changelog
3. Commit with message: "feat: implement department management module (Phase 03 complete)"
4. Proceed to Phase 04: Knowledge Base Schema
