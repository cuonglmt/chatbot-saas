#!/usr/bin/env ts-node
/**
 * Phase A Migration Script
 * Migrate top 20 customers from existing Supabase to new multi-tenant schema
 *
 * Usage:
 *   npm run migrate:phase-a
 *   or
 *   ts-node scripts/migrate-phase-a.ts
 */

import { PrismaClient } from '@prisma/client';
import { readFileSync, existsSync } from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

// ============================================
// Type Definitions
// ============================================

interface ZaloGroup {
  group_id: string;
  name: string;
  group_link: string;
  group_description: string | null;
  status: string;
  he_thong: string;
  khach_hang: string;
  customer: string;
  id_jira: string | null;
  pic_name: string | null;
  pic_id_jira: string | null;
  customer_total_groups: number;
  jira_projects?: number;
  pic_count?: number;
}

interface MigrationStats {
  organizations: number;
  departments: number;
  users: number;
  sla_policies: number;
  errors: Array<{ customer: string; error: string }>;
  skipped: Array<{ customer: string; reason: string }>;
}

// ============================================
// Helper Functions
// ============================================

/**
 * Extract region code from group name
 * Examples: (MB), (MN), (MT), Miền Bắc, etc.
 */
function extractRegion(name: string): string | null {
  const patterns = [
    { regex: /\(MB\)/i, code: 'MB' },
    { regex: /Miền Bắc/i, code: 'MB' },
    { regex: /\(MN\)/i, code: 'MN' },
    { regex: /Miền Nam/i, code: 'MN' },
    { regex: /\(MT\)/i, code: 'MT' },
    { regex: /Miền Trung/i, code: 'MT' },
    { regex: /Bắc Trung Bộ/i, code: 'BTB' },
    { regex: /Nam Trung Bộ/i, code: 'NTB' },
    { regex: /Đông Bắc/i, code: 'ĐB' },
    { regex: /Tây Nguyên/i, code: 'TN' },
  ];

  for (const { regex, code } of patterns) {
    if (regex.test(name)) return code;
  }

  return null;
}

/**
 * Extract function type from group name
 */
function extractFunction(name: string): string {
  const patterns = [
    { keywords: ['Hỗ trợ hệ thống', 'Hỗ Trợ Hệ Thống'], type: 'system_support' },
    { keywords: ['Billing', 'Bảng Kê', 'Xuất hóa đơn'], type: 'billing' },
    { keywords: ['Nhà Vận Tải', 'NVT'], type: 'carrier_support' },
    { keywords: ['Customer portal'], type: 'customer_portal' },
    { keywords: ['Dock'], type: 'dock_scheduling' },
    { keywords: ['AUTO', 'Auto'], type: 'automation' },
    { keywords: ['Report', 'Báo cáo'], type: 'reporting' },
    { keywords: ['API', 'Tích hợp'], type: 'integration' },
    { keywords: ['Phần cứng', 'Infra'], type: 'infrastructure' },
    { keywords: ['KEY USER'], type: 'key_user' },
  ];

  for (const { keywords, type } of patterns) {
    if (keywords.some((kw) => name.includes(kw))) {
      return type;
    }
  }

  return 'general_support';
}

/**
 * Generate email from Vietnamese name
 * Example: "Mỹ Duyên" -> "my.duyen@migrated.temp.com"
 */
function generateEmail(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');

  return `${slug}@migrated.temp.com`;
}

/**
 * Extract clean department name from group name
 * Remove system prefix and customer tags
 */
function extractDeptName(groupName: string): string {
  let cleaned = groupName;

  // Remove system prefix: [STM], [SWM], [TMS-ICD], [SOM]
  cleaned = cleaned.replace(/^\[(STM|SWM|TMS-ICD|SOM)\]\s*/i, '');

  // Remove customer pattern: [CUSTOMER - SLG] or [CUSTOMER-SLG]
  cleaned = cleaned.replace(/\[.*?\s*-\s*SLG\]\s*/gi, '');

  // Trim whitespace
  cleaned = cleaned.trim();

  return cleaned || groupName;
}

/**
 * Create slug from text
 */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 100);
}

// ============================================
// Migration Logic
// ============================================

async function loadPhaseAData(): Promise<ZaloGroup[]> {
  const dataPath = path.join(__dirname, '../data/phase-a-extract.json');

  if (!existsSync(dataPath)) {
    throw new Error(
      `Phase A data not found at: ${dataPath}\n` +
        'Please run: psql $OLD_DATABASE_URL -f scripts/extract-phase-a-data.sql > data/phase-a-extract.json',
    );
  }

  const rawData = readFileSync(dataPath, 'utf-8');
  const parsed = JSON.parse(rawData);

  // Handle different JSON formats
  if (Array.isArray(parsed)) {
    return parsed;
  } else if (parsed.phase_a_data) {
    return parsed.phase_a_data;
  } else {
    throw new Error('Invalid JSON format. Expected array of groups.');
  }
}

async function migratePhaseA(): Promise<MigrationStats> {
  console.log('🚀 Starting Phase A Migration\n');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const stats: MigrationStats = {
    organizations: 0,
    departments: 0,
    users: 0,
    sla_policies: 0,
    errors: [],
    skipped: [],
  };

  // Load data
  console.log('📥 Loading Phase A data...');
  const groups = await loadPhaseAData();
  console.log(`   ✅ Loaded ${groups.length} groups\n`);

  // Group by customer
  const customerMap = new Map<string, ZaloGroup[]>();
  for (const group of groups) {
    const existing = customerMap.get(group.khach_hang) || [];
    existing.push(group);
    customerMap.set(group.khach_hang, existing);
  }

  console.log(`📦 Processing ${customerMap.size} customers...\n`);

  // Migrate each customer
  for (const [customerName, customerGroups] of customerMap) {
    try {
      console.log(`\n${'─'.repeat(50)}`);
      console.log(`📦 ${customerName} (${customerGroups.length} groups)`);
      console.log(`${'─'.repeat(50)}`);

      // Get customer metadata
      const firstGroup = customerGroups[0];
      const systems = [...new Set(customerGroups.map((g) => g.he_thong))];

      // Check if organization already exists
      const existingOrg = await prisma.organization.findUnique({
        where: { slug: firstGroup.customer },
      });

      if (existingOrg) {
        console.log(`   ⚠️  Organization already exists: ${existingOrg.slug}`);
        stats.skipped.push({
          customer: customerName,
          reason: 'Organization already exists',
        });
        continue;
      }

      // Create organization
      const org = await prisma.organization.create({
        data: {
          name: customerName,
          slug: firstGroup.customer,
          groupPattern: `[${customerName}]`,
          settings: {
            jira_project_id: firstGroup.id_jira,
            systems: systems,
            zalo_oa_enabled: true,
            migrated_from: 'phase_a',
            migration_date: new Date().toISOString(),
            original_groups: customerGroups.length,
          },
          subscriptionTier: 'basic',
        },
      });

      console.log(`   ✅ Organization: ${org.name}`);
      console.log(`      Slug: ${org.slug}`);
      console.log(`      Systems: ${systems.join(', ')}`);
      stats.organizations++;

      // Create departments for each group
      console.log(`\n   📁 Creating ${customerGroups.length} departments:`);
      for (const group of customerGroups) {
        const deptName = extractDeptName(group.name);
        const region = extractRegion(group.name);
        const functionType = extractFunction(group.name);

        // Create unique slug
        const baseSlug = slugify(`${functionType}-${region || 'main'}`);
        let slug = baseSlug;
        let counter = 1;

        // Handle duplicate slugs
        while (true) {
          const existing = await prisma.department.findUnique({
            where: {
              organizationId_slug: {
                organizationId: org.id,
                slug: slug,
              },
            },
          });

          if (!existing) break;
          slug = `${baseSlug}-${counter}`;
          counter++;
        }

        const dept = await prisma.department.create({
          data: {
            organizationId: org.id,
            name: deptName,
            slug: slug,
            settings: {
              zalo_group_id: group.group_id,
              zalo_group_link: group.group_link,
              zalo_group_description: group.group_description,
              region: region,
              function: functionType,
              original_name: group.name,
              he_thong: group.he_thong,
            },
          },
        });

        console.log(`      • ${dept.name.substring(0, 50)}${dept.name.length > 50 ? '...' : ''}`);
        stats.departments++;
      }

      // Create admin user from PIC (if exists and unique)
      const pic = customerGroups.find((g) => g.pic_name && g.pic_id_jira);
      if (pic) {
        const email = generateEmail(pic.pic_name!);

        // Check if user with this email already exists
        const existingUser = await prisma.user.findUnique({
          where: { email },
        });

        if (!existingUser) {
          const user = await prisma.user.create({
            data: {
              organizationId: org.id,
              email: email,
              fullName: pic.pic_name,
              role: 'admin',
              settings: {
                jira_user_id: pic.pic_id_jira,
                migrated_from: 'phase_a',
                original_pic: true,
              },
            },
          });

          console.log(`\n   👤 Admin User: ${user.fullName}`);
          console.log(`      Email: ${user.email}`);
          stats.users++;
        } else {
          console.log(`\n   ⚠️  User already exists: ${pic.pic_name}`);
        }
      }

      // Create default SLA policy
      const slaPolicy = await prisma.slaPolicy.create({
        data: {
          organizationId: org.id,
          name: 'Default Policy',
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
            enabled: true,
            timezone: 'Asia/Saigon',
            schedule: {
              monday: { start: '08:00', end: '17:00' },
              tuesday: { start: '08:00', end: '17:00' },
              wednesday: { start: '08:00', end: '17:00' },
              thursday: { start: '08:00', end: '17:00' },
              friday: { start: '08:00', end: '17:00' },
              saturday: null,
              sunday: null,
            },
          },
          autoEscalateBeforeBreach: true,
          escalateBufferMinutes: 30,
        },
      });

      console.log(`\n   ⏱️  SLA Policy: ${slaPolicy.name}`);
      stats.sla_policies++;
    } catch (error: any) {
      const errorMsg = error.message || String(error);
      console.error(`\n   ❌ Error: ${errorMsg}`);
      stats.errors.push({
        customer: customerName,
        error: errorMsg,
      });
    }
  }

  return stats;
}

// ============================================
// Main
// ============================================

async function main() {
  try {
    const stats = await migratePhaseA();

    // Summary
    console.log('\n\n');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📊 Migration Summary');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`Organizations:    ${stats.organizations}`);
    console.log(`Departments:      ${stats.departments}`);
    console.log(`Users:            ${stats.users}`);
    console.log(`SLA Policies:     ${stats.sla_policies}`);
    console.log(`Errors:           ${stats.errors.length}`);
    console.log(`Skipped:          ${stats.skipped.length}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    if (stats.skipped.length > 0) {
      console.log('\n⚠️  Skipped:');
      stats.skipped.forEach(({ customer, reason }) => {
        console.log(`   - ${customer}: ${reason}`);
      });
    }

    if (stats.errors.length > 0) {
      console.log('\n❌ Errors:');
      stats.errors.forEach(({ customer, error }) => {
        console.log(`   - ${customer}: ${error}`);
      });
      process.exit(1);
    }

    console.log('\n✅ Phase A migration completed successfully!');
    console.log('\nNext steps:');
    console.log('  1. Run validation: npm run validate:migration');
    console.log('  2. Check database size');
    console.log('  3. Test RLS policies');
    console.log('');
  } catch (error: any) {
    console.error('\n💥 Migration failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

// Run migration
main();
