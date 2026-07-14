---
phase: 06
title: "Testing"
effort: 3h
priority: P0
status: pending
date: 2026-05-13
---

# Phase 06: Testing

**Effort:** 3 hours
**Priority:** P0 (Critical)
**Status:** Pending

## Context Links

- [Code Standards - Testing](../../../docs/code-standards.md#testing-standards)
- [Phase 01-05](./plan.md) - All previous phases

## Overview

Comprehensive test suite for Phase 03 including unit tests, integration tests, and multi-tenancy isolation verification with >80% coverage target.

## Key Insights

- **Test Pyramid**: More unit tests, fewer integration tests, minimal e2e
- **Multi-tenancy Critical**: Must verify cross-org data isolation
- **RBAC Testing**: Test all permission combinations
- **Test Database**: Use separate test database, clean between tests
- **Mocking Strategy**: Mock external services, use real database for integration

## Requirements

### Functional Requirements

1. Unit tests for all service methods (>80% coverage)
2. Integration tests for all API endpoints
3. Multi-tenancy isolation tests
4. RBAC permission matrix tests
5. Error handling tests (4xx, 5xx)
6. Input validation tests
7. Authentication flow tests

### Non-Functional Requirements

- Test execution time: <30 seconds for unit, <2 minutes for e2e
- Coverage target: >80% lines, >70% branches
- Test data cleanup: Auto-cleanup after each test
- Parallel execution: Support concurrent test runs
- CI/CD ready: Pass in GitHub Actions

## Architecture

### Test Structure

```
apps/api/src/
├── modules/
│   ├── auth/
│   │   ├── auth.service.spec.ts           # Unit tests
│   │   ├── auth.controller.spec.ts        # Unit tests
│   │   └── auth.e2e.spec.ts               # Integration tests
│   ├── users/
│   │   ├── users.service.spec.ts
│   │   ├── users.controller.spec.ts
│   │   └── users.e2e.spec.ts
│   ├── departments/
│   │   ├── departments.service.spec.ts
│   │   └── departments.e2e.spec.ts
│   ├── knowledge-base/
│   │   ├── knowledge-base.service.spec.ts
│   │   └── knowledge-base.e2e.spec.ts
│   └── sla-policies/
│       ├── sla-policies.service.spec.ts
│       └── sla-policies.e2e.spec.ts
└── test/
    ├── helpers/
    │   ├── test-utils.ts                  # Test utilities
    │   ├── factory.ts                     # Test data factory
    │   └── database.ts                    # DB setup/teardown
    └── fixtures/
        ├── users.fixture.ts               # User test data
        ├── organizations.fixture.ts       # Org test data
        └── knowledge-base.fixture.ts      # KB test data
```

### Test Categories

1. **Unit Tests**: Service methods with mocked dependencies
2. **Integration Tests**: API endpoints with real database
3. **Multi-tenancy Tests**: Cross-org data isolation
4. **RBAC Tests**: Permission matrix validation
5. **Error Tests**: Exception handling and validation

## Implementation Steps

### Step 1: Setup Test Infrastructure

**test/helpers/test-utils.ts**
```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/services/prisma.service';

export async function createTestApp(): Promise<INestApplication> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication();
  await app.init();

  return app;
}

export async function cleanDatabase(prisma: PrismaService) {
  const tables = [
    'sla_tracking',
    'sla_policies',
    'knowledge_base',
    'learned_responses',
    'messages',
    'conversations',
    'chatwoot_messages',
    'chatwoot_conversations',
    'chatwoot_contacts',
    'users',
    'departments',
    'organizations',
  ];

  for (const table of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE;`);
  }
}

export function generateJWT(user: any): string {
  // Helper to generate test JWT tokens
  const jwt = require('jsonwebtoken');
  return jwt.sign(
    {
      sub: user.id,
      org: user.organizationId,
      role: user.role,
      dept: user.departmentId,
      email: user.email,
    },
    process.env.JWT_SECRET || 'test-secret',
    { expiresIn: '1h' },
  );
}
```

**test/helpers/factory.ts**
```typescript
import { PrismaService } from '../../common/services/prisma.service';
import * as bcrypt from 'bcrypt';

export class TestFactory {
  constructor(private prisma: PrismaService) {}

  async createOrganization(data?: Partial<any>) {
    return this.prisma.organization.create({
      data: {
        name: data?.name || 'Test Organization',
        slug: data?.slug || 'test-org',
        ...data,
      },
    });
  }

  async createUser(organizationId: string, data?: Partial<any>) {
    const password = await bcrypt.hash(data?.password || 'Test1234', 10);

    return this.prisma.user.create({
      data: {
        email: data?.email || `test-${Date.now()}@example.com`,
        password,
        fullName: data?.fullName || 'Test User',
        role: data?.role || 'agent',
        organizationId,
        departmentId: data?.departmentId,
        ...data,
      },
    });
  }

  async createDepartment(organizationId: string, data?: Partial<any>) {
    return this.prisma.department.create({
      data: {
        name: data?.name || 'Test Department',
        slug: data?.slug || 'test-dept',
        organizationId,
        ...data,
      },
    });
  }

  async createKBEntry(organizationId: string, userId: string, data?: Partial<any>) {
    return this.prisma.knowledgeBase.create({
      data: {
        title: data?.title || 'Test KB Entry',
        content: data?.content || 'Test content',
        contentChunks: data?.contentChunks || ['Test content'],
        sourceType: data?.sourceType || 'manual',
        visibility: data?.visibility || 'organization',
        allowedRoles: data?.allowedRoles || ['admin', 'agent', 'viewer'],
        organizationId,
        createdBy: userId,
        ...data,
      },
    });
  }

  async createSLAPolicy(organizationId: string, data?: Partial<any>) {
    return this.prisma.slaPolicy.create({
      data: {
        name: data?.name || 'Test SLA Policy',
        organizationId,
        isDefault: data?.isDefault ?? false,
        frtCritical: data?.frtCritical ?? 5,
        frtHigh: data?.frtHigh ?? 15,
        frtMedium: data?.frtMedium ?? 60,
        frtLow: data?.frtLow ?? 240,
        rtCritical: data?.rtCritical ?? 120,
        rtHigh: data?.rtHigh ?? 240,
        rtMedium: data?.rtMedium ?? 1440,
        rtLow: data?.rtLow ?? 2880,
        agentResponseTime: data?.agentResponseTime ?? 10,
        ...data,
      },
    });
  }
}
```

### Step 2: Unit Test Examples

**auth.service.spec.ts**
```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { PrismaService } from '../../common/services/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { ConflictException, UnauthorizedException } from '@nestjs/common';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: PrismaService;
  let jwtService: JwtService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: {
            user: {
              findUnique: jest.fn(),
              create: jest.fn(),
              update: jest.fn(),
            },
            organization: {
              create: jest.fn(),
            },
            $transaction: jest.fn(),
          },
        },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn().mockReturnValue('mock-jwt-token'),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue('test-secret'),
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    prisma = module.get<PrismaService>(PrismaService);
    jwtService = module.get<JwtService>(JwtService);
  });

  describe('register', () => {
    it('should create organization and user', async () => {
      const dto = {
        email: 'test@example.com',
        password: 'Test1234',
        fullName: 'Test User',
        organizationName: 'Test Org',
      };

      const mockOrg = { id: 'org-1', name: 'Test Org', slug: 'test-org' };
      const mockUser = {
        id: 'user-1',
        email: dto.email,
        fullName: dto.fullName,
        role: 'admin',
        organizationId: mockOrg.id,
      };

      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(null);
      jest.spyOn(prisma, '$transaction').mockResolvedValue({
        org: mockOrg,
        user: mockUser,
      });

      const result = await service.register(dto);

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(result.user.email).toBe(dto.email);
    });

    it('should throw ConflictException if email exists', async () => {
      const dto = {
        email: 'existing@example.com',
        password: 'Test1234',
        fullName: 'Test User',
        organizationName: 'Test Org',
      };

      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({ id: 'existing-user' } as any);

      await expect(service.register(dto)).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should return tokens for valid credentials', async () => {
      const dto = { email: 'test@example.com', password: 'Test1234' };
      const mockUser = {
        id: 'user-1',
        email: dto.email,
        password: '$2b$10$...',  // hashed password
        role: 'admin',
        organizationId: 'org-1',
        organization: { isActive: true },
      };

      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(mockUser as any);
      jest.spyOn(prisma.user, 'update').mockResolvedValue(mockUser as any);
      jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

      const result = await service.login(dto);

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
    });

    it('should throw UnauthorizedException for invalid password', async () => {
      const dto = { email: 'test@example.com', password: 'WrongPassword' };
      const mockUser = {
        id: 'user-1',
        email: dto.email,
        password: '$2b$10$...',
        organization: { isActive: true },
      };

      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue(mockUser as any);
      jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(false);

      await expect(service.login(dto)).rejects.toThrow(UnauthorizedException);
    });
  });
});
```

**users.service.spec.ts**
```typescript
describe('UsersService', () => {
  // Similar structure for UsersService unit tests
  // Test: list, findById, create, update, delete, changePassword
  // Mock PrismaService responses
});
```

### Step 3: Integration Test Examples

**auth.e2e.spec.ts**
```typescript
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createTestApp, cleanDatabase } from '../test/helpers/test-utils';
import { PrismaService } from '../common/services/prisma.service';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await cleanDatabase(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/v1/auth/register', () => {
    it('should register new user and organization', async () => {
      const dto = {
        email: 'newuser@example.com',
        password: 'Test1234',
        fullName: 'New User',
        organizationName: 'New Org',
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(dto)
        .expect(201);

      expect(response.body).toHaveProperty('accessToken');
      expect(response.body).toHaveProperty('refreshToken');
      expect(response.body.user.email).toBe(dto.email);
      expect(response.body.user.role).toBe('admin');
    });

    it('should return 409 if email exists', async () => {
      const dto = {
        email: 'duplicate@example.com',
        password: 'Test1234',
        fullName: 'Test User',
        organizationName: 'Test Org',
      };

      // First registration
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(dto)
        .expect(201);

      // Second registration with same email
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(dto)
        .expect(409);
    });

    it('should validate password strength', async () => {
      const dto = {
        email: 'test@example.com',
        password: 'weak',  // Too weak
        fullName: 'Test User',
        organizationName: 'Test Org',
      };

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(dto)
        .expect(400);
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('should login with valid credentials', async () => {
      // Create user first
      const registerDto = {
        email: 'login@example.com',
        password: 'Test1234',
        fullName: 'Login User',
        organizationName: 'Login Org',
      };
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(registerDto);

      // Login
      const loginDto = {
        email: registerDto.email,
        password: registerDto.password,
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send(loginDto)
        .expect(200);

      expect(response.body).toHaveProperty('accessToken');
    });

    it('should return 401 for invalid credentials', async () => {
      const dto = {
        email: 'nonexistent@example.com',
        password: 'Test1234',
      };

      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send(dto)
        .expect(401);
    });
  });
});
```

### Step 4: Multi-Tenancy Isolation Tests

**multi-tenancy.e2e.spec.ts**
```typescript
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createTestApp, cleanDatabase, generateJWT } from '../test/helpers/test-utils';
import { PrismaService } from '../common/services/prisma.service';
import { TestFactory } from '../test/helpers/factory';

describe('Multi-Tenancy Isolation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let factory: TestFactory;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    factory = new TestFactory(prisma);
  });

  beforeEach(async () => {
    await cleanDatabase(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  it('should NOT allow cross-org user access', async () => {
    // Create Org A with user
    const orgA = await factory.createOrganization({ name: 'Org A' });
    const userA = await factory.createUser(orgA.id, { role: 'admin' });
    const tokenA = generateJWT(userA);

    // Create Org B with user
    const orgB = await factory.createOrganization({ name: 'Org B' });
    const userB = await factory.createUser(orgB.id, { role: 'admin' });

    // User A tries to access User B
    await request(app.getHttpServer())
      .get(`/api/v1/users/${userB.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(404);  // Should not find user from other org
  });

  it('should NOT allow cross-org KB access', async () => {
    // Create Org A with KB entry
    const orgA = await factory.createOrganization({ name: 'Org A' });
    const userA = await factory.createUser(orgA.id, { role: 'admin' });
    const kbA = await factory.createKBEntry(orgA.id, userA.id);
    const tokenA = generateJWT(userA);

    // Create Org B with user
    const orgB = await factory.createOrganization({ name: 'Org B' });
    const userB = await factory.createUser(orgB.id, { role: 'admin' });
    const tokenB = generateJWT(userB);

    // User B tries to access KB entry from Org A
    await request(app.getHttpServer())
      .get(`/api/v1/knowledge-base/${kbA.id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);
  });

  it('should allow same-org access', async () => {
    const org = await factory.createOrganization();
    const adminUser = await factory.createUser(org.id, { role: 'admin' });
    const agentUser = await factory.createUser(org.id, { role: 'agent' });
    const token = generateJWT(adminUser);

    // Admin can access agent in same org
    const response = await request(app.getHttpServer())
      .get(`/api/v1/users/${agentUser.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body.id).toBe(agentUser.id);
  });
});
```

### Step 5: RBAC Permission Tests

**rbac.e2e.spec.ts**
```typescript
describe('RBAC Permissions (e2e)', () => {
  // Test permission matrix for each role
  // Admin: Create/update/delete users
  // Agent: View users, update own profile
  // Viewer: View only

  it('admin can create user', async () => {
    const org = await factory.createOrganization();
    const admin = await factory.createUser(org.id, { role: 'admin' });
    const token = generateJWT(admin);

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({
        email: 'newuser@example.com',
        password: 'Test1234',
        fullName: 'New User',
        role: 'agent',
      })
      .expect(201);
  });

  it('agent CANNOT create user', async () => {
    const org = await factory.createOrganization();
    const agent = await factory.createUser(org.id, { role: 'agent' });
    const token = generateJWT(agent);

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({
        email: 'newuser@example.com',
        password: 'Test1234',
        fullName: 'New User',
        role: 'agent',
      })
      .expect(403);
  });

  it('viewer can only view, not update', async () => {
    const org = await factory.createOrganization();
    const viewer = await factory.createUser(org.id, { role: 'viewer' });
    const agent = await factory.createUser(org.id, { role: 'agent' });
    const token = generateJWT(viewer);

    // Can view
    await request(app.getHttpServer())
      .get(`/api/v1/users/${agent.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // Cannot update
    await request(app.getHttpServer())
      .put(`/api/v1/users/${agent.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ fullName: 'Updated Name' })
      .expect(403);
  });
});
```

### Step 6: Test Configuration

**jest.config.js**
```javascript
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  collectCoverageFrom: [
    '**/*.(t|j)s',
    '!**/*.spec.ts',
    '!**/test/**',
    '!**/node_modules/**',
  ],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
  coverageThreshold: {
    global: {
      lines: 80,
      branches: 70,
      functions: 80,
      statements: 80,
    },
  },
};
```

**package.json scripts**
```json
{
  "scripts": {
    "test": "jest",
    "test:watch": "jest --watch",
    "test:cov": "jest --coverage",
    "test:e2e": "jest --config ./test/jest-e2e.json"
  }
}
```

## TODO Checklist

- [ ] Setup test infrastructure (utils, factory)
- [ ] Write unit tests for AuthService
- [ ] Write unit tests for UsersService
- [ ] Write unit tests for DepartmentsService
- [ ] Write unit tests for KnowledgeBaseService
- [ ] Write unit tests for SlaPoliciesService
- [ ] Write e2e tests for auth endpoints
- [ ] Write e2e tests for users endpoints
- [ ] Write e2e tests for departments endpoints
- [ ] Write e2e tests for KB endpoints
- [ ] Write e2e tests for SLA policies endpoints
- [ ] Write multi-tenancy isolation tests
- [ ] Write RBAC permission matrix tests
- [ ] Write input validation tests
- [ ] Write error handling tests
- [ ] Setup test database cleanup
- [ ] Configure coverage thresholds
- [ ] Run tests in CI/CD pipeline
- [ ] Document test patterns

## Success Criteria

- [ ] All unit tests pass
- [ ] All integration tests pass
- [ ] Line coverage > 80%
- [ ] Branch coverage > 70%
- [ ] Multi-tenancy isolation verified
- [ ] RBAC permissions verified
- [ ] Error scenarios tested
- [ ] Tests run in <2 minutes
- [ ] No flaky tests
- [ ] Tests documented

## Risk Assessment

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Flaky tests | Medium | Medium | Use transactions, proper cleanup |
| Slow tests | Low | Medium | Optimize DB queries, parallel execution |
| Incomplete coverage | Medium | Low | Coverage thresholds enforced |
| Test data conflicts | Medium | Low | Unique identifiers, cleanup between tests |

## Security Considerations

1. **Test Data Isolation**: Clean database between tests
2. **JWT Testing**: Use short-lived test tokens
3. **Password Testing**: Test password strength validation
4. **Cross-org Testing**: Verify complete data isolation

## Next Steps

After Phase 03 complete:
- Phase 04: Knowledge Base Module (full implementation with vector search)
- Phase 05: RAG Search Engine
- Phase 06: AI Response Generation
