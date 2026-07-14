#!/usr/bin/env ts-node
/**
 * Test Jira Integration - Create a test ticket
 *
 * Usage:
 *   1. Copy .env.example to .env
 *   2. Fill in JIRA_* credentials
 *   3. Run: npx ts-node scripts/test-jira-integration.ts
 */

import * as dotenv from 'dotenv';
import * as path from 'path';

// Load environment variables
dotenv.config({ path: path.join(__dirname, '../apps/api/.env') });

interface JiraTicket {
  summary: string;
  description: string;
  priority: 'Highest' | 'High' | 'Medium' | 'Low' | 'Lowest';
  issueType: string;
  labels?: string[];
  customFields?: Record<string, any>;
}

async function createJiraTicket(ticket: JiraTicket): Promise<any> {
  const {
    JIRA_DOMAIN,
    JIRA_EMAIL,
    JIRA_API_TOKEN,
    JIRA_PROJECT_KEY,
    JIRA_ISSUE_TYPE = 'Task',
  } = process.env;

  // Validate configuration
  if (!JIRA_DOMAIN || !JIRA_EMAIL || !JIRA_API_TOKEN || !JIRA_PROJECT_KEY) {
    throw new Error(
      'Missing Jira configuration. Please set JIRA_DOMAIN, JIRA_EMAIL, JIRA_API_TOKEN, and JIRA_PROJECT_KEY in .env',
    );
  }

  console.log('📝 Creating Jira ticket...');
  console.log(`   Domain: ${JIRA_DOMAIN}`);
  console.log(`   Project: ${JIRA_PROJECT_KEY}`);
  console.log(`   Summary: ${ticket.summary}`);

  // Prepare request
  const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
  const url = `${JIRA_DOMAIN}/rest/api/3/issue`;

  const payload = {
    fields: {
      project: {
        key: JIRA_PROJECT_KEY,
      },
      summary: ticket.summary,
      description: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: ticket.description,
              },
            ],
          },
        ],
      },
      issuetype: {
        name: ticket.issueType || JIRA_ISSUE_TYPE,
      },
      priority: {
        name: ticket.priority,
      },
      ...(ticket.labels && ticket.labels.length > 0 && { labels: ticket.labels }),
      ...ticket.customFields,
    },
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Jira API error: ${JSON.stringify(error, null, 2)}`);
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    console.error('❌ Failed to create Jira ticket:', error.message);
    throw error;
  }
}

async function testJiraIntegration() {
  console.log('🚀 Testing Jira Integration\n');

  try {
    // Test ticket data
    const testTicket: JiraTicket = {
      summary: '[TEST] Customer inquiry from chatbot - ' + new Date().toISOString(),
      description: `Test ticket created via chatbot integration at ${new Date().toLocaleString('vi-VN')}

Customer: Test Customer
Issue: Testing Jira integration
Priority: Medium
Time Raised: ${new Date().toISOString()}

This is an automated test ticket. You can safely delete it.`,
      priority: 'Medium',
      issueType: process.env.JIRA_ISSUE_TYPE || 'Task',
      labels: ['chatbot', 'test', 'automated'],
    };

    // Create ticket
    const result = await createJiraTicket(testTicket);

    console.log('\n✅ Ticket created successfully!');
    console.log(`   Key: ${result.key}`);
    console.log(`   ID: ${result.id}`);
    console.log(`   URL: ${process.env.JIRA_DOMAIN}/browse/${result.key}`);
    console.log('\n📊 Full Response:');
    console.log(JSON.stringify(result, null, 2));

    return result;
  } catch (error: any) {
    console.error('\n❌ Test failed:', error.message);
    console.error('\n💡 Troubleshooting:');
    console.error('   1. Check your Jira credentials in .env');
    console.error('   2. Verify project key exists and you have permission');
    console.error('   3. Ensure issue type is valid for your project');
    console.error('   4. Check API token is not expired');
    process.exit(1);
  }
}

// Run test
testJiraIntegration();
