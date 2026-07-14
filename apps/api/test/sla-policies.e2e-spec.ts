import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/services/prisma.service';
import { JwtService } from '@nestjs/jwt';

describe('SLA Policies E2E Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  // Test data
  let adminToken: string;
  let agentToken: string;
  let organizationId: string;
  let secondaryOrgId: string;
  let createdPolicyId: string;

  let testAdminUser: any;
  let testAgentUser: any;
  let testSecondaryOrgUser: any;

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

  const invalidPayloadFrtGreaterThanRt = {
    name: 'Invalid Policy',
    frtCritical: 200, // Greater than rtCritical
    frtHigh: 15,
    frtMedium: 60,
    frtLow: 240,
    rtCritical: 120,
    rtHigh: 240,
    rtMedium: 1440,
    rtLow: 2880,
    agentResponseTime: 10,
  };

  beforeAll(async () => {
    // Create test module
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();

    // Initialize services
    prisma = moduleFixture.get<PrismaService>(PrismaService);
    jwtService = moduleFixture.get<JwtService>(JwtService);

    // Clean up test data
    await cleanupTestData();

    // Create test organizations and users
    organizationId = await createOrganization();
    secondaryOrgId = await createOrganization();

    // Initialize test users with UUIDs
    testAdminUser = {
      id: uuidv4(),
      email: `admin-${Date.now()}@test.com`,
      organizationId,
      role: 'admin',
    };

    testAgentUser = {
      id: uuidv4(),
      email: `agent-${Date.now()}@test.com`,
      organizationId,
      role: 'agent',
    };

    testSecondaryOrgUser = {
      id: uuidv4(),
      email: `admin-secondary-${Date.now()}@test.com`,
      organizationId: secondaryOrgId,
      role: 'admin',
    };

    // Create test users
    await createUser(testAdminUser);
    await createUser(testAgentUser);
    await createUser(testSecondaryOrgUser);

    // Generate JWT tokens
    adminToken = generateToken(testAdminUser);
    agentToken = generateToken(testAgentUser);
  });

  afterAll(async () => {
    await cleanupTestData();
    await app.close();
  });

  // Helper functions
  async function cleanupTestData() {
    try {
      const orgIds = [organizationId, secondaryOrgId].filter(Boolean);

      if (orgIds.length > 0) {
        // Delete SLA policies
        await prisma.slaPolicy.deleteMany({
          where: { organizationId: { in: orgIds } },
        });

        // Delete users
        await prisma.user.deleteMany({
          where: {
            organizationId: { in: orgIds },
          },
        });

        // Delete organizations
        await prisma.organization.deleteMany({
          where: { id: { in: orgIds } },
        });
      }
    } catch (error) {
      console.log('Cleanup error (might be normal):', (error as any).message);
    }
  }

  async function createOrganization(): Promise<string> {
    const id = uuidv4();
    const org = await prisma.organization.create({
      data: {
        id,
        name: `Test Org ${id.substring(0, 8)}`,
        slug: `test-org-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      },
    });
    return org.id;
  }

  async function createUser(user: any) {
    return prisma.user.create({
      data: {
        id: user.id,
        email: user.email,
        password: 'hashedpassword',
        organizationId: user.organizationId,
        role: user.role,
      },
    });
  }

  function generateToken(user: any): string {
    return jwtService.sign({
      sub: user.id,
      email: user.email,
      organizationId: user.organizationId,
      org: user.organizationId, // Used by tenant middleware
      role: user.role,
    });
  }

  // Test Scenario 1: Create SLA policy as admin (valid data)
  describe('POST /api/v1/sla-policies (Create)', () => {
    it('should create SLA policy with valid data as admin', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(createSlaPolicyPayload);

      if (response.status !== 201) {
        console.log('Debug: Status=', response.status, 'Body=', JSON.stringify(response.body));
      }

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('id');
      expect(response.body).toHaveProperty('name', 'Standard SLA Policy');
      expect(response.body).toHaveProperty('isDefault', true);
      expect(response.body).toHaveProperty('organizationId', organizationId);
      expect(response.body).toHaveProperty('frtCritical', 5);
      expect(response.body).toHaveProperty('rtCritical', 120);
      expect(response.body).toHaveProperty('createdAt');
      expect(response.body).toHaveProperty('updatedAt');

      createdPolicyId = response.body.id;
    });

    // Test Scenario 2: Create policy with FRT > RT (should fail validation)
    it('should fail validation when FRT >= RT', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(invalidPayloadFrtGreaterThanRt)
        .expect(400);

      expect(response.body).toHaveProperty('message');
      expect(response.body.message).toContain('FRT must be less than RT');
    });

    // Test Scenario 10: Test RBAC - non-admin try to create policy (should fail 403)
    it('should deny policy creation for non-admin users', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${agentToken}`)
        .send(createSlaPolicyPayload)
        .expect(403);
    });

    it('should deny policy creation without authentication', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .send(createSlaPolicyPayload)
        .expect(401);
    });
  });

  // Test Scenario 3: List all policies
  describe('GET /api/v1/sla-policies (List)', () => {
    it('should list all policies for organization', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBeGreaterThan(0);

      const policy = response.body.find((p: any) => p.id === createdPolicyId);
      expect(policy).toBeDefined();
      expect(policy?.name).toBe('Standard SLA Policy');
    });

    it('should allow agents to list policies', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
    });

    it('should deny list without authentication', async () => {
      await request(app.getHttpServer()).get('/api/v1/sla-policies').expect(401);
    });
  });

  // Test Scenario 4: Get default policy
  describe('GET /api/v1/sla-policies/default (Get Default)', () => {
    it('should return default policy', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/sla-policies/default')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('id');
      expect(response.body).toHaveProperty('isDefault', true);
      expect(response.body.organizationId).toBe(organizationId);
    });

    it('should fail if no default policy exists', async () => {
      // Create a secondary policy token for org without default
      const secondAdminToken = generateToken(testSecondaryOrgUser);

      const response = await request(app.getHttpServer())
        .get('/api/v1/sla-policies/default')
        .set('Authorization', `Bearer ${secondAdminToken}`)
        .expect(404);

      expect(response.body.message).toContain('No default SLA policy found');
    });
  });

  // Test Scenario 5: Get policy by ID
  describe('GET /api/v1/sla-policies/:id (Get By ID)', () => {
    it('should return policy by ID', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('id', createdPolicyId);
      expect(response.body.name).toBe('Standard SLA Policy');
    });

    // Test Scenario 11: Multi-tenant isolation
    it('should deny access to policy from different organization', async () => {
      const secondAdminToken = generateToken(testSecondaryOrgUser);

      await request(app.getHttpServer())
        .get(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${secondAdminToken}`)
        .expect(404);
    });

    it('should return 404 for non-existent policy', async () => {
      const nonExistentId = uuidv4(); // Generate a valid UUID that doesn't exist
      await request(app.getHttpServer())
        .get(`/api/v1/sla-policies/${nonExistentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });
  });

  // Test Scenario 6: Update policy
  describe('PATCH /api/v1/sla-policies/:id (Update)', () => {
    it('should update policy fields as admin', async () => {
      const updatePayload = {
        frtCritical: 10, // Changed from 5
        rtCritical: 150, // Changed from 120
      };

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(updatePayload)
        .expect(200);

      expect(response.body.frtCritical).toBe(10);
      expect(response.body.rtCritical).toBe(150);
    });

    it('should fail update if FRT >= RT', async () => {
      const invalidUpdate = {
        frtHigh: 500, // Greater than current rtHigh
      };

      await request(app.getHttpServer())
        .patch(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(invalidUpdate)
        .expect(400);
    });

    it('should deny update for non-admin', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ frtCritical: 20 })
        .expect(403);
    });
  });

  // Test Scenario 7: Set policy as default
  describe('PATCH /api/v1/sla-policies/:id/set-default (Set Default)', () => {
    let secondPolicyId: string;

    beforeAll(async () => {
      // Create a second policy for testing
      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...createSlaPolicyPayload,
          name: 'Premium SLA Policy',
          isDefault: false,
        })
        .expect(201);

      secondPolicyId = response.body.id;
    });

    it('should set policy as default and unset previous default', async () => {
      // Verify current default
      let defaultResponse = await request(app.getHttpServer())
        .get('/api/v1/sla-policies/default')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const previousDefaultId = defaultResponse.body.id;

      // Set new default
      await request(app.getHttpServer())
        .patch(`/api/v1/sla-policies/${secondPolicyId}/set-default`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      // Verify new default is set
      defaultResponse = await request(app.getHttpServer())
        .get('/api/v1/sla-policies/default')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(defaultResponse.body.id).toBe(secondPolicyId);
      expect(defaultResponse.body.isDefault).toBe(true);

      // Verify previous default is unset
      const previousPolicyResponse = await request(app.getHttpServer())
        .get(`/api/v1/sla-policies/${previousDefaultId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(previousPolicyResponse.body.isDefault).toBe(false);
    });

    it('should deny set-default for non-admin', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/sla-policies/${createdPolicyId}/set-default`)
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403);
    });
  });

  // Test Scenario 8 & 9: Delete policy
  describe('DELETE /api/v1/sla-policies/:id (Delete)', () => {
    let deletablePolicyId: string;

    beforeAll(async () => {
      // Create a policy that can be deleted
      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...createSlaPolicyPayload,
          name: 'Deletable Policy',
          isDefault: false,
        })
        .expect(201);

      deletablePolicyId = response.body.id;
    });

    // Test Scenario 8: Try to delete default policy (should fail)
    it('should deny deletion of default policy', async () => {
      const defaultResponse = await request(app.getHttpServer())
        .get('/api/v1/sla-policies/default')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const defaultId = defaultResponse.body.id;

      await request(app.getHttpServer())
        .delete(`/api/v1/sla-policies/${defaultId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    // Test Scenario 9: Delete non-default policy (should succeed)
    it('should delete non-default policy successfully', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/sla-policies/${deletablePolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      // Verify deletion
      await request(app.getHttpServer())
        .get(`/api/v1/sla-policies/${deletablePolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });

    it('should deny delete for non-admin', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...createSlaPolicyPayload,
          name: 'Another Policy',
          isDefault: false,
        })
        .expect(201);

      const policyId = response.body.id;

      await request(app.getHttpServer())
        .delete(`/api/v1/sla-policies/${policyId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403);
    });
  });

  // Performance tests
  describe('Performance Tests', () => {
    it('should return list within 500ms', async () => {
      const startTime = Date.now();

      await request(app.getHttpServer())
        .get('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const duration = Date.now() - startTime;
      expect(duration).toBeLessThan(500);
    });

    it('should return single policy within 500ms', async () => {
      const startTime = Date.now();

      await request(app.getHttpServer())
        .get(`/api/v1/sla-policies/${createdPolicyId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const duration = Date.now() - startTime;
      expect(duration).toBeLessThan(500);
    });

    it('should create policy within 1000ms', async () => {
      const startTime = Date.now();

      await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...createSlaPolicyPayload,
          name: `Perf Test Policy ${Date.now()}`,
          isDefault: false,
        })
        .expect(201);

      const duration = Date.now() - startTime;
      expect(duration).toBeLessThan(1000);
    });
  });

  // Error handling tests
  describe('Error Handling', () => {
    it('should return 400 for invalid JSON payload', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send('invalid json')
        .set('Content-Type', 'application/json')
        .expect(400);
    });

    it('should handle missing required fields', async () => {
      const invalidPayload = {
        name: 'Incomplete Policy',
        // Missing FRT and RT fields
      };

      await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(invalidPayload)
        .expect(400);
    });

    it('should return 400 for negative time values', async () => {
      const invalidPayload = {
        ...createSlaPolicyPayload,
        frtCritical: -5, // Invalid negative value
      };

      await request(app.getHttpServer())
        .post('/api/v1/sla-policies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(invalidPayload)
        .expect(400);
    });
  });
});
