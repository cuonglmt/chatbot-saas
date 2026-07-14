#!/usr/bin/env ts-node
/**
 * Extract Phase A data from Supabase REST API
 * Fetches top 20 customers by group count
 */

import { writeFileSync } from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: path.join(__dirname, '../.env') });

const SUPABASE_URL = process.env.SUPABASE_OLD_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_OLD_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('❌ Missing required environment variables:');
  console.error('   - SUPABASE_OLD_URL');
  console.error('   - SUPABASE_OLD_SERVICE_ROLE_KEY');
  console.error('\nPlease add them to your .env file');
  process.exit(1);
}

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
}

async function fetchAllGroups(): Promise<ZaloGroup[]> {
  const url = `${SUPABASE_URL}/rest/v1/ten_group_zalo_oa?select=*&status=eq.enabled&order=khach_hang`;

  const response = await fetch(url, {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch: ${response.statusText}`);
  }

  return response.json();
}

async function main() {
  console.log('📥 Extracting Phase A data from Supabase...\n');

  // Fetch all enabled groups
  console.log('Fetching all enabled groups...');
  const allGroups = await fetchAllGroups();
  console.log(`✅ Fetched ${allGroups.length} groups\n`);

  // Filter valid groups (has customer name)
  const validGroups = allGroups.filter((g) => g.khach_hang && g.customer);
  console.log(`Filtered to ${validGroups.length} valid groups (with customer info)\n`);

  // Group by customer and count
  const customerMap = new Map<string, ZaloGroup[]>();
  for (const group of validGroups) {
    const existing = customerMap.get(group.khach_hang) || [];
    existing.push(group);
    customerMap.set(group.khach_hang, existing);
  }

  // Sort customers by group count
  const sortedCustomers = Array.from(customerMap.entries()).sort(
    (a, b) => b[1].length - a[1].length,
  );

  console.log('📊 Customer Statistics:\n');
  console.log('Rank | Customer                | Groups');
  console.log('-----|-------------------------|--------');
  sortedCustomers.slice(0, 30).forEach(([customer, groups], idx) => {
    const rank = String(idx + 1).padStart(4, ' ');
    const name = customer.padEnd(23, ' ');
    const count = String(groups.length).padStart(6, ' ');
    console.log(`${rank} | ${name} | ${count}`);
  });
  console.log('');

  // Get top 20 customers
  const top20Customers = sortedCustomers.slice(0, 20);
  const phase_a_groups: ZaloGroup[] = [];

  for (const [customerName, groups] of top20Customers) {
    phase_a_groups.push(...groups);
  }

  // Add metadata to each group
  const enrichedGroups = phase_a_groups.map((group) => {
    const customerGroups = customerMap.get(group.khach_hang) || [];
    const uniqueJiraProjects = new Set(
      customerGroups.filter((g) => g.id_jira).map((g) => g.id_jira),
    ).size;
    const uniquePics = new Set(
      customerGroups.filter((g) => g.pic_id_jira).map((g) => g.pic_id_jira),
    ).size;

    return {
      ...group,
      customer_total_groups: customerGroups.length,
      jira_projects: uniqueJiraProjects,
      pic_count: uniquePics,
    };
  });

  // Save to file
  const outputPath = path.join(__dirname, '../data/phase-a-extract.json');
  writeFileSync(outputPath, JSON.stringify(enrichedGroups, null, 2));

  console.log('\n📦 Phase A Selection Summary:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`Top Customers:    ${top20Customers.length}`);
  console.log(`Total Groups:     ${phase_a_groups.length}`);
  console.log(
    `Coverage:         ${((phase_a_groups.length / validGroups.length) * 100).toFixed(1)}% of all groups`,
  );
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  console.log('✅ Data saved to:', outputPath);
  console.log('\nNext steps:');
  console.log('  1. Review extracted data: cat data/phase-a-extract.json | jq');
  console.log('  2. Run migration: npm run migrate:phase-a');
  console.log('  3. Validate: npm run validate:migration');
  console.log('');
}

main().catch((error) => {
  console.error('❌ Extraction failed:', error.message);
  process.exit(1);
});
