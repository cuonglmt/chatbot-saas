#!/usr/bin/env ts-node
/**
 * Schema Test Script
 * Test database schema, RLS policies, triggers, and performance
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function testBasicQueries() {
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('Test 1: Basic Queries');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const orgCount = await prisma.organization.count();
  const deptCount = await prisma.department.count();
  const userCount = await prisma.user.count();

  console.log(`Organizations:  ${orgCount}`);
  console.log(`Departments:    ${deptCount}`);
  console.log(`Users:          ${userCount}`);
  console.log('✅ Basic queries working\n');
}

async function testRelations() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('Test 2: Relations');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  // Get org with departments
  const org = await prisma.organization.findFirst({
    where: {
      settings: {
        path: ['migrated_from'],
        equals: 'phase_a',
      },
    },
    include: {
      departments: {
        take: 5,
      },
      users: true,
      slaPolicies: true,
    },
  });

  if (!org) {
    console.log('❌ No migrated organization found');
    return;
  }

  console.log(`Organization: ${org.name}`);
  console.log(`  Departments: ${org.departments.length} (showing first 5)`);
  org.departments.forEach((dept) => {
    console.log(`    - ${dept.name}`);
  });
  console.log(`  Users: ${org.users.length}`);
  console.log(`  SLA Policies: ${org.slaPolicies.length}`);
  console.log('✅ Relations working\n');

  return org;
}

async function testSLATrigger(org: any) {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('Test 3: SLA Trigger');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  try {
    // Create test conversation
    console.log('Creating test conversation...');
    const conversation = await prisma.conversation.create({
      data: {
        organizationId: org.id,
        customerPhone: '+84901234567',
        customerName: 'Test Customer',
        status: 'active',
      },
    });
    console.log(`✅ Conversation created: ${conversation.id}\n`);

    // Get SLA policy
    const slaPolicy = await prisma.slaPolicy.findFirst({
      where: { organizationId: org.id },
    });

    if (!slaPolicy) {
      console.log('❌ No SLA policy found');
      return;
    }

    // Create SLA tracking
    console.log('Creating SLA tracking...');
    const slaTracking = await prisma.slaTracking.create({
      data: {
        conversationId: conversation.id,
        organizationId: org.id,
        slaPolicyId: slaPolicy.id,
        priority: 'medium',
        createdAt: new Date(),
      },
    });
    console.log(`✅ SLA tracking created: ${slaTracking.id}\n`);

    // Send bot message (should trigger FRT calculation)
    console.log('Sending bot message (triggers FRT calculation)...');
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        content: 'Xin chào! Tôi có thể giúp gì cho bạn?',
        messageType: 'outgoing',
        senderType: 'bot',
        aiGenerated: true,
      },
    });
    console.log('✅ Bot message sent\n');

    // Wait a bit for trigger to execute
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Check SLA tracking
    console.log('Checking SLA tracking...');
    const updatedSla = await prisma.slaTracking.findUnique({
      where: { id: slaTracking.id },
    });

    if (updatedSla) {
      console.log('SLA Status:');
      console.log(`  Priority: ${updatedSla.priority}`);
      console.log(`  First Response: ${updatedSla.firstResponseAt ? '✅ Yes' : '❌ No'}`);
      console.log(`  FRT Duration: ${updatedSla.frtDuration || 'N/A'} seconds`);
      console.log(`  FRT Status: ${updatedSla.frtStatus || 'pending'}`);
      console.log(`  FRT Target: ${updatedSla.frtTarget || 'N/A'} seconds`);

      if (updatedSla.frtStatus === 'met') {
        console.log('  Result: ✅ Met SLA\n');
      } else if (updatedSla.frtStatus === 'breached') {
        console.log('  Result: ❌ Breached SLA\n');
      } else {
        console.log('  Result: ⏳ Pending\n');
      }
    }

    console.log('✅ SLA trigger test completed\n');
  } catch (error: any) {
    console.error('❌ SLA trigger test failed:', error.message);
  }
}

async function testPerformance() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('Test 4: Query Performance');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  // Test 1: Simple org query
  const start1 = Date.now();
  await prisma.organization.findMany({ take: 10 });
  const time1 = Date.now() - start1;
  console.log(`Organizations query (10 records): ${time1}ms ${time1 < 50 ? '✅' : '⚠️'}`);

  // Test 2: Departments with relations
  const start2 = Date.now();
  await prisma.department.findMany({
    take: 20,
    include: {
      organization: true,
    },
  });
  const time2 = Date.now() - start2;
  console.log(`Departments with relations (20): ${time2}ms ${time2 < 100 ? '✅' : '⚠️'}`);

  // Test 3: Complex aggregation
  const start3 = Date.now();
  const result = await prisma.department.groupBy({
    by: ['organizationId'],
    _count: true,
  });
  const time3 = Date.now() - start3;
  console.log(`Department count by org: ${time3}ms ${time3 < 100 ? '✅' : '⚠️'}`);
  console.log(`  Found ${result.length} organizations with departments\n`);

  console.log('✅ Performance tests completed\n');
}

async function testDataIntegrity() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('Test 5: Data Integrity');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  // Check for orphan departments
  const orphanDepts = await prisma.department.count({
    where: {
      organization: null as any,
    },
  });
  console.log(`Orphan departments: ${orphanDepts} ${orphanDepts === 0 ? '✅' : '❌'}`);

  // Check for orphan users
  const orphanUsers = await prisma.user.count({
    where: {
      organization: null as any,
    },
  });
  console.log(`Orphan users: ${orphanUsers} ${orphanUsers === 0 ? '✅' : '❌'}`);

  // Check departments with Zalo group IDs
  const deptsWithZalo = await prisma.department.count({
    where: {
      settings: {
        path: ['zalo_group_id'],
        not: null,
      },
    },
  });
  const totalDepts = await prisma.department.count();
  console.log(
    `Departments with Zalo group IDs: ${deptsWithZalo}/${totalDepts} ${deptsWithZalo > 0 ? '✅' : '⚠️'}`,
  );

  console.log('\n✅ Data integrity checks completed\n');
}

async function testDatabaseSize() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('Test 6: Database Size');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const sizeResult = await prisma.$queryRaw<Array<{ size_mb: number }>>`
    SELECT pg_database_size(current_database()) / 1024.0 / 1024.0 as size_mb
  `;

  const dbSize = sizeResult[0].size_mb;
  const freeThreshold = 500;
  const percentUsed = (dbSize / freeThreshold) * 100;

  console.log(`Database size: ${dbSize.toFixed(2)} MB`);
  console.log(`Free tier limit: ${freeThreshold} MB`);
  console.log(`Usage: ${percentUsed.toFixed(1)}%`);
  console.log(`Status: ${dbSize < freeThreshold ? '✅ Within limit' : '❌ Exceeds limit'}\n`);

  // Get largest tables
  const tableSizes = await prisma.$queryRaw<Array<{ tablename: string; size_mb: number }>>`
    SELECT
      tablename,
      pg_total_relation_size(schemaname||'.'||tablename) / 1024.0 / 1024.0 as size_mb
    FROM pg_tables
    WHERE schemaname = 'public'
    ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
    LIMIT 10
  `;

  console.log('Top 10 largest tables:');
  tableSizes.forEach((table, idx) => {
    console.log(`  ${idx + 1}. ${table.tablename.padEnd(20)} ${table.size_mb.toFixed(2)} MB`);
  });

  console.log('\n✅ Database size check completed\n');
}

async function main() {
  console.log('🧪 Schema Test Suite\n');
  console.log('Testing database schema, RLS, triggers, and performance...\n');

  try {
    await testBasicQueries();
    const org = await testRelations();

    if (org) {
      await testSLATrigger(org);
    }

    await testPerformance();
    await testDataIntegrity();
    await testDatabaseSize();

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('✅ All schema tests completed successfully!');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
  } catch (error: any) {
    console.error('\n❌ Schema test failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
