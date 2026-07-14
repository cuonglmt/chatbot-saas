# Phase 05: Testing & Quality Assurance

**Duration:** 3 hours
**Priority:** P0 (Critical)
**Status:** Pending
**Dependencies:** Phase 01-04 complete

## Context

Comprehensive testing of Knowledge Base module covering unit tests, integration tests, and end-to-end scenarios. Ensure test coverage >80% and all functionality validated.

## Key Insights

**Test Coverage Goals:**
- Unit tests: >85% (service layer)
- Integration tests: All endpoints
- E2E tests: Critical user flows
- Performance tests: Query latency benchmarks

**Critical Test Scenarios:**
- CRUD operations with RBAC
- Visibility filtering (org/dept/private)
- Full-text search accuracy
- Audit logging verification
- Error handling

## Requirements

### Functional Requirements
- All CRUD operations tested
- RBAC enforced correctly
- Visibility filtering working
- FTS search accuracy validated
- Audit logs created

### Non-Functional Requirements
- Test coverage >80%
- All tests pass
- No flaky tests
- Performance benchmarks met
- Security vulnerabilities checked

## Architecture

### Test Structure

```
src/modules/knowledge-base/
├── __tests__/
│   ├── knowledge-base.service.spec.ts      # Unit tests
│   ├── knowledge-base.controller.spec.ts   # Controller tests
│   ├── visibility-filter.spec.ts           # Visibility logic tests
│   └── knowledge-base.e2e.spec.ts          # End-to-end tests
└── test-fixtures/
    ├── knowledge-base.fixture.ts           # Test data
    └── user.fixture.ts                     # Test users
```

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
      content: 'This is public content for organization',
      contentType: 'text',
      sourceType: 'manual',
      visibility: 'organization',
      category: 'documentation',
      tags: ['public', 'docs'],
    } as CreateKnowledgeBaseDto,
    department: {
      title: 'Department KB Document',
      content: 'This is department-specific content',
      contentType: 'text',
      sourceType: 'manual',
      visibility: 'department',
      departmentId: '223e4567-e89b-12d3-a456-426614174000',
      category: 'internal',
      tags: ['department', 'internal'],
    } as CreateKnowledgeBaseDto,
    private: {
      title: 'Private KB Document',
      content: 'This is private content',
      contentType: 'text',
      sourceType: 'manual',
      visibility: 'private',
      category: 'personal',
      tags: ['private'],
    } as CreateKnowledgeBaseDto,
  },
});
```

### Step 2: Service Unit Tests (60 min)

**File:** `__tests__/knowledge-base.service.spec.ts`

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { KnowledgeBaseService } from '../knowledge-base.service';
import { PrismaService } from '../../../common/services/prisma.service';
import { AuditLogService } from '../../../common/services/audit-log.service';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { createKnowledgeBaseFixtures } from '../test-fixtures/knowledge-base.fixture';

describe('KnowledgeBaseService', () => {
  let service: KnowledgeBaseService;
  let prisma: PrismaService;
  let auditLog: AuditLogService;

  const fixtures = createKnowledgeBaseFixtures();
  const { organization, users, knowledgeBases } = fixtures;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        KnowledgeBaseService,
        {
          provide: PrismaService,
          useValue: {
            knowledgeBase: {
              create: jest.fn(),
              findFirst: jest.fn(),
              findMany: jest.fn(),
              update: jest.fn(),
              count: jest.fn(),
            },
            user: {
              findFirst: jest.fn(),
            },
            $queryRaw: jest.fn(),
          },
        },
        {
          provide: AuditLogService,
          useValue: {
            log: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<KnowledgeBaseService>(KnowledgeBaseService);
    prisma = module.get<PrismaService>(PrismaService);
    auditLog = module.get<AuditLogService>(AuditLogService);
  });

  describe('create', () => {
    it('should create knowledge base document', async () => {
      const mockKB = {
        id: 'kb-123',
        ...knowledgeBases.public,
        organizationId: organization.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      jest.spyOn(prisma.knowledgeBase, 'create').mockResolvedValue(mockKB);

      const result = await service.create(
        organization.id,
        knowledgeBases.public,
        users.admin.userId,
      );

      expect(result).toEqual(mockKB);
      expect(prisma.knowledgeBase.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            title: knowledgeBases.public.title,
            organizationId: organization.id,
            createdBy: users.admin.userId,
          }),
        }),
      );
    });

    it('should log KB creation', async () => {
      const mockKB = { id: 'kb-123', ...knowledgeBases.public };
      jest.spyOn(prisma.knowledgeBase, 'create').mockResolvedValue(mockKB);

      await service.create(
        organization.id,
        knowledgeBases.public,
        users.admin.userId,
      );

      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'KB_CREATED',
          entityType: 'knowledge_base',
          entityId: 'kb-123',
        }),
      );
    });
  });

  describe('list', () => {
    it('should return paginated results', async () => {
      const mockKBs = [
        { id: 'kb-1', ...knowledgeBases.public },
        { id: 'kb-2', ...knowledgeBases.public },
      ];

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.admin);
      jest.spyOn(prisma.knowledgeBase, 'findMany').mockResolvedValue(mockKBs);
      jest.spyOn(prisma.knowledgeBase, 'count').mockResolvedValue(2);

      const result = await service.list(
        organization.id,
        users.admin.userId,
        { page: 1, pageSize: 20 },
      );

      expect(result).toEqual({
        data: mockKBs,
        pagination: {
          total: 2,
          page: 1,
          pageSize: 20,
          totalPages: 1,
        },
      });
    });

    it('should filter by visibility for non-admin', async () => {
      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.agent);
      jest.spyOn(prisma.knowledgeBase, 'findMany').mockResolvedValue([]);
      jest.spyOn(prisma.knowledgeBase, 'count').mockResolvedValue(0);

      await service.list(organization.id, users.agent.userId, {});

      expect(prisma.knowledgeBase.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.any(Array), // Visibility filter
          }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('should return document if accessible', async () => {
      const mockKB = { id: 'kb-1', ...knowledgeBases.public };

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.viewer);
      jest.spyOn(prisma.knowledgeBase, 'findFirst').mockResolvedValue(mockKB);

      const result = await service.findOne(
        organization.id,
        users.viewer.userId,
        'kb-1',
      );

      expect(result).toEqual(mockKB);
    });

    it('should throw ForbiddenException for private doc', async () => {
      const mockPrivateKB = {
        id: 'kb-private',
        ...knowledgeBases.private,
        createdBy: users.admin.userId, // Created by admin
        visibility: 'private',
      };

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.agent);
      jest
        .spyOn(prisma.knowledgeBase, 'findFirst')
        .mockResolvedValue(mockPrivateKB);

      await expect(
        service.findOne(organization.id, users.agent.userId, 'kb-private'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException if not exists', async () => {
      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.admin);
      jest.spyOn(prisma.knowledgeBase, 'findFirst').mockResolvedValue(null);

      await expect(
        service.findOne(organization.id, users.admin.userId, 'nonexistent'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('should update document if permitted', async () => {
      const existingKB = {
        id: 'kb-1',
        ...knowledgeBases.public,
        createdBy: users.agent.userId,
      };
      const updatedKB = { ...existingKB, title: 'Updated Title' };

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.agent);
      jest
        .spyOn(prisma.knowledgeBase, 'findFirst')
        .mockResolvedValue(existingKB);
      jest.spyOn(prisma.knowledgeBase, 'update').mockResolvedValue(updatedKB);

      const result = await service.update(
        organization.id,
        users.agent.userId,
        'kb-1',
        { title: 'Updated Title' },
      );

      expect(result.title).toBe('Updated Title');
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'KB_UPDATED',
        }),
      );
    });

    it('should deny update if not creator', async () => {
      const existingKB = {
        id: 'kb-1',
        ...knowledgeBases.public,
        createdBy: users.admin.userId, // Created by admin
      };

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.agent);
      jest
        .spyOn(prisma.knowledgeBase, 'findFirst')
        .mockResolvedValue(existingKB);

      await expect(
        service.update(organization.id, users.agent.userId, 'kb-1', {
          title: 'Updated',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('remove', () => {
    it('should soft delete if permitted', async () => {
      const existingKB = {
        id: 'kb-1',
        ...knowledgeBases.public,
        createdBy: users.admin.userId,
      };

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.admin);
      jest
        .spyOn(prisma.knowledgeBase, 'findFirst')
        .mockResolvedValue(existingKB);
      jest
        .spyOn(prisma.knowledgeBase, 'update')
        .mockResolvedValue({ ...existingKB, isActive: false });

      const result = await service.remove(
        organization.id,
        users.admin.userId,
        'kb-1',
      );

      expect(result.success).toBe(true);
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'KB_DELETED',
        }),
      );
    });

    it('should deny delete if not creator or admin', async () => {
      const existingKB = {
        id: 'kb-1',
        ...knowledgeBases.public,
        createdBy: users.admin.userId,
      };

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.agent);
      jest
        .spyOn(prisma.knowledgeBase, 'findFirst')
        .mockResolvedValue(existingKB);

      await expect(
        service.remove(organization.id, users.agent.userId, 'kb-1'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('searchFullText', () => {
    it('should return ranked search results', async () => {
      const mockResults = [
        { id: 'kb-1', title: 'Authentication Guide', rank: 0.9 },
        { id: 'kb-2', title: 'User Auth Overview', rank: 0.7 },
      ];

      jest.spyOn(prisma.user, 'findFirst').mockResolvedValue(users.admin);
      jest.spyOn(prisma, '$queryRaw').mockResolvedValueOnce(mockResults);
      jest.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ count: 2n }]);
      jest.spyOn(prisma.knowledgeBase, 'findUnique').mockResolvedValue({
        id: 'kb-1',
        title: 'Test',
      });

      const result = await service.searchFullText(
        organization.id,
        users.admin.userId,
        { query: 'authentication', page: 1, pageSize: 10 },
      );

      expect(result.data).toHaveLength(2);
      expect(result.pagination.total).toBe(2);
    });
  });
});
```

### Step 3: E2E Tests (60 min)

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

    // Setup test data and get tokens
    // (Assume auth endpoints exist)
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
      expect(response.body.data.title).toBe(
        fixtures.knowledgeBases.public.title,
      );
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
    });

    it('should filter by visibility for agent', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', agentToken)
        .expect(200);

      // Should not include private docs of other users
      const privateDocsOfOthers = response.body.data.filter(
        (kb: any) => kb.visibility === 'private' && kb.createdBy !== 'agent-id',
      );
      expect(privateDocsOfOthers).toHaveLength(0);
    });
  });

  describe('GET /knowledge-base/search', () => {
    it('should search with FTS', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base/search')
        .set('Authorization', adminToken)
        .query({ query: 'authentication' })
        .expect(200);

      expect(response.body.data).toBeInstanceOf(Array);
    });

    it('should combine search with filters', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base/search')
        .set('Authorization', adminToken)
        .query({
          query: 'auth',
          status: 'indexed',
          category: 'documentation',
        })
        .expect(200);

      response.body.data.forEach((kb: any) => {
        expect(kb.processingStatus).toBe('indexed');
        expect(kb.category).toBe('documentation');
      });
    });
  });

  describe('PATCH /knowledge-base/:id', () => {
    it('should update KB as creator', async () => {
      // Create KB first
      const createResponse = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', agentToken)
        .send(fixtures.knowledgeBases.public);

      const kbId = createResponse.body.data.id;

      // Update it
      const response = await request(app.getHttpServer())
        .patch(`/knowledge-base/${kbId}`)
        .set('Authorization', agentToken)
        .send({ title: 'Updated Title' })
        .expect(200);

      expect(response.body.data.title).toBe('Updated Title');
    });

    it('should deny update as viewer', async () => {
      await request(app.getHttpServer())
        .patch('/knowledge-base/some-id')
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

    it('should deny delete as non-creator agent', async () => {
      // Admin creates KB
      const createResponse = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', adminToken)
        .send(fixtures.knowledgeBases.public);

      const kbId = createResponse.body.data.id;

      // Agent tries to delete
      await request(app.getHttpServer())
        .delete(`/knowledge-base/${kbId}`)
        .set('Authorization', agentToken)
        .expect(403);
    });
  });
});
```

### Step 4: Performance Tests (30 min)

**File:** `__tests__/knowledge-base.performance.spec.ts`

```typescript
import { Test } from '@nestjs/testing';
import { KnowledgeBaseService } from '../knowledge-base.service';
import { PrismaService } from '../../../common/services/prisma.service';

describe('KnowledgeBase Performance', () => {
  let service: KnowledgeBaseService;
  let prisma: PrismaService;

  beforeAll(async () => {
    // Setup test module with real database
  });

  it('should list KB in under 100ms', async () => {
    const start = Date.now();

    await service.list(orgId, userId, { page: 1, pageSize: 20 });

    const duration = Date.now() - start;
    expect(duration).toBeLessThan(100);
  });

  it('should search in under 100ms', async () => {
    const start = Date.now();

    await service.searchFullText(orgId, userId, {
      query: 'authentication',
      page: 1,
      pageSize: 20,
    });

    const duration = Date.now() - start;
    expect(duration).toBeLessThan(100);
  });

  it('should handle concurrent requests', async () => {
    const requests = Array.from({ length: 10 }, () =>
      service.list(orgId, userId, {}),
    );

    const start = Date.now();
    await Promise.all(requests);
    const duration = Date.now() - start;

    expect(duration).toBeLessThan(500); // 10 requests in <500ms
  });
});
```

### Step 5: Run Tests & Generate Coverage (20 min)

**Commands:**

```bash
# Run all tests
npm test

# Run with coverage
npm test -- --coverage

# Run E2E tests only
npm run test:e2e

# Run specific test file
npm test knowledge-base.service.spec.ts
```

**Coverage Report:**
```bash
# View coverage in browser
open coverage/lcov-report/index.html
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/__tests__/`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/test-fixtures/`
- `/Users/thuclesy/chatbot-saas/apps/api/package.json` (test scripts)

## Todo List

- [ ] Create test fixtures
- [ ] Write service unit tests (CRUD, visibility, search)
- [ ] Write controller tests
- [ ] Write E2E tests (all endpoints)
- [ ] Write performance tests
- [ ] Run tests and fix failures
- [ ] Generate coverage report
- [ ] Verify coverage >80%
- [ ] Document test scenarios
- [ ] Add tests to CI pipeline

## Success Criteria

- [ ] All tests pass (100% pass rate)
- [ ] Test coverage >80% (target: 85%)
- [ ] CRUD operations fully tested
- [ ] Visibility filtering validated
- [ ] FTS search accuracy verified
- [ ] Audit logging confirmed
- [ ] Performance benchmarks met (<100ms)
- [ ] No flaky tests

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Flaky tests | Medium | Mock external dependencies, fix timing issues |
| Low coverage | High | Add missing test cases, aim for 85%+ |
| Slow tests | Low | Optimize test data, parallel execution |

## Performance Benchmarks

**Target Latencies:**
- List endpoint: <100ms
- Search endpoint: <100ms
- Single document fetch: <50ms
- Create/update: <200ms

**Load Test:**
- 10 concurrent requests: <500ms total
- 100 documents in DB: No degradation

## Next Steps

After completion, proceed to:
- **Phase 06:** Documentation Update
