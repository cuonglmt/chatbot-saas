#!/usr/bin/env ts-node
/**
 * Migration Validation Script
 * Verify Phase A migration data integrity and RLS policies
 *
 * Usage:
 *   npm run validate:migration
 *   or
 *   ts-node scripts/validate-migration.ts
 */

import { PrismaClient } from '@prisma/client';
import { readFileSync, existsSync } from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

// ============================================
// Type Definitions
// ============================================

interface ValidationResult {
  test_name: string;
  status: 'PASSED' | 'FAILED' | 'WARNING';
  details: string;
  expected?: number;
  actual?: number;
}

interface ZaloGroup {
  khach_hang: string;
  customer: string;
  [key: string]: any;
}

// ============================================
// Validation Tests
// ============================================

async function validateDataCounts(): Promise<ValidationResult[]> {
  const results: ValidationResult[] = [];

  console.log('📊 Validating data counts...\n');

  // Load source data
  const dataPath = path.join(__dirname, '../data/phase-a-extract.json');
  if (!existsSync(dataPath)) {
    return [
      {
        test_name: 'Data Counts',
        status: 'FAILED',
        details: 'Phase A extract data not found. Cannot validate counts.',
      },
    ];
  }

  const rawData = readFileSync(dataPath, 'utf-8');
  const parsed = JSON.parse(rawData);
  const sourceGroups: ZaloGroup[] = Array.isArray(parsed) ? parsed : parsed.phase_a_data || [];

  const sourceCustomers = new Set(sourceGroups.map((g) => g.khach_hang)).size;
  const sourceGroupCount = sourceGroups.length;

  // Count migrated data
  const orgCount = await prisma.organization.count();
  const deptCount = await prisma.department.count();
  const userCount = await prisma.user.count();
  const slaPolicyCount = await prisma.slaPolicy.count();

  // Test 1: Organizations match customers
  results.push({
    test_name: 'Organizations Count',
    status: orgCount === sourceCustomers ? 'PASSED' : 'FAILED',
    details: `Expected ${sourceCustomers} organizations, got ${orgCount}`,
    expected: sourceCustomers,
    actual: orgCount,
  });

  // Test 2: Departments match groups
  results.push({
    test_name: 'Departments Count',
    status: deptCount === sourceGroupCount ? 'PASSED' : 'FAILED',
    details: `Expected ${sourceGroupCount} departments, got ${deptCount}`,
    expected: sourceGroupCount,
    actual: deptCount,
  });

  // Test 3: SLA policies created
  results.push({
    test_name: 'SLA Policies',
    status: slaPolicyCount >= orgCount ? 'PASSED' : 'WARNING',
    details: `Expected at least ${orgCount} SLA policies, got ${slaPolicyCount}`,
    expected: orgCount,
    actual: slaPolicyCount,
  });

  // Test 4: Users created
  results.push({
    test_name: 'Users Created',
    status: userCount > 0 ? 'PASSED' : 'WARNING',
    details: `Created ${userCount} admin users from PICs`,
    actual: userCount,
  });

  return results;
}

async function validateDataIntegrity(): Promise<ValidationResult[]> {
  const results: ValidationResult[] = [];

  console.log('🔍 Validating data integrity...\n');

  // Test 1: All departments belong to organizations
  const orphanDepts = await prisma.department.count({
    where: {
      organization: null,
    },
  });

  results.push({
    test_name: 'Department-Organization Links',
    status: orphanDepts === 0 ? 'PASSED' : 'FAILED',
    details: `Found ${orphanDepts} departments without organizations`,
    expected: 0,
    actual: orphanDepts,
  });

  // Test 2: All users belong to organizations
  const orphanUsers = await prisma.user.count({
    where: {
      organization: null,
    },
  });

  results.push({
    test_name: 'User-Organization Links',
    status: orphanUsers === 0 ? 'PASSED' : 'FAILED',
    details: `Found ${orphanUsers} users without organizations`,
    expected: 0,
    actual: orphanUsers,
  });

  // Test 3: All departments have valid slugs
  const invalidSlugs = await prisma.department.count({
    where: {
      OR: [{ slug: '' }, { slug: null as any }],
    },
  });

  results.push({
    test_name: 'Department Slug Validity',
    status: invalidSlugs === 0 ? 'PASSED' : 'FAILED',
    details: `Found ${invalidSlugs} departments with invalid slugs`,
    expected: 0,
    actual: invalidSlugs,
  });

  // Test 4: Zalo group IDs preserved in settings
  const deptsWithZaloId = await prisma.department.count({
    where: {
      settings: {
        path: ['zalo_group_id'],
        not: null,
      },
    },
  });

  const totalDepts = await prisma.department.count();

  results.push({
    test_name: 'Zalo Group ID Preservation',
    status: deptsWithZaloId === totalDepts ? 'PASSED' : 'WARNING',
    details: `${deptsWithZaloId}/${totalDepts} departments have Zalo group IDs`,
    expected: totalDepts,
    actual: deptsWithZaloId,
  });

  // Test 5: Check for duplicate slugs within organizations
  const duplicateSlugs = await prisma.$queryRaw<
    Array<{ org_id: string; slug: string; count: bigint }>
  >`
    SELECT organization_id as org_id, slug, COUNT(*) as count
    FROM departments
    GROUP BY organization_id, slug
    HAVING COUNT(*) > 1
  `;

  results.push({
    test_name: 'No Duplicate Slugs',
    status: duplicateSlugs.length === 0 ? 'PASSED' : 'FAILED',
    details: `Found ${duplicateSlugs.length} duplicate slug(s) within organizations`,
    expected: 0,
    actual: duplicateSlugs.length,
  });

  return results;
}

async function validateRLSPolicies(): Promise<ValidationResult[]> {
  const results: ValidationResult[] = [];

  console.log('🔐 Validating RLS policies...\n');

  // Get two different organizations for testing
  const orgs = await prisma.organization.findMany({
    take: 2,
  });

  if (orgs.length < 2) {
    return [
      {
        test_name: 'RLS Isolation Test',
        status: 'WARNING',
        details: 'Need at least 2 organizations to test RLS isolation',
      },
    ];
  }

  const org1 = orgs[0];
  const org2 = orgs[1];

  try {
    // Set context to org1
    await prisma.$executeRawUnsafe(
      `SELECT set_config('app.current_organization_id', '${org1.id}', false)`,
    );

    // Query org1's departments
    const org1Depts = await prisma.department.findMany({
      where: { organizationId: org1.id },
    });

    // Try to query org2's departments while in org1 context
    // RLS should prevent this
    const org2DeptsFromOrg1Context = await prisma.$queryRaw<any[]>`
      SELECT * FROM departments WHERE organization_id = ${org2.id}::uuid
    `;

    results.push({
      test_name: 'RLS Organization Isolation',
      status: org2DeptsFromOrg1Context.length === 0 ? 'PASSED' : 'FAILED',
      details:
        org2DeptsFromOrg1Context.length === 0
          ? 'Org1 context cannot access Org2 data'
          : `Org1 context can still see ${org2DeptsFromOrg1Context.length} Org2 departments`,
      expected: 0,
      actual: org2DeptsFromOrg1Context.length,
    });

    // Test department-level RLS
    const org1DeptsViaRLS = await prisma.$queryRaw<any[]>`
      SELECT * FROM departments
    `;

    results.push({
      test_name: 'RLS Context Filtering',
      status: org1DeptsViaRLS.length === org1Depts.length ? 'PASSED' : 'WARNING',
      details: `RLS query returned ${org1DeptsViaRLS.length} departments, expected ${org1Depts.length}`,
      expected: org1Depts.length,
      actual: org1DeptsViaRLS.length,
    });

    // Reset context
    await prisma.$executeRawUnsafe(`SELECT set_config('app.current_organization_id', '', false)`);
  } catch (error: any) {
    results.push({
      test_name: 'RLS Test Execution',
      status: 'FAILED',
      details: `Error testing RLS: ${error.message}`,
    });
  }

  return results;
}

async function validateDatabaseSize(): Promise<ValidationResult[]> {
  const results: ValidationResult[] = [];

  console.log('💾 Validating database size...\n');

  try {
    const sizeResult = await prisma.$queryRaw<Array<{ size_mb: number }>>`
      SELECT pg_database_size(current_database()) / 1024.0 / 1024.0 as size_mb
    `;

    const dbSize = sizeResult[0].size_mb;
    const freeThreshold = 500; // 500 MB free tier
    const warningThreshold = 400; // 80% of free tier

    let status: 'PASSED' | 'WARNING' | 'FAILED';
    let details: string;

    if (dbSize < warningThreshold) {
      status = 'PASSED';
      details = `Database size ${dbSize.toFixed(2)} MB is well within free tier (${freeThreshold} MB)`;
    } else if (dbSize < freeThreshold) {
      status = 'WARNING';
      details = `Database size ${dbSize.toFixed(2)} MB approaching free tier limit (${freeThreshold} MB)`;
    } else {
      status = 'FAILED';
      details = `Database size ${dbSize.toFixed(2)} MB exceeds free tier limit (${freeThreshold} MB)`;
    }

    results.push({
      test_name: 'Database Size',
      status,
      details,
      expected: freeThreshold,
      actual: Math.round(dbSize),
    });

    // Get table sizes
    const tableSizes = await prisma.$queryRaw<Array<{ tablename: string; size_mb: number }>>`
      SELECT
        tablename,
        pg_total_relation_size(schemaname||'.'||tablename) / 1024.0 / 1024.0 as size_mb
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
      LIMIT 5
    `;

    const largestTable = tableSizes[0];
    if (largestTable) {
      results.push({
        test_name: 'Largest Table',
        status: 'PASSED',
        details: `${largestTable.tablename}: ${largestTable.size_mb.toFixed(2)} MB`,
      });
    }
  } catch (error: any) {
    results.push({
      test_name: 'Database Size Check',
      status: 'FAILED',
      details: `Error checking database size: ${error.message}`,
    });
  }

  return results;
}

async function validateMigrationMetadata(): Promise<ValidationResult[]> {
  const results: ValidationResult[] = [];

  console.log('📋 Validating migration metadata...\n');

  // Test 1: All migrated orgs have migration metadata
  const orgsWithMetadata = await prisma.organization.count({
    where: {
      settings: {
        path: ['migrated_from'],
        equals: 'phase_a',
      },
    },
  });

  const totalOrgs = await prisma.organization.count();

  results.push({
    test_name: 'Migration Metadata Present',
    status: orgsWithMetadata > 0 ? 'PASSED' : 'WARNING',
    details: `${orgsWithMetadata}/${totalOrgs} organizations have migration metadata`,
    expected: totalOrgs,
    actual: orgsWithMetadata,
  });

  // Test 2: Check Jira project IDs preserved
  const orgsWithJira = await prisma.organization.count({
    where: {
      settings: {
        path: ['jira_project_id'],
        not: null,
      },
    },
  });

  results.push({
    test_name: 'Jira Integration Data',
    status: orgsWithJira > 0 ? 'PASSED' : 'WARNING',
    details: `${orgsWithJira} organizations have Jira project IDs`,
    actual: orgsWithJira,
  });

  // Test 3: System types preserved
  const orgsWithSystems = await prisma.organization.count({
    where: {
      settings: {
        path: ['systems'],
        not: null,
      },
    },
  });

  results.push({
    test_name: 'System Type Preservation',
    status: orgsWithSystems === totalOrgs ? 'PASSED' : 'WARNING',
    details: `${orgsWithSystems}/${totalOrgs} organizations have system types (STM/SWM)`,
    expected: totalOrgs,
    actual: orgsWithSystems,
  });

  return results;
}

// ============================================
// Main Validation
// ============================================

async function main() {
  console.log('🔍 Phase A Migration Validation\n');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const allResults: ValidationResult[] = [];

  try {
    // Run all validation tests
    allResults.push(...(await validateDataCounts()));
    allResults.push(...(await validateDataIntegrity()));
    allResults.push(...(await validateRLSPolicies()));
    allResults.push(...(await validateDatabaseSize()));
    allResults.push(...(await validateMigrationMetadata()));

    // Print results
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📊 Validation Results');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    const passed = allResults.filter((r) => r.status === 'PASSED').length;
    const failed = allResults.filter((r) => r.status === 'FAILED').length;
    const warnings = allResults.filter((r) => r.status === 'WARNING').length;

    for (const result of allResults) {
      const icon = result.status === 'PASSED' ? '✅' : result.status === 'FAILED' ? '❌' : '⚠️';
      console.log(`${icon} ${result.test_name}`);
      console.log(`   ${result.details}`);
      if (result.expected !== undefined && result.actual !== undefined) {
        console.log(`   Expected: ${result.expected}, Actual: ${result.actual}`);
      }
      console.log('');
    }

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`Total Tests:  ${allResults.length}`);
    console.log(`✅ Passed:    ${passed}`);
    console.log(`❌ Failed:    ${failed}`);
    console.log(`⚠️  Warnings:  ${warnings}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    if (failed > 0) {
      console.log('❌ Validation FAILED. Please review errors above.');
      process.exit(1);
    } else if (warnings > 0) {
      console.log('⚠️  Validation completed with warnings.');
      console.log('   Review warnings but migration is acceptable.\n');
    } else {
      console.log('✅ All validation tests PASSED!\n');
      console.log('Migration is ready for production use.');
      console.log('');
    }
  } catch (error: any) {
    console.error('\n💥 Validation failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

// Run validation
main();
