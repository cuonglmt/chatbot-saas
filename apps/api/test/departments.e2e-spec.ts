import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/services/prisma.service';
import { JwtService } from '@nestjs/jwt';

/**
 * DEPARTMENTS E2E TESTS
 *
 * Test Coverage:
 * - Multi-tenant isolation
 * - RBAC enforcement (admin-only mutations)
 * - Unique constraint validation
 * - CRUD operations
 * - Pagination and search
 */
describe('Departments E2E Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let orgAId: string;
  let orgBId: string;

  let orgAAdminToken: string;
  let orgAAgentToken: string;
  let orgAViewerToken: string;
  let orgBAdminToken: string;

  let orgADeptId: string;
  let orgBDeptId: string;

  const generateToken = (user: any): string => {
    return jwtService.sign({
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
    });
  };

  const createOrganization = async (): Promise<string> => {
    const org = await prisma.organization.create({
      data: {
        name: `Test Org ${uuidv4()}`,
        slug: `test-org-${uuidv4()}`,
      },
    });
    return org.id;
  };

  const createUser = async (user: any) => {
    await prisma.user.create({
      data: {
        ...user,
        password: 'hashedpassword',
      },
    });
  };

  const cleanupTestData = async () => {
    await prisma.department.deleteMany({
      where: {
        name: {
          contains: 'Test Dept',
        },
      },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: '@test-dept.com' } },
    });
    await prisma.organization.deleteMany({
      where: { slug: { contains: 'test-dept' } },
    });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();

    prisma = moduleFixture.get<PrismaService>(PrismaService);
    jwtService = moduleFixture.get<JwtService>(JwtService);

    await cleanupTestData();

    orgAId = await createOrganization();
    orgBId = await createOrganization();

    const orgAAdmin = {
      id: uuidv4(),
      email: `admin-a@test-dept.com`,
      fullName: 'Org A Admin',
      organizationId: orgAId,
      role: 'admin',
    };

    const orgAAgent = {
      id: uuidv4(),
      email: `agent-a@test-dept.com`,
      fullName: 'Org A Agent',
      organizationId: orgAId,
      role: 'agent',
    };

    const orgAViewer = {
      id: uuidv4(),
      email: `viewer-a@test-dept.com`,
      fullName: 'Org A Viewer',
      organizationId: orgAId,
      role: 'viewer',
    };

    const orgBAdmin = {
      id: uuidv4(),
      email: `admin-b@test-dept.com`,
      fullName: 'Org B Admin',
      organizationId: orgBId,
      role: 'admin',
    };

    await createUser(orgAAdmin);
    await createUser(orgAAgent);
    await createUser(orgAViewer);
    await createUser(orgBAdmin);

    orgAAdminToken = generateToken(orgAAdmin);
    orgAAgentToken = generateToken(orgAAgent);
    orgAViewerToken = generateToken(orgAViewer);
    orgBAdminToken = generateToken(orgBAdmin);
  });

  afterAll(async () => {
    await cleanupTestData();
    await app.close();
  });

  describe('CRUD Operations', () => {
    it('should create department with valid data (admin)', async () => {
      const payload = {
        name: 'Test Dept Engineering',
        slug: 'test-dept-engineering',
        settings: { region: 'north' },
        canAccessSharedKb: true,
      };

      const res = await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send(payload)
        .expect(201);

      expect(res.body).toHaveProperty('id');
      expect(res.body.name).toBe(payload.name);
      expect(res.body.slug).toBe(payload.slug);
      expect(res.body.organizationId).toBe(orgAId);
      orgADeptId = res.body.id;
    });

    it('should list departments (all roles)', async () => {
      const res = await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('pagination');
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('should get department by ID (all roles)', async () => {
      const res = await request(app.getHttpServer())
        .get(`/departments/${orgADeptId}`)
        .set('Authorization', `Bearer ${orgAViewerToken}`)
        .expect(200);

      expect(res.body.id).toBe(orgADeptId);
      expect(res.body.name).toBe('Test Dept Engineering');
    });

    it('should update department (admin only)', async () => {
      const updatePayload = {
        name: 'Test Dept Engineering Updated',
      };

      const res = await request(app.getHttpServer())
        .patch(`/departments/${orgADeptId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send(updatePayload)
        .expect(200);

      expect(res.body.name).toBe(updatePayload.name);
    });

    it('should delete department (admin only)', async () => {
      const dept = await prisma.department.create({
        data: {
          name: 'Test Dept To Delete',
          slug: 'test-dept-to-delete',
          organizationId: orgAId,
        },
      });

      await request(app.getHttpServer())
        .delete(`/departments/${dept.id}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(204);

      await request(app.getHttpServer())
        .get(`/departments/${dept.id}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(404);
    });
  });

  describe('Multi-Tenant Isolation', () => {
    beforeAll(async () => {
      const orgBDept = await prisma.department.create({
        data: {
          name: 'Test Dept Org B',
          slug: 'test-dept-org-b',
          organizationId: orgBId,
        },
      });
      orgBDeptId = orgBDept.id;
    });

    it('should list only own organization departments', async () => {
      const resA = await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      const resB = await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${orgBAdminToken}`)
        .expect(200);

      expect(resA.body.data.every((d: any) => d.organizationId === orgAId)).toBe(true);
      expect(resB.body.data.every((d: any) => d.organizationId === orgBId)).toBe(true);
    });

    it('should not access department from another organization', async () => {
      await request(app.getHttpServer())
        .get(`/departments/${orgBDeptId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(404);
    });

    it('should not update department from another organization', async () => {
      await request(app.getHttpServer())
        .patch(`/departments/${orgBDeptId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ name: 'Hacked' })
        .expect(404);
    });

    it('should not delete department from another organization', async () => {
      await request(app.getHttpServer())
        .delete(`/departments/${orgBDeptId}`)
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(404);
    });
  });

  describe('RBAC Enforcement', () => {
    it('should prevent agent from creating department', async () => {
      const payload = {
        name: 'Test Dept Forbidden',
        slug: 'test-dept-forbidden',
      };

      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .send(payload)
        .expect(403);
    });

    it('should prevent viewer from updating department', async () => {
      await request(app.getHttpServer())
        .patch(`/departments/${orgADeptId}`)
        .set('Authorization', `Bearer ${orgAViewerToken}`)
        .send({ name: 'Forbidden Update' })
        .expect(403);
    });

    it('should prevent viewer from deleting department', async () => {
      await request(app.getHttpServer())
        .delete(`/departments/${orgADeptId}`)
        .set('Authorization', `Bearer ${orgAViewerToken}`)
        .expect(403);
    });

    it('should allow all roles to read departments', async () => {
      await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${orgAAgentToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${orgAViewerToken}`)
        .expect(200);
    });
  });

  describe('Unique Constraints', () => {
    it('should prevent duplicate name in same organization', async () => {
      const payload = {
        name: 'Test Dept Duplicate Check',
        slug: 'test-dept-duplicate-check',
      };

      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send(payload)
        .expect(201);

      const res = await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ ...payload, slug: 'another-slug' })
        .expect(409);

      expect(res.body.message).toContain('already exists');
    });

    it('should allow same name in different organizations', async () => {
      const payload = {
        name: 'Test Dept Cross Org Same Name',
        slug: 'test-dept-cross-org',
      };

      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send(payload)
        .expect(201);

      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgBAdminToken}`)
        .send(payload)
        .expect(201);
    });
  });

  describe('Pagination and Search', () => {
    it('should paginate results', async () => {
      const res = await request(app.getHttpServer())
        .get('/departments?page=1&pageSize=5')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.pageSize).toBe(5);
      expect(res.body.data.length).toBeLessThanOrEqual(5);
    });

    it('should search departments by name', async () => {
      const res = await request(app.getHttpServer())
        .get('/departments?search=Engineering')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .expect(200);

      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.some((d: any) => d.name.includes('Engineering'))).toBe(true);
    });
  });

  describe('Validation', () => {
    it('should reject invalid name (too short)', async () => {
      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({ name: 'A', slug: 'a' })
        .expect(400);
    });

    it('should reject missing required fields', async () => {
      await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${orgAAdminToken}`)
        .send({})
        .expect(400);
    });
  });
});
