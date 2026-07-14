import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../apps/api/src/app.module';
import { PrismaService } from '../apps/api/src/common/services/prisma.service';
import { JwtService } from '@nestjs/jwt';

describe('SLA Policies E2E Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  // Test data
  let adminToken: string;
  let agentToken: string;
  let organizationId: string;
  let createdPolicyId: string;

  const testAdminUser = {
    id: 'test-admin-user-' + Date.now(),
    email: `admin-${Date.now()}@test.com`,
    role: 'admin',
  };

  const testAgentUser = {
    id: 'test-agent-user-' + Date.now(),
    email: `agent-${Date.now()}@test.com`,
    role: 'agent',
  };

  const createSlaPolicyPayload = {
    name: 'Standard SLA Policy',
    isDefault: true,
    frtCritical: 5,
    frtHigh: 15,
    frtMedium: 60,
    frtLow: 240,
    rtCritical: 120,
    rtHigh: 240,
    rtMedium: 1440,
    rtLow: 2880,
    agentResponseTime: 10,
    businessHours: {
      timezone: 'Asia/Ho_Chi_Minh',
      schedule: {
        monday: { start: '09:00', end: '18:00', enabled: true },
        tuesday: { start: '09:00', end: '18:00', enabled: true },
        wednesday: { start: '09:00', end: '18:00', enabled: true },
        thursday: { start: '09:00', end: '18:00', enabled: true },
        friday: { start: '09:00', end: '18:00', enabled: true },
        saturday: { start: '09:00', end: '13:00', enabled: true },
        sunday: { enabled: false },
      },
    },
    autoEscalateBeforeBreach: true,
    escalateBufferMinutes: 30,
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

    // Clean up old test data
    await cleanupTestData();

    // Create test organization
    const org = await prisma.organization.create({
      data: {
        id: 'test-org-' + Date.now(),
        name: 'Test Organization',
        slug: 'test-org-' + Date.now(),
      },
    });
    organizationId = org.id;

    // Create test users
    testAdminUser.id = 'admin-' + Date.now();
    testAgentUser.id = 'agent-' + Date.now();

    await prisma.user.create({
      data: {
        id: testAdminUser.id,
        email: testAdminUser.email,
        password: 'hashedpassword',
        organizationId,
        role: testAdminUser.role,
      },
    });

    await prisma.user.create({
      data: {
        id: testAgentUser.id,
        email: testAgentUser.email,
        password: 'hashedpassword',
        organizationId,
        role: testAgentUser.role,
      },
    });

    // Generate tokens
    adminToken = jwtService.sign({
      sub: testAdminUser.id,
      email: testAdminUser.email,
      organizationId,
      role: testAdminUser.role,
    });

    agentToken = jwtService.sign({
      sub: testAgentUser.id,
      email: testAgentUser.email,
      organizationId,
      role: testAgentUser.role,
    });
  });

  afterAll(async () => {
    await cleanupTestData();
    await app.close();
  });

  async function cleanupTestData() {
    try {
      if (organizationId) {
        await prisma.slaPolicy.deleteMany({
          where: { organizationId },
        });

        await prisma.user.deleteMany({
          where: { organizationId },
        });

        await prisma.organization.delete({
          where: { id: organizationId },
        });
      }
    } catch (error) {
      console.log('Cleanup error:', (error as any).message);
    }
  }

  describe('Test 1: Create SLA policy as admin (valid data)', () => {
    it('should create SLA policy successfully', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(createSlaPolicyPayload);

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('id');
      expect(response.body.name).toBe('Standard SLA Policy');
      expect(response.body.isDefault).toBe(true);
      expect(response.body.frtCritical).toBe(5);

      createdPolicyId = response.body.id;
    });
  });

  describe('Test 2: Validate FRT < RT enforcement', () => {
    it('should reject policy with FRT >= RT', async () => {
      const invalidPayload = {
        name: 'Invalid Policy',
        frtCritical: 200,
        frtHigh: 15,
        frtMedium: 60,
        frtLow: 240,
        rtCritical: 120,
        rtHigh: 240,
        rtMedium: 1440,
        rtLow: 2880,
        agentResponseTime: 10,
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(invalidPayload);

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('FRT must be less than RT');
    });
  });

  describe('Test 3: List all policies', () => {
    it('should list policies for organization', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBeGreaterThan(0);

      const policy = response.body.find((p: any) => p.id === createdPolicyId);
      expect(policy).toBeDefined();
    });
  });

  describe('Test 4: Get default policy', () => {
    it('should return default policy', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/sla-policies/default')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.isDefault).toBe(true);
    });
  });

  describe('Test 5: Get policy by ID', () => {
    it('should return policy by ID', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(createdPolicyId);
    });
  });

  describe('Test 6: Update policy', () => {
    it('should update policy fields', async () => {
      const updatePayload = {
        frtCritical: 10,
        rtCritical: 150,
      };

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(updatePayload);

      expect(response.status).toBe(200);
      expect(response.body.frtCritical).toBe(10);
      expect(response.body.rtCritical).toBe(150);
    });
  });

  describe('Test 10: RBAC - Non-admin restrictions', () => {
    it('should deny policy creation for agents', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${agentToken}`)
        .send(createSlaPolicyPayload);

      expect(response.status).toBe(403);
    });

    it('should deny policy update for agents', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ frtCritical: 20 });

      expect(response.status).toBe(403);
    });
  });
});
