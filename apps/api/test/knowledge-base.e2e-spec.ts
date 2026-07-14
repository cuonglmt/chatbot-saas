import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/services/prisma.service';
import { JwtService } from '@nestjs/jwt';

/**
 * PHASE 04: KNOWLEDGE BASE E2E TESTS
 *
 * Comprehensive E2E tests for Knowledge Base module:
 * - CRUD operations with multi-tenant isolation
 * - Visibility filtering (organization/department/private)
 * - RBAC enforcement (admin/agent/viewer)
 * - Chunks management
 * - Performance benchmarks
 */
describe('Knowledge Base E2E Tests (Phase 04)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  // Organizations
  let orgAId: string;
  let orgBId: string;

  // Departments
  let orgADeptId: string;
  let orgBDeptId: string;

  // Users for Organization A
  let orgAAdminUser: any;
  let orgAAgentUser: any;
  let orgAViewerUser: any;
  let orgAAdminToken: string;
  let orgAAgentToken: string;
  let orgAViewerToken: string;

  // Users for Organization B
  let orgBAdminUser: any;
  let orgBAdminToken: string;

  // Knowledge Base IDs
  let publicKbId: string;
  let deptKbId: string;
  let privateKbId: string;

  const kbPayload = {
    title: 'Test Knowledge Base',
    content: 'This is test content for knowledge base testing',
    contentType: 'text',
    sourceType: 'manual',
    language: 'vi',
    category: 'testing',
    tags: ['test', 'e2e'],
    visibility: 'organization',
  };

  // Helper functions
  async function createOrganization(): Promise<string> {
    const org = await prisma.organization.create({
      data: {
        id: uuidv4(),
        name: `Test Org ${uuidv4().slice(0, 8)}`,
        slug: `test-org-${uuidv4().slice(0, 8)}`,
        settings: {},
        subscriptionTier: 'free',
      },
    });
    return org.id;
  }

  async function createDepartment(orgId: string): Promise<string> {
    const dept = await prisma.department.create({
      data: {
        id: uuidv4(),
        organizationId: orgId,
        name: `Test Department ${uuidv4().slice(0, 8)}`,
        slug: `test-dept-${uuidv4().slice(0, 8)}`,
        settings: {},
      },
    });
    return dept.id;
  }

  async function createUser(
    orgId: string,
    email: string,
    role: string,
    departmentId?: string,
  ): Promise<any> {
    const userData = {
      id: uuidv4(),
      email,
      password: 'hashed_password',
      fullName: `Test ${role}`,
      organizationId: orgId,
      role,
      ...(departmentId && { departmentId }),
    };

    const user = await prisma.user.create({
      data: userData,
    });
    return user;
  }

  function generateToken(userId: string, orgId: string, role: string): string {
    const payload = {
      sub: userId,
      organizationId: orgId,
      role: role,
    };
    return jwtService.sign(payload);
  }

  async function cleanupTestData() {
    // Delete in correct order to respect foreign keys
    await prisma.knowledgeChunk.deleteMany({});
    await prisma.knowledgeBase.deleteMany({});
    await prisma.auditLog.deleteMany({});
    await prisma.jiraTicket.deleteMany({});
    await prisma.user.deleteMany({});
    await prisma.department.deleteMany({});
    await prisma.organization.deleteMany({});
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = moduleFixture.get<PrismaService>(PrismaService);
    jwtService = moduleFixture.get<JwtService>(JwtService);

    // Cleanup
    await cleanupTestData();

    // Setup test data
    orgAId = await createOrganization();
    orgBId = await createOrganization();

    orgADeptId = await createDepartment(orgAId);
    orgBDeptId = await createDepartment(orgBId);

    // Organization A users
    orgAAdminUser = await createUser(orgAId, 'admin-a@test.com', 'admin', orgADeptId);
    orgAAgentUser = await createUser(orgAId, 'agent-a@test.com', 'agent', orgADeptId);
    orgAViewerUser = await createUser(orgAId, 'viewer-a@test.com', 'viewer');

    orgAAdminToken = generateToken(orgAAdminUser.id, orgAId, 'admin');
    orgAAgentToken = generateToken(orgAAgentUser.id, orgAId, 'agent');
    orgAViewerToken = generateToken(orgAViewerUser.id, orgAId, 'viewer');

    // Organization B users
    orgBAdminUser = await createUser(orgBId, 'admin-b@test.com', 'admin', orgBDeptId);
    orgBAdminToken = generateToken(orgBAdminUser.id, orgBId, 'admin');
  });

  afterAll(async () => {
    await cleanupTestData();
    await prisma.$disconnect();
    await app.close();
  });

  describe('POST /knowledge-base - Create KB', () => {
    it('should create KB as admin', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send(kbPayload)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('id');
      expect(response.body.data.title).toBe(kbPayload.title);
      expect(response.body.data.organizationId).toBe(orgAId);
      expect(response.body.data.processingStatus).toBe('draft');

      publicKbId = response.body.data.id;
    });

    it('should create KB as agent', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .send({ ...kbPayload, title: 'Agent KB' })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data.createdBy).toBe(orgAAgentUser.id);
    });

    it('should deny create as viewer', async () => {
      await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAViewerToken}`)
        .send(kbPayload)
        .expect(403);
    });

    it('should deny create without auth token', async () => {
      await request(app.getHttpServer()).post('/knowledge-base').send(kbPayload).expect(401);
    });

    it('should create department KB', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({
          ...kbPayload,
          title: 'Department KB',
          visibility: 'department',
          departmentId: orgADeptId,
        })
        .expect(201);

      expect(response.body.data.visibility).toBe('department');
      expect(response.body.data.departmentId).toBe(orgADeptId);
      deptKbId = response.body.data.id;
    });

    it('should create private KB', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({
          ...kbPayload,
          title: 'Private KB',
          visibility: 'private',
        })
        .expect(201);

      expect(response.body.data.visibility).toBe('private');
      expect(response.body.data.createdBy).toBe(orgAAdminUser.id);
      privateKbId = response.body.data.id;
    });

    it('should generate chunks and embeddings', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({
          ...kbPayload,
          title: 'KB with long content',
          content: 'This is a long content. '.repeat(100), // 2400 chars
        })
        .expect(201);

      const kbId = response.body.data.id;

      // Check chunks were created
      const chunksResponse = await request(app.getHttpServer())
        .get(`/knowledge-base/${kbId}/chunks`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      expect(chunksResponse.body.success).toBe(true);
      expect(chunksResponse.body.data.length).toBeGreaterThan(0);
    });
  });

  describe('GET /knowledge-base - List KB', () => {
    it('should list KB with pagination', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .query({ page: 1, pageSize: 10 })
        .expect(200);

      expect(response.body.data).toBeInstanceOf(Array);
      expect(response.body.pagination).toHaveProperty('total');
      expect(response.body.pagination).toHaveProperty('page', 1);
      expect(response.body.pagination).toHaveProperty('pageSize', 10);
      expect(response.body.pagination).toHaveProperty('totalPages');
    });

    it('should filter by search', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .query({ search: 'Department' })
        .expect(200);

      expect(response.body.data).toBeInstanceOf(Array);
      const titles = response.body.data.map((kb: any) => kb.title);
      expect(titles.some((t: string) => t.includes('Department'))).toBe(true);
    });

    it('should filter by status', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .query({ status: 'draft' })
        .expect(200);

      response.body.data.forEach((kb: any) => {
        expect(kb.processingStatus).toBe('draft');
      });
    });

    it('should filter by category', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .query({ category: 'testing' })
        .expect(200);

      response.body.data.forEach((kb: any) => {
        expect(kb.category).toBe('testing');
      });
    });

    it('should filter by departmentId', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .query({ departmentId: orgADeptId })
        .expect(200);

      response.body.data.forEach((kb: any) => {
        if (kb.departmentId) {
          expect(kb.departmentId).toBe(orgADeptId);
        }
      });
    });

    it('should respect pageSize limits', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .query({ page: 1, pageSize: 2 })
        .expect(200);

      expect(response.body.data.length).toBeLessThanOrEqual(2);
    });
  });

  describe('GET /knowledge-base/:id - Get Single KB', () => {
    it('should get KB by id', async () => {
      const response = await request(app.getHttpServer())
        .get(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe(publicKbId);
      expect(response.body.data).toHaveProperty('organization');
      expect(response.body.data).toHaveProperty('chunks');
    });

    it('should return 404 for non-existent KB', async () => {
      const fakeId = uuidv4();
      await request(app.getHttpServer())
        .get(`/knowledge-base/${fakeId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(404);
    });

    it('should deny access to other org KB', async () => {
      await request(app.getHttpServer())
        .get(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgBAdminToken}`)
        .expect(404);
    });
  });

  describe('PATCH /knowledge-base/:id - Update KB', () => {
    it('should update KB as admin', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ title: 'Updated Title' })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.title).toBe('Updated Title');
    });

    it('should update KB as creator (agent)', async () => {
      // Create KB as agent first
      const createRes = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .send({ ...kbPayload, title: 'Agent KB for Update' });

      const kbId = createRes.body.data.id;

      // Update as same agent
      const response = await request(app.getHttpServer())
        .patch(`/knowledge-base/${kbId}`)
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .send({ title: 'Updated by Agent' })
        .expect(200);

      expect(response.body.data.title).toBe('Updated by Agent');
    });

    it('should deny update as viewer', async () => {
      await request(app.getHttpServer())
        .patch(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgAViewerToken}`)
        .send({ title: 'Try Update' })
        .expect(403);
    });

    it('should deny update by non-creator agent', async () => {
      // publicKbId was created by admin, agent cannot update
      await request(app.getHttpServer())
        .patch(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .send({ title: 'Unauthorized Update' })
        .expect(403);
    });
  });

  describe('DELETE /knowledge-base/:id - Delete KB', () => {
    it('should delete KB as admin', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ ...kbPayload, title: 'KB to Delete' });

      const kbId = createRes.body.data.id;

      await request(app.getHttpServer())
        .delete(`/knowledge-base/${kbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(204);

      // Verify soft delete
      await request(app.getHttpServer())
        .get(`/knowledge-base/${kbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(404);
    });

    it('should deny delete as agent (non-creator)', async () => {
      await request(app.getHttpServer())
        .delete(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .expect(403);
    });

    it('should allow delete by creator', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .send({ ...kbPayload, title: 'Agent KB to Delete' });

      const kbId = createRes.body.data.id;

      await request(app.getHttpServer())
        .delete(`/knowledge-base/${kbId}`)
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .expect(204);
    });
  });

  describe('Visibility Filtering', () => {
    it('admin can access all visibility levels', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      const ids = response.body.data.map((kb: any) => kb.id);
      expect(ids).toContain(publicKbId); // organization
      expect(ids).toContain(deptKbId); // department
      expect(ids).toContain(privateKbId); // private
    });

    it('agent can access org + dept + own private', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .expect(200);

      const ids = response.body.data.map((kb: any) => kb.id);
      expect(ids).toContain(publicKbId); // organization
      expect(ids).toContain(deptKbId); // same department
      expect(ids).not.toContain(privateKbId); // admin's private
    });

    it('viewer can access org docs only', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgAViewerToken}`)
        .expect(200);

      const ids = response.body.data.map((kb: any) => kb.id);
      expect(ids).toContain(publicKbId); // organization
      expect(ids).not.toContain(deptKbId); // viewer has no dept
      expect(ids).not.toContain(privateKbId); // admin's private
    });

    it('should deny access to private KB of another user', async () => {
      await request(app.getHttpServer())
        .get(`/knowledge-base/${privateKbId}`)
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .expect(403);
    });

    it('should allow creator to access own private KB', async () => {
      const response = await request(app.getHttpServer())
        .get(`/knowledge-base/${privateKbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      expect(response.body.data.id).toBe(privateKbId);
    });
  });

  describe('Multi-Tenant Isolation', () => {
    it('should not see other org KBs in list', async () => {
      const response = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${orgBAdminToken}`)
        .expect(200);

      const ids = response.body.data.map((kb: any) => kb.id);
      expect(ids).not.toContain(publicKbId);
      expect(ids).not.toContain(deptKbId);
      expect(ids).not.toContain(privateKbId);
    });

    it('should not access other org KB directly', async () => {
      await request(app.getHttpServer())
        .get(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgBAdminToken}`)
        .expect(404);
    });
  });

  describe('Chunks Management', () => {
    let testKbId: string;

    beforeAll(async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ ...kbPayload, title: 'KB for Chunks Test' });

      testKbId = response.body.data.id;
    });

    it('should create chunks manually', async () => {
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
        .post(`/knowledge-base/${testKbId}/chunks`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send(chunks)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
    });

    it('should list chunks', async () => {
      const response = await request(app.getHttpServer())
        .get(`/knowledge-base/${testKbId}/chunks`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toBeInstanceOf(Array);
      expect(response.body.data.length).toBeGreaterThan(0);
    });

    it('should deny chunks access from other org', async () => {
      await request(app.getHttpServer())
        .get(`/knowledge-base/${testKbId}/chunks`)
        .set('Authorization', `Bearer ${orgBAdminToken}`)
        .expect(404);
    });
  });

  describe('Audit Logging', () => {
    it('should log KB creation', async () => {
      const response = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ ...kbPayload, title: 'KB for Audit Test' });

      const kbId = response.body.data.id;

      // Check audit log
      const auditLog = await prisma.auditLog.findFirst({
        where: {
          entityType: 'knowledge_base',
          entityId: kbId,
          action: 'KB_CREATED',
        },
      });

      expect(auditLog).toBeTruthy();
      expect(auditLog?.userId).toBe(orgAAdminUser.id);
      expect(auditLog?.organizationId).toBe(orgAId);
    });

    it('should log KB update', async () => {
      await request(app.getHttpServer())
        .patch(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ title: 'Updated for Audit' });

      const auditLog = await prisma.auditLog.findFirst({
        where: {
          entityType: 'knowledge_base',
          entityId: publicKbId,
          action: { in: ['KB_UPDATED', 'KB_STATUS_CHANGED', 'KB_VISIBILITY_CHANGED'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      expect(auditLog).toBeTruthy();
      expect(auditLog?.userId).toBe(orgAAdminUser.id);
    });

    it('should log KB deletion', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ ...kbPayload, title: 'KB for Delete Audit' });

      const kbId = createRes.body.data.id;

      await request(app.getHttpServer())
        .delete(`/knowledge-base/${kbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`);

      const auditLog = await prisma.auditLog.findFirst({
        where: {
          entityType: 'knowledge_base',
          entityId: kbId,
          action: 'KB_DELETED',
        },
      });

      expect(auditLog).toBeTruthy();
    });
  });

  describe('Performance Benchmarks', () => {
    it('should list KB in under 200ms', async () => {
      const start = Date.now();

      await request(app.getHttpServer())
        .get('/knowledge-base?page=1&pageSize=20')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      const duration = Date.now() - start;
      expect(duration).toBeLessThan(200);
    });

    it('should get single KB in under 100ms', async () => {
      const start = Date.now();

      await request(app.getHttpServer())
        .get(`/knowledge-base/${publicKbId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      const duration = Date.now() - start;
      expect(duration).toBeLessThan(100);
    });
  });
});
