# Phase 04: E2E Testing

**Duration:** 35 minutes
**Priority:** P0
**Status:** Pending

## Overview

Comprehensive E2E test suite validating multi-tenant isolation, RBAC enforcement, unique constraints, and cascade behavior.

## Context Links

- Plan: `/Users/thuclesy/chatbot-saas/plans/260513-1543-department-management/plan.md`
- Phase 03: `/Users/thuclesy/chatbot-saas/plans/260513-1543-department-management/phase-03-controller-api.md`
- Reference: `/Users/thuclesy/chatbot-saas/apps/api/test/multi-tenant-integration.e2e-spec.ts`
- Existing tests: `/Users/thuclesy/chatbot-saas/apps/api/test/`

## Key Insights

- Follow existing test pattern from multi-tenant-integration.e2e-spec.ts
- Create 3 test organizations (Org A, B, C)
- Create admin/agent/viewer users per org
- Test cross-org isolation thoroughly
- Test unique constraints (same name across orgs OK)
- Test cascade behavior (delete dept → users.departmentId nullified)
- Use supertest for HTTP requests
- Clean up test data in afterAll

## Requirements

### Functional Tests
1. Multi-tenant isolation (cannot access other org's depts)
2. RBAC enforcement (admin-only mutations)
3. Unique constraint validation (per organization)
4. CRUD operations (create, read, update, delete)
5. Pagination and search
6. User-department assignment integration

### Non-functional Tests
- Response time validation (<500ms)
- Error message clarity
- HTTP status code correctness
- Data integrity after operations

## Test Scenarios

### Scenario 1: Multi-Tenant Isolation (8 test cases)

```typescript
describe('Multi-Tenant Isolation', () => {
  it('should list only departments from own organization', async () => {
    // Org A creates 2 departments
    // Org B creates 1 department
    // Org A lists → should see only 2
    // Org B lists → should see only 1
  });

  it('should not access department from another organization', async () => {
    // Org A creates department
    // Org B tries to GET dept by ID → 404
  });

  it('should not update department from another organization', async () => {
    // Org A creates department
    // Org B admin tries to PATCH → 404
  });

  it('should not delete department from another organization', async () => {
    // Org A creates department
    // Org B admin tries to DELETE → 404
  });

  it('should filter search results by organization', async () => {
    // Org A creates "Engineering"
    // Org B creates "Engineering"
    // Both search "Eng" → each sees only their own
  });

  it('should paginate within organization boundary', async () => {
    // Org A creates 25 departments
    // Org B creates 5 departments
    // Org A page 1 (size 20) → 20 results
    // Org A page 2 (size 20) → 5 results
    // Org B page 1 → 5 results
  });

  it('should return correct total count per organization', async () => {
    // Org A: 10 depts
    // Org B: 3 depts
    // Verify pagination.total is correct per org
  });

  it('should isolate department IDs across organizations', async () => {
    // Create dept in Org A
    // Try to access with Org B token using same ID → 404
  });
});
```

### Scenario 2: RBAC Enforcement (6 test cases)

```typescript
describe('RBAC Enforcement', () => {
  it('should allow admin to create department', async () => {
    // Admin creates dept → 201
  });

  it('should prevent agent from creating department', async () => {
    // Agent tries to create → 403
  });

  it('should prevent viewer from creating department', async () => {
    // Viewer tries to create → 403
  });

  it('should allow all roles to read departments', async () => {
    // Admin creates dept
    // Admin GET → 200
    // Agent GET → 200
    // Viewer GET → 200
  });

  it('should prevent agent from updating department', async () => {
    // Admin creates dept
    // Agent tries to PATCH → 403
  });

  it('should prevent viewer from deleting department', async () => {
    // Admin creates dept
    // Viewer tries to DELETE → 403
  });
});
```

### Scenario 3: Unique Constraints (4 test cases)

```typescript
describe('Unique Constraints', () => {
  it('should prevent duplicate name in same organization', async () => {
    // Org A creates "Engineering"
    // Org A tries to create "Engineering" again → 409
    // Error message: "Department \"Engineering\" already exists..."
  });

  it('should allow same name in different organizations', async () => {
    // Org A creates "Engineering" → 201
    // Org B creates "Engineering" → 201
    // Both succeed
  });

  it('should prevent duplicate name on update in same org', async () => {
    // Org A creates "Engineering" and "Sales"
    // Try to rename "Sales" to "Engineering" → 409
  });

  it('should allow case-insensitive duplicate detection', async () => {
    // Org A creates "engineering"
    // Try to create "Engineering" → 409 (case-insensitive)
  });
});
```

### Scenario 4: CRUD Operations (6 test cases)

```typescript
describe('CRUD Operations', () => {
  it('should create department with valid data', async () => {
    const payload = {
      name: 'Engineering',
      description: 'Tech team',
    };
    // POST → 201
    // Verify response has id, createdAt, updatedAt
  });

  it('should create department without description', async () => {
    const payload = { name: 'Sales' };
    // POST → 201
    // description should be null
  });

  it('should update department name', async () => {
    // Create dept
    // PATCH with new name → 200
    // Verify name changed
  });

  it('should update department description', async () => {
    // Create dept
    // PATCH with new description → 200
    // Verify description changed
  });

  it('should delete department successfully', async () => {
    // Create dept
    // DELETE → 204
    // GET by ID → 404
  });

  it('should return 404 for non-existent department', async () => {
    // GET /departments/invalid-uuid → 404
  });
});
```

### Scenario 5: Pagination & Search (4 test cases)

```typescript
describe('Pagination & Search', () => {
  it('should paginate departments correctly', async () => {
    // Create 25 depts
    // GET ?page=1&pageSize=10 → 10 results
    // GET ?page=2&pageSize=10 → 10 results
    // GET ?page=3&pageSize=10 → 5 results
  });

  it('should search departments by name', async () => {
    // Create "Engineering", "Sales", "Marketing"
    // GET ?search=eng → returns only "Engineering"
  });

  it('should perform case-insensitive search', async () => {
    // Create "Engineering"
    // GET ?search=ENG → returns "Engineering"
  });

  it('should return empty array when no results', async () => {
    // GET ?search=nonexistent → { data: [], pagination: {...} }
  });
});
```

### Scenario 6: Integration Tests (3 test cases)

```typescript
describe('User-Department Integration', () => {
  it('should assign user to department during creation', async () => {
    // Create department
    // Create user with departmentId
    // Verify user.departmentId matches
  });

  it('should allow updating user department', async () => {
    // Create 2 departments
    // Create user in dept A
    // Update user to dept B
    // Verify change
  });

  it('should nullify user.departmentId when department deleted', async () => {
    // Create department
    // Create user in department
    // Delete department
    // Verify user.departmentId is null
  });
});
```

## Related Code Files

**To Create:**
- `/Users/thuclesy/chatbot-saas/apps/api/test/departments.e2e-spec.ts`

**Reference:**
- `/Users/thuclesy/chatbot-saas/apps/api/test/multi-tenant-integration.e2e-spec.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/test/sla-policies.e2e-spec.ts`

## Implementation Steps

### Step 1: Test Suite Structure

**File:** `test/departments.e2e-spec.ts`

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/services/prisma.service';
import { JwtService } from '@nestjs/jwt';

describe('Departments E2E Tests (Phase 03)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  // Test data
  let orgAId: string;
  let orgBId: string;
  let orgCId: string;

  let orgAAdminToken: string;
  let orgAAgentToken: string;
  let orgAViewerToken: string;
  let orgBAdminToken: string;

  let orgAAdminUserId: string;
  let orgAAgentUserId: string;
  let orgAViewerUserId: string;
  let orgBAdminUserId: string;

  beforeAll(async () => {
    // Setup test app
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();

    prisma = moduleFixture.get<PrismaService>(PrismaService);
    jwtService = moduleFixture.get<JwtService>(JwtService);

    // Setup test data
    await setupTestData();
  });

  afterAll(async () => {
    await cleanupTestData();
    await app.close();
  });

  // Helper functions
  async function setupTestData() {
    // Create organizations
    orgAId = await createOrganization('Org A');
    orgBId = await createOrganization('Org B');
    orgCId = await createOrganization('Org C');

    // Create users and tokens
    const orgAAdmin = await createUser(orgAId, 'admin');
    const orgAAgent = await createUser(orgAId, 'agent');
    const orgAViewer = await createUser(orgAId, 'viewer');
    const orgBAdmin = await createUser(orgBId, 'admin');

    orgAAdminUserId = orgAAdmin.id;
    orgAAgentUserId = orgAAgent.id;
    orgAViewerUserId = orgAViewer.id;
    orgBAdminUserId = orgBAdmin.id;

    orgAAdminToken = generateToken(orgAAdmin.id, orgAId, 'admin');
    orgAAgentToken = generateToken(orgAAgent.id, orgAId, 'agent');
    orgAViewerToken = generateToken(orgAViewer.id, orgAId, 'viewer');
    orgBAdminToken = generateToken(orgBAdmin.id, orgBId, 'admin');
  }

  async function createOrganization(name: string): Promise<string> {
    const org = await prisma.organization.create({
      data: {
        name,
        slug: `${name.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`,
      },
    });
    return org.id;
  }

  async function createUser(orgId: string, role: string) {
    return prisma.user.create({
      data: {
        email: `${role}-${orgId}@test.com`,
        password: 'hashedpassword',
        fullName: `${role} User`,
        role,
        organizationId: orgId,
      },
    });
  }

  function generateToken(userId: string, orgId: string, role: string): string {
    return jwtService.sign({ sub: userId, org: orgId, role });
  }

  async function cleanupTestData() {
    await prisma.department.deleteMany({
      where: { organizationId: { in: [orgAId, orgBId, orgCId] } },
    });
    await prisma.user.deleteMany({
      where: { organizationId: { in: [orgAId, orgBId, orgCId] } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: [orgAId, orgBId, orgCId] } },
    });
  }

  // Test scenarios go here (see above)
});
```

### Step 2: Implement Multi-Tenant Isolation Tests

```typescript
describe('Multi-Tenant Isolation', () => {
  it('should list only departments from own organization', async () => {
    // Create departments in Org A
    await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ name: 'Engineering A' });

    await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ name: 'Sales A' });

    // Create department in Org B
    await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', `Bearer ${orgBAdminToken}`)
      .send({ name: 'Engineering B' });

    // Org A should see only 2
    const orgAResponse = await request(app.getHttpServer())
      .get('/departments')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .expect(200);

    expect(orgAResponse.body.data).toHaveLength(2);
    expect(orgAResponse.body.pagination.total).toBe(2);

    // Org B should see only 1
    const orgBResponse = await request(app.getHttpServer())
      .get('/departments')
      .set('Authorization', `Bearer ${orgBAdminToken}`)
      .expect(200);

    expect(orgBResponse.body.data).toHaveLength(1);
    expect(orgBResponse.body.pagination.total).toBe(1);
  });

  // Additional tests...
});
```

### Step 3: Implement RBAC Tests

```typescript
describe('RBAC Enforcement', () => {
  it('should allow admin to create department', async () => {
    const response = await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ name: 'Engineering', description: 'Tech team' })
      .expect(201);

    expect(response.body).toHaveProperty('id');
    expect(response.body.name).toBe('Engineering');
  });

  it('should prevent agent from creating department', async () => {
    await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', `Bearer ${orgAAgentToken}`)
      .send({ name: 'Sales' })
      .expect(403);
  });

  // Additional tests...
});
```

### Step 4: Implement Unique Constraint Tests

### Step 5: Implement CRUD Tests

### Step 6: Implement Pagination Tests

### Step 7: Implement Integration Tests

## Todo List

- [ ] Create test file structure with beforeAll/afterAll
- [ ] Implement helper functions (setupTestData, createOrganization, etc.)
- [ ] Write multi-tenant isolation tests (8 cases)
- [ ] Write RBAC enforcement tests (6 cases)
- [ ] Write unique constraint tests (4 cases)
- [ ] Write CRUD operation tests (6 cases)
- [ ] Write pagination & search tests (4 cases)
- [ ] Write user-department integration tests (3 cases)
- [ ] Run tests: `npm run test:e2e -- departments.e2e-spec.ts`
- [ ] Verify all tests pass (31 total)

## Success Criteria

- 31+ test cases implemented and passing
- Multi-tenant isolation verified 100%
- RBAC enforcement validated
- Unique constraints working correctly
- All CRUD operations tested
- Integration with UsersModule verified
- Test coverage >90%
- No flaky tests

## Test Data Cleanup

```typescript
afterEach(async () => {
  // Clean up departments created in each test
  await prisma.department.deleteMany({
    where: { organizationId: { in: [orgAId, orgBId, orgCId] } },
  });
});

afterAll(async () => {
  // Clean up all test data
  await prisma.user.deleteMany({
    where: { organizationId: { in: [orgAId, orgBId, orgCId] } },
  });
  await prisma.organization.deleteMany({
    where: { id: { in: [orgAId, orgBId, orgCId] } },
  });
  await app.close();
});
```

## Running Tests

```bash
# Run department E2E tests only
npm run test:e2e -- departments.e2e-spec.ts

# Run all E2E tests
npm run test:e2e

# Run with coverage
npm run test:e2e -- --coverage
```

## Expected Test Results

```
Departments E2E Tests (Phase 03)
  Multi-Tenant Isolation
    ✓ should list only departments from own organization (120ms)
    ✓ should not access department from another organization (45ms)
    ✓ should not update department from another organization (42ms)
    ✓ should not delete department from another organization (40ms)
    ✓ should filter search results by organization (95ms)
    ✓ should paginate within organization boundary (180ms)
    ✓ should return correct total count per organization (85ms)
    ✓ should isolate department IDs across organizations (50ms)
  RBAC Enforcement
    ✓ should allow admin to create department (55ms)
    ✓ should prevent agent from creating department (30ms)
    ✓ should prevent viewer from creating department (32ms)
    ✓ should allow all roles to read departments (75ms)
    ✓ should prevent agent from updating department (38ms)
    ✓ should prevent viewer from deleting department (35ms)
  Unique Constraints
    ✓ should prevent duplicate name in same organization (48ms)
    ✓ should allow same name in different organizations (65ms)
    ✓ should prevent duplicate name on update in same org (52ms)
    ✓ should allow case-insensitive duplicate detection (50ms)
  CRUD Operations
    ✓ should create department with valid data (42ms)
    ✓ should create department without description (40ms)
    ✓ should update department name (45ms)
    ✓ should update department description (43ms)
    ✓ should delete department successfully (48ms)
    ✓ should return 404 for non-existent department (25ms)
  Pagination & Search
    ✓ should paginate departments correctly (150ms)
    ✓ should search departments by name (55ms)
    ✓ should perform case-insensitive search (52ms)
    ✓ should return empty array when no results (35ms)
  User-Department Integration
    ✓ should assign user to department during creation (60ms)
    ✓ should allow updating user department (58ms)
    ✓ should nullify user.departmentId when department deleted (65ms)

Test Suites: 1 passed, 1 total
Tests:       31 passed, 31 total
Time:        2.456s
```

## Performance Assertions

```typescript
it('should respond within 500ms for list endpoint', async () => {
  const start = Date.now();

  await request(app.getHttpServer())
    .get('/departments')
    .set('Authorization', `Bearer ${orgAAdminToken}`)
    .expect(200);

  const duration = Date.now() - start;
  expect(duration).toBeLessThan(500);
});
```

## Next Steps

After all tests pass, proceed to Phase 05: Integration & Verification
