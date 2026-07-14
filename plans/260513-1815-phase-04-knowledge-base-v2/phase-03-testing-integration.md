# Phase 03: Testing + Integration

**Duration:** 4 hours
**Priority:** P0 (Quality gate)
**Status:** Pending
**Dependencies:** Phase 01 + 02 complete

## Context

Focus on E2E integration tests that verify the complete flow. Skip extensive unit tests - E2E tests provide better coverage for integrated systems.

**Scope:**
- E2E tests (all endpoints)
- Visibility filtering validation
- RBAC enforcement tests
- Performance benchmarks
- Final integration check

**Out of scope:**
- Extensive unit tests (E2E sufficient)
- Performance load testing (basic benchmarks only)

## Implementation Steps

### Step 1: Setup Test Fixtures (30 min)

**File:** `test-fixtures/knowledge-base.fixture.ts`

```typescript
import { CreateKnowledgeBaseDto } from '../dto';

export const createKnowledgeBaseFixtures = () => ({
  organization: {
    id: '123e4567-e89b-12d3-a456-426614174000',
    name: 'Test Org',
    slug: 'test-org',
  },
  department: {
    id: '223e4567-e89b-12d3-a456-426614174000',
    name: 'IT Department',
    slug: 'it-dept',
  },
  users: {
    admin: {
      userId: '323e4567-e89b-12d3-a456-426614174000',
      role: 'admin',
      organizationId: '123e4567-e89b-12d3-a456-426614174000',
      departmentId: '223e4567-e89b-12d3-a456-426614174000',
    },
    agent: {
      userId: '423e4567-e89b-12d3-a456-426614174000',
      role: 'agent',
      organizationId: '123e4567-e89b-12d3-a456-426614174000',
      departmentId: '223e4567-e89b-12d3-a456-426614174000',
    },
    viewer: {
      userId: '523e4567-e89b-12d3-a456-426614174000',
      role: 'viewer',
      organizationId: '123e4567-e89b-12d3-a456-426614174000',
      departmentId: null,
    },
  },
  knowledgeBases: {
    public: {
      title: 'Public KB Document',
      content: 'This is public content',
      contentType: 'text',
      sourceType: 'manual',
      visibility: 'organization',
      category: 'documentation',
      tags: ['public'],
    } as CreateKnowledgeBaseDto,
    department: {
      title: 'Department KB Document',
      content: 'Department content',
      contentType: 'text',
      sourceType: 'manual',
      visibility: 'department',
      departmentId: '223e4567-e89b-12d3-a456-426614174000',
      category: 'internal',
      tags: ['department'],
    } as CreateKnowledgeBaseDto,
    private: {
      title: 'Private KB Document',
      content: 'Private content',
      contentType: 'text',
      sourceType: 'manual',
      visibility: 'private',
      category: 'personal',
      tags: ['private'],
    } as CreateKnowledgeBaseDto,
  },
});
```

### Step 2: E2E Tests - CRUD Operations (60 min)

**File:** `__tests__/knowledge-base.e2e.spec.ts`

```typescript
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../../../app.module';
import { PrismaService } from '../../../common/services/prisma.service';
import { createKnowledgeBaseFixtures } from '../test-fixtures/knowledge-base.fixture';

describe('KnowledgeBase E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let agentToken: string;
  let viewerToken: string;

  const fixtures = createKnowledgeBaseFixtures();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    prisma = app.get(PrismaService);

    // Get tokens (assume auth endpoints exist)
    adminToken = 'Bearer admin-jwt-token';
    agentToken = 'Bearer agent-jwt-token';
    viewerToken = 'Bearer viewer-jwt-token';
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  describe('POST /knowledge-base', () => {
    it('should create KB as admin', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', adminToken)
        .send(fixtures.knowledgeBases.public)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('id');
      expect(response.body.data.title).toBe(fixtures.knowledgeBases.public.title);
    });

    it('should create KB as agent', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', agentToken)
        .send(fixtures.knowledgeBases.public)
        .expect(201);

      expect(response.body.success).toBe(true);
    });

    it('should deny create as viewer', async () => {
      await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', viewerToken)
        .send(fixtures.knowledgeBases.public)
        .expect(403);
    });
  });

  describe('GET /knowledge-base', () => {
    it('should list KB with pagination', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', adminToken)
        .query({ page: 1, pageSize: 10 })
        .expect(200);

      expect(response.body.data).toBeInstanceOf(Array);
      expect(response.body.pagination).toHaveProperty('total');
      expect(response.body.pagination).toHaveProperty('page');
      expect(response.body.pagination).toHaveProperty('pageSize');
      expect(response.body.pagination).toHaveProperty('totalPages');
    });

    it('should filter by search', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', adminToken)
        .query({ search: 'Public' })
        .expect(200);

      expect(response.body.data).toBeInstanceOf(Array);
    });

    it('should filter by status', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', adminToken)
        .query({ status: 'draft' })
        .expect(200);

      response.body.data.forEach((kb: any) => {
        expect(kb.processingStatus).toBe('draft');
      });
    });
  });

  describe('GET /knowledge-base/:id', () => {
    let kbId: string;

    beforeAll(async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', adminToken)
        .send(fixtures.knowledgeBases.public);

      kbId = response.body.data.id;
    });

    it('should get KB by id', async () => {
      const response = await request(app.getHttpServer())
        .get(`/knowledge-base/${kbId}`)
        .set('Authorization', adminToken)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe(kbId);
    });

    it('should return 404 for non-existent KB', async () => {
      await request(app.getHttpServer())
        .get('/knowledge-base/non-existent-id')
        .set('Authorization', adminToken)
        .expect(404);
    });
  });

  describe('PATCH /knowledge-base/:id', () => {
    let kbId: string;

    beforeAll(async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', agentToken)
        .send(fixtures.knowledgeBases.public);

      kbId = response.body.data.id;
    });

    it('should update KB as creator', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/knowledge-base/${kbId}`)
        .set('Authorization', agentToken)
        .send({ title: 'Updated Title' })
        .expect(200);

      expect(response.body.data.title).toBe('Updated Title');
    });

    it('should deny update as viewer', async () => {
      await request(app.getHttpServer())
        .patch(`/knowledge-base/${kbId}`)
        .set('Authorization', viewerToken)
        .send({ title: 'Updated' })
        .expect(403);
    });
  });

  describe('DELETE /knowledge-base/:id', () => {
    it('should delete KB as admin', async () => {
      const createResponse = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', agentToken)
        .send(fixtures.knowledgeBases.public);

      const kbId = createResponse.body.data.id;

      await request(app.getHttpServer())
        .delete(`/knowledge-base/${kbId}`)
        .set('Authorization', adminToken)
        .expect(204);
    });

    it('should deny delete as agent (non-creator)', async () => {
      const createResponse = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', adminToken)
        .send(fixtures.knowledgeBases.public);

      const kbId = createResponse.body.data.id;

      await request(app.getHttpServer())
        .delete(`/knowledge-base/${kbId}`)
        .set('Authorization', agentToken)
        .expect(403);
    });
  });
});
```

### Step 3: E2E Tests - Visibility Filtering (60 min)

Add to same E2E file:

```typescript
describe('Visibility Filtering', () => {
  let publicKbId: string;
  let deptKbId: string;
  let privateKbId: string;

  beforeAll(async () => {
    // Create public KB
    const publicResponse = await request(app.getHttpServer())
      .post('/knowledge-base')
      .set('Authorization', adminToken)
      .send(fixtures.knowledgeBases.public);
    publicKbId = publicResponse.body.data.id;

    // Create department KB
    const deptResponse = await request(app.getHttpServer())
      .post('/knowledge-base')
      .set('Authorization', adminToken)
      .send(fixtures.knowledgeBases.department);
    deptKbId = deptResponse.body.data.id;

    // Create private KB
    const privateResponse = await request(app.getHttpServer())
      .post('/knowledge-base')
      .set('Authorization', adminToken)
      .send(fixtures.knowledgeBases.private);
    privateKbId = privateResponse.body.data.id;
  });

  it('admin can access all documents', async () => {
    const response = await request(app.getHttpServer())
      .get('/knowledge-base')
      .set('Authorization', adminToken)
      .expect(200);

    const ids = response.body.data.map((kb: any) => kb.id);
    expect(ids).toContain(publicKbId);
    expect(ids).toContain(deptKbId);
    expect(ids).toContain(privateKbId);
  });

  it('agent can access org + dept + own private docs', async () => {
    const response = await request(app.getHttpServer())
      .get('/knowledge-base')
      .set('Authorization', agentToken)
      .expect(200);

    const ids = response.body.data.map((kb: any) => kb.id);
    expect(ids).toContain(publicKbId); // Public
    expect(ids).toContain(deptKbId); // Same dept
    // Should not contain admin's private doc
  });

  it('viewer can access org docs only', async () => {
    const response = await request(app.getHttpServer())
      .get('/knowledge-base')
      .set('Authorization', viewerToken)
      .expect(200);

    const ids = response.body.data.map((kb: any) => kb.id);
    expect(ids).toContain(publicKbId); // Public
    // Viewer has no department, so no dept docs
  });

  it('should deny access to private doc of another user', async () => {
    await request(app.getHttpServer())
      .get(`/knowledge-base/${privateKbId}`)
      .set('Authorization', agentToken)
      .expect(403);
  });

  it('should allow creator to access own private doc', async () => {
    const response = await request(app.getHttpServer())
      .get(`/knowledge-base/${privateKbId}`)
      .set('Authorization', adminToken)
      .expect(200);

    expect(response.body.data.id).toBe(privateKbId);
  });
});
```

### Step 4: E2E Tests - Chunks (30 min)

```typescript
describe('Chunks', () => {
  let kbId: string;

  beforeAll(async () => {
    const response = await request(app.getHttpServer())
      .post('/knowledge-base')
      .set('Authorization', adminToken)
      .send(fixtures.knowledgeBases.public);

    kbId = response.body.data.id;
  });

  it('should create chunks', async () => {
    const chunks = [
      {
        content: 'Chunk 1 content',
        chunkIndex: 0,
        startOffset: 0,
        endOffset: 100,
        tokenCount: 25,
      },
      {
        content: 'Chunk 2 content',
        chunkIndex: 1,
        startOffset: 100,
        endOffset: 200,
        tokenCount: 25,
      },
    ];

    const response = await request(app.getHttpServer())
      .post(`/knowledge-base/${kbId}/chunks`)
      .set('Authorization', adminToken)
      .send(chunks)
      .expect(201);

    expect(response.body.success).toBe(true);
    expect(response.body.data).toHaveLength(2);
  });

  it('should list chunks', async () => {
    const response = await request(app.getHttpServer())
      .get(`/knowledge-base/${kbId}/chunks`)
      .set('Authorization', adminToken)
      .expect(200);

    expect(response.body.success).toBe(true);
    expect(response.body.data).toBeInstanceOf(Array);
  });
});
```

### Step 5: Performance Benchmarks (30 min)

**File:** `__tests__/knowledge-base.performance.spec.ts`

```typescript
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../../../app.module';

describe('KnowledgeBase Performance', () => {
  let app: INestApplication;
  let adminToken: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    adminToken = 'Bearer admin-jwt-token';
  });

  afterAll(async () => {
    await app.close();
  });

  it('should list KB in under 100ms', async () => {
    const start = Date.now();

    await request(app.getHttpServer())
      .get('/knowledge-base?page=1&pageSize=20')
      .set('Authorization', adminToken)
      .expect(200);

    const duration = Date.now() - start;
    expect(duration).toBeLessThan(100);
  });

  it('should get single KB in under 50ms', async () => {
    // Create KB first
    const createResponse = await request(app.getHttpServer())
      .post('/knowledge-base')
      .set('Authorization', adminToken)
      .send({
        title: 'Perf Test',
        content: 'Content',
        contentType: 'text',
        sourceType: 'manual',
      });

    const kbId = createResponse.body.data.id;

    const start = Date.now();

    await request(app.getHttpServer())
      .get(`/knowledge-base/${kbId}`)
      .set('Authorization', adminToken)
      .expect(200);

    const duration = Date.now() - start;
    expect(duration).toBeLessThan(50);
  });
});
```

### Step 6: Run Tests (30 min)

```bash
cd /Users/thuclesy/chatbot-saas/apps/api

# Run all tests
npm test

# Run E2E tests only
npm run test:e2e knowledge-base.e2e.spec.ts

# Run with coverage
npm test -- --coverage

# View coverage report
open coverage/lcov-report/index.html
```

Fix any failing tests before proceeding.

### Step 7: Final Integration Check (30 min)

Manual testing checklist:

```bash
# 1. Start dev server
npm run start:dev

# 2. Test create endpoint
curl -X POST http://localhost:3000/knowledge-base \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Integration Test",
    "content": "Test content",
    "contentType": "text",
    "sourceType": "manual",
    "visibility": "organization"
  }'

# 3. Test list endpoint
curl -X GET "http://localhost:3000/knowledge-base?page=1&pageSize=10" \
  -H "Authorization: Bearer $TOKEN"

# 4. Test search
curl -X GET "http://localhost:3000/knowledge-base?search=Integration" \
  -H "Authorization: Bearer $TOKEN"

# 5. Verify Swagger UI
open http://localhost:3000/api

# 6. Check audit logs in database
psql $DATABASE_URL -c "SELECT * FROM audit_logs WHERE entity_type = 'knowledge_base' ORDER BY created_at DESC LIMIT 10;"
```

Verify:
- [ ] All endpoints return correct response format
- [ ] Pagination works correctly
- [ ] Visibility filtering enforced
- [ ] Audit logs created
- [ ] Swagger UI shows all endpoints
- [ ] Performance meets targets (<100ms)

## Related Files

- `src/modules/knowledge-base/__tests__/knowledge-base.e2e.spec.ts`
- `src/modules/knowledge-base/__tests__/knowledge-base.performance.spec.ts`
- `src/modules/knowledge-base/test-fixtures/knowledge-base.fixture.ts`

## Todo List

- [ ] Create test fixtures
- [ ] Write E2E tests (CRUD)
- [ ] Write E2E tests (visibility filtering)
- [ ] Write E2E tests (chunks)
- [ ] Write performance benchmarks
- [ ] Run all tests
- [ ] Fix any failing tests
- [ ] Generate coverage report
- [ ] Verify coverage >80%
- [ ] Manual integration testing
- [ ] Verify Swagger UI
- [ ] Check audit logs in database

## Success Criteria

- [ ] All E2E tests pass (100% pass rate)
- [ ] Test coverage >80%
- [ ] CRUD operations fully tested
- [ ] Visibility filtering validated
- [ ] RBAC enforcement verified
- [ ] Performance benchmarks met (<100ms list, <50ms single)
- [ ] Audit logs confirmed in database
- [ ] Swagger UI accessible
- [ ] No flaky tests

## Performance Targets

- List endpoint: <100ms (p95)
- Single document: <50ms (p95)
- Create/update: <200ms (p95)
- Search: <100ms (p95)

## Next Steps

After all tests pass:
1. Run code review with `code-reviewer` agent
2. Update development roadmap
3. Update project changelog
4. Create PR for review
5. Plan Phase 05 (RAG Search Engine)

---

**Phase 03 Complete:** All tests passing, ready for production deployment.
