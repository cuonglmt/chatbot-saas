#!/usr/bin/env ts-node
/**
 * Manual SLA Policy Test with Real Data
 * Tests SLA policies with realistic business scenarios
 */

import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

interface TestScenario {
  name: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  expectedFrt: number;
  expectedRt: number;
}

async function setupTestData() {
  console.log('🔧 Setting up test data...\n');

  // Create test organization
  const org = await prisma.organization.upsert({
    where: { slug: 'test-sla-org' },
    update: {},
    create: {
      name: 'Test SLA Organization',
      slug: 'test-sla-org',
      groupPattern: '[Test SLA]',
    },
  });

  // Create admin user
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@slatest.com' },
    update: {},
    create: {
      email: 'admin@slatest.com',
      fullName: 'Admin User',
      password: await bcrypt.hash('password123', 10),
      role: 'admin',
      organizationId: org.id,
    },
  });

  console.log(`✅ Organization: ${org.name} (${org.id})`);
  console.log(`✅ Admin User: ${adminUser.email} (${adminUser.id})\n`);

  return { org, adminUser };
}

async function createRealWorldSlaPolicies(organizationId: string) {
  console.log('📋 Creating Real-World SLA Policies...\n');

  // Policy 1: Standard Support (9-5, Mon-Fri)
  const standardPolicy = await prisma.slaPolicy.create({
    data: {
      name: 'Standard Support (9-5)',
      organizationId,
      isDefault: false,
      frtCritical: 15, // 15 minutes
      frtHigh: 30, // 30 minutes
      frtMedium: 60, // 1 hour
      frtLow: 120, // 2 hours
      rtCritical: 120, // 2 hours
      rtHigh: 240, // 4 hours
      rtMedium: 480, // 8 hours
      rtLow: 1440, // 24 hours
      agentResponseTime: 10,
      businessHours: {
        timezone: 'Asia/Ho_Chi_Minh',
        schedule: {
          monday: { start: '09:00', end: '17:00', enabled: true },
          tuesday: { start: '09:00', end: '17:00', enabled: true },
          wednesday: { start: '09:00', end: '17:00', enabled: true },
          thursday: { start: '09:00', end: '17:00', enabled: true },
          friday: { start: '09:00', end: '17:00', enabled: true },
          saturday: { enabled: false },
          sunday: { enabled: false },
        },
        holidays: ['2026-01-01', '2026-04-30', '2026-05-01'],
      },
      autoEscalateBeforeBreach: true,
      escalateBufferMinutes: 30,
    },
  });

  // Policy 2: Premium 24/7 Support
  const premiumPolicy = await prisma.slaPolicy.create({
    data: {
      name: 'Premium 24/7 Support',
      organizationId,
      isDefault: true, // Set as default
      frtCritical: 5, // 5 minutes
      frtHigh: 15, // 15 minutes
      frtMedium: 30, // 30 minutes
      frtLow: 60, // 1 hour
      rtCritical: 60, // 1 hour
      rtHigh: 180, // 3 hours
      rtMedium: 360, // 6 hours
      rtLow: 720, // 12 hours
      agentResponseTime: 5,
      businessHours: {
        timezone: 'Asia/Ho_Chi_Minh',
        schedule: {
          monday: { start: '00:00', end: '23:59', enabled: true },
          tuesday: { start: '00:00', end: '23:59', enabled: true },
          wednesday: { start: '00:00', end: '23:59', enabled: true },
          thursday: { start: '00:00', end: '23:59', enabled: true },
          friday: { start: '00:00', end: '23:59', enabled: true },
          saturday: { start: '00:00', end: '23:59', enabled: true },
          sunday: { start: '00:00', end: '23:59', enabled: true },
        },
        holidays: [],
      },
      autoEscalateBeforeBreach: true,
      escalateBufferMinutes: 15,
    },
  });

  // Policy 3: Enterprise VIP Support
  const enterprisePolicy = await prisma.slaPolicy.create({
    data: {
      name: 'Enterprise VIP Support',
      organizationId,
      isDefault: false,
      frtCritical: 2, // 2 minutes (immediate response)
      frtHigh: 10, // 10 minutes
      frtMedium: 20, // 20 minutes
      frtLow: 30, // 30 minutes
      rtCritical: 30, // 30 minutes
      rtHigh: 120, // 2 hours
      rtMedium: 240, // 4 hours
      rtLow: 480, // 8 hours
      agentResponseTime: 2,
      businessHours: {
        timezone: 'Asia/Ho_Chi_Minh',
        schedule: {
          monday: { start: '00:00', end: '23:59', enabled: true },
          tuesday: { start: '00:00', end: '23:59', enabled: true },
          wednesday: { start: '00:00', end: '23:59', enabled: true },
          thursday: { start: '00:00', end: '23:59', enabled: true },
          friday: { start: '00:00', end: '23:59', enabled: true },
          saturday: { start: '00:00', end: '23:59', enabled: true },
          sunday: { start: '00:00', end: '23:59', enabled: true },
        },
        holidays: [],
      },
      autoEscalateBeforeBreach: true,
      escalateBufferMinutes: 10,
    },
  });

  console.log(`✅ Created: ${standardPolicy.name} (ID: ${standardPolicy.id})`);
  console.log(`✅ Created: ${premiumPolicy.name} (ID: ${premiumPolicy.id}) [DEFAULT]`);
  console.log(`✅ Created: ${enterprisePolicy.name} (ID: ${enterprisePolicy.id})\n`);

  return { standardPolicy, premiumPolicy, enterprisePolicy };
}

async function testPolicyRetrieval(organizationId: string) {
  console.log('🧪 Testing Policy Retrieval...\n');

  // Test 1: List all policies
  const allPolicies = await prisma.slaPolicy.findMany({
    where: { organizationId },
    orderBy: { isDefault: 'desc' },
  });

  console.log(`📋 Found ${allPolicies.length} policies:`);
  allPolicies.forEach((policy) => {
    console.log(`  - ${policy.name}${policy.isDefault ? ' [DEFAULT]' : ''}`);
    console.log(
      `    FRT: Critical=${policy.frtCritical}m, High=${policy.frtHigh}m, Medium=${policy.frtMedium}m, Low=${policy.frtLow}m`,
    );
    console.log(
      `    RT:  Critical=${policy.rtCritical}m, High=${policy.rtHigh}m, Medium=${policy.rtMedium}m, Low=${policy.rtLow}m`,
    );
  });
  console.log();

  // Test 2: Get default policy
  const defaultPolicy = await prisma.slaPolicy.findFirst({
    where: { organizationId, isDefault: true },
  });

  if (defaultPolicy) {
    console.log(`✅ Default Policy: ${defaultPolicy.name}`);
    console.log(`   Agent Response Time: ${defaultPolicy.agentResponseTime} minutes`);
    console.log(`   Auto-escalate: ${defaultPolicy.autoEscalateBeforeBreach}`);
    console.log(`   Escalation Buffer: ${defaultPolicy.escalateBufferMinutes} minutes\n`);
  }

  return allPolicies;
}

async function testRealScenarios(policies: any[]) {
  console.log('🎯 Testing Real-World Scenarios...\n');

  const scenarios: TestScenario[] = [
    {
      name: 'Production Outage (Critical)',
      priority: 'critical',
      expectedFrt: 5,
      expectedRt: 60,
    },
    {
      name: 'Payment Gateway Error (High)',
      priority: 'high',
      expectedFrt: 15,
      expectedRt: 180,
    },
    {
      name: 'UI Bug Report (Medium)',
      priority: 'medium',
      expectedFrt: 30,
      expectedRt: 360,
    },
    {
      name: 'Feature Request (Low)',
      priority: 'low',
      expectedFrt: 60,
      expectedRt: 720,
    },
  ];

  // Use Premium 24/7 (default policy)
  const defaultPolicy = policies.find((p) => p.isDefault);

  if (!defaultPolicy) {
    console.error('❌ No default policy found!');
    return;
  }

  console.log(`Using Policy: ${defaultPolicy.name}\n`);

  scenarios.forEach((scenario) => {
    const frtKey = `frt${scenario.priority.charAt(0).toUpperCase()}${scenario.priority.slice(1)}`;
    const rtKey = `rt${scenario.priority.charAt(0).toUpperCase()}${scenario.priority.slice(1)}`;

    const actualFrt = defaultPolicy[frtKey];
    const actualRt = defaultPolicy[rtKey];

    const frtMatch = actualFrt === scenario.expectedFrt ? '✅' : '❌';
    const rtMatch = actualRt === scenario.expectedRt ? '✅' : '❌';

    console.log(`📌 Scenario: ${scenario.name}`);
    console.log(`   Priority: ${scenario.priority.toUpperCase()}`);
    console.log(
      `   ${frtMatch} First Response Time: ${actualFrt} min (expected: ${scenario.expectedFrt} min)`,
    );
    console.log(
      `   ${rtMatch} Resolution Time: ${actualRt} min (expected: ${scenario.expectedRt} min)`,
    );
    console.log(
      `   📊 Escalation: ${actualFrt + defaultPolicy.escalateBufferMinutes} min before breach\n`,
    );
  });
}

async function testPolicyValidation() {
  console.log('🔍 Testing Validation Rules...\n');

  const testOrg = await prisma.organization.findUnique({
    where: { slug: 'test-sla-org' },
  });

  if (!testOrg) {
    console.error('❌ Test organization not found!');
    return;
  }

  // Test invalid policy (FRT >= RT)
  try {
    await prisma.slaPolicy.create({
      data: {
        name: 'Invalid Policy Test',
        organizationId: testOrg.id,
        isDefault: false,
        frtCritical: 120, // FRT = RT (should fail in service layer)
        rtCritical: 120,
        frtHigh: 60,
        rtHigh: 180,
        frtMedium: 30,
        rtMedium: 360,
        frtLow: 15,
        rtLow: 720,
        agentResponseTime: 5,
        businessHours: {},
      },
    });
    console.log('⚠️  Database allowed FRT >= RT (validation should be in service layer)');
  } catch (error) {
    console.log('✅ Validation working: FRT >= RT rejected');
  }
}

async function testMultiTenantIsolation() {
  console.log('🔒 Testing Multi-Tenant Isolation...\n');

  // Create second organization
  const org2 = await prisma.organization.upsert({
    where: { slug: 'test-sla-org-2' },
    update: {},
    create: {
      name: 'Test SLA Organization 2',
      slug: 'test-sla-org-2',
      groupPattern: '[Test SLA 2]',
    },
  });

  // Create policy for org2
  const org2Policy = await prisma.slaPolicy.create({
    data: {
      name: 'Org 2 Policy',
      organizationId: org2.id,
      isDefault: true,
      frtCritical: 10,
      rtCritical: 100,
      frtHigh: 20,
      rtHigh: 200,
      frtMedium: 40,
      rtMedium: 400,
      frtLow: 80,
      rtLow: 800,
      agentResponseTime: 5,
      businessHours: {},
    },
  });

  const org1 = await prisma.organization.findUnique({
    where: { slug: 'test-sla-org' },
  });

  if (!org1) {
    console.error('❌ Org 1 not found!');
    return;
  }

  // Try to access org2 policy from org1 context
  const org1Policies = await prisma.slaPolicy.findMany({
    where: { organizationId: org1.id },
  });

  const org2Policies = await prisma.slaPolicy.findMany({
    where: { organizationId: org2.id },
  });

  const hasOrg2PolicyInOrg1 = org1Policies.some((p) => p.id === org2Policy.id);

  console.log(`✅ Org 1 policies: ${org1Policies.length} (should not include org2 policy)`);
  console.log(`✅ Org 2 policies: ${org2Policies.length} (should include org2 policy)`);
  console.log(
    `${hasOrg2PolicyInOrg1 ? '❌' : '✅'} Isolation: ${hasOrg2PolicyInOrg1 ? 'FAILED' : 'PASSED'}\n`,
  );
}

async function generateReport(organizationId: string) {
  console.log('📊 Final Report...\n');

  const policies = await prisma.slaPolicy.findMany({
    where: { organizationId },
  });

  const totalPolicies = policies.length;
  const defaultPolicies = policies.filter((p) => p.isDefault).length;
  const avgFrtCritical = policies.reduce((sum, p) => sum + p.frtCritical, 0) / totalPolicies;
  const avgRtCritical = policies.reduce((sum, p) => sum + p.rtCritical, 0) / totalPolicies;

  console.log('═══════════════════════════════════════');
  console.log('        SLA POLICIES TEST REPORT');
  console.log('═══════════════════════════════════════');
  console.log(`Total Policies: ${totalPolicies}`);
  console.log(`Default Policies: ${defaultPolicies}`);
  console.log(`Avg Critical FRT: ${avgFrtCritical.toFixed(1)} minutes`);
  console.log(`Avg Critical RT: ${avgRtCritical.toFixed(1)} minutes`);
  console.log('═══════════════════════════════════════\n');
}

async function cleanup() {
  console.log('🧹 Cleaning up test data...\n');

  await prisma.slaPolicy.deleteMany({
    where: {
      organization: {
        slug: { in: ['test-sla-org', 'test-sla-org-2'] },
      },
    },
  });

  await prisma.user.deleteMany({
    where: { email: { contains: '@slatest.com' } },
  });

  await prisma.organization.deleteMany({
    where: { slug: { in: ['test-sla-org', 'test-sla-org-2'] } },
  });

  console.log('✅ Cleanup complete\n');
}

async function main() {
  console.log('═══════════════════════════════════════');
  console.log('    SLA POLICIES REAL DATA TEST');
  console.log('═══════════════════════════════════════\n');

  try {
    // Setup
    const { org } = await setupTestData();

    // Create policies
    const policies = await createRealWorldSlaPolicies(org.id);

    // Test retrieval
    const allPolicies = await testPolicyRetrieval(org.id);

    // Test scenarios
    await testRealScenarios(allPolicies);

    // Test validation
    await testPolicyValidation();

    // Test isolation
    await testMultiTenantIsolation();

    // Generate report
    await generateReport(org.id);

    // Cleanup
    await cleanup();

    console.log('✅ All tests completed successfully!');
  } catch (error) {
    console.error('❌ Test failed:', error);
    await cleanup();
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
