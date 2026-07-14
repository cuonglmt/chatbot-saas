import OpenAI from 'openai';
import axios from 'axios';
import * as dotenv from 'dotenv';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const prisma = new PrismaClient();
const llmKey = process.env.LLM_API_KEY || '';
const jiraDomain = process.env.JIRA_DOMAIN || '';
const jiraEmail = process.env.JIRA_EMAIL || '';
const jiraToken = process.env.JIRA_API_TOKEN || '';
const jiraAuth = Buffer.from(`${jiraEmail}:${jiraToken}`).toString('base64');
const jiraHeaders = {
  Authorization: `Basic ${jiraAuth}`,
  'Content-Type': 'application/json',
  Accept: 'application/json',
};

// Test conversations - mix of should/should not create tickets
const testConversations = [
  {
    customerName: 'Nguyen Van Minh',
    phone: '0901234567',
    status: 'open',
    priority: 'high',
    messages: [
      {
        type: 'contact',
        content: 'Xin chao, he thong Helix cua chung toi bi loi tu sang nay',
        minutes: 0,
      },
      { type: 'agent', content: 'Chao anh Minh, anh mo ta cu the loi nhu the nao a?', minutes: 2 },
      {
        type: 'contact',
        content:
          'Trang dashboard khong load duoc du lieu, bao loi 500 Internal Server Error. Team 10 nguoi khong ai dung duoc.',
        minutes: 5,
      },
      { type: 'contact', content: 'Day la loi nghiem trong, anh ho tro gap giup nhe!', minutes: 6 },
    ],
  },
  {
    customerName: 'Tran Thi Lan',
    phone: '0912345678',
    status: 'resolved',
    priority: null,
    messages: [
      {
        type: 'contact',
        content: 'Cam on team da ho tro nhanh chong. Moi thu da hoat dong binh thuong roi.',
        minutes: 0,
      },
      { type: 'agent', content: 'Da cam on chi. Chuc chi cuoi tuan vui ve!', minutes: 1 },
    ],
  },
  {
    customerName: 'Le Hoang Nam',
    phone: '0923456789',
    status: 'open',
    priority: 'medium',
    messages: [
      {
        type: 'contact',
        content: 'Toi can yeu cau them tinh nang export du lieu khach hang ra file CSV',
        minutes: 0,
      },
      { type: 'agent', content: 'Da nhan, anh can export nhung truong du lieu nao a?', minutes: 3 },
      {
        type: 'contact',
        content:
          'Can export: ma khach hang, ten, so dien thoai, email, lich su mua hang 3 thang gan nhat. Dinh dang CSV hoac Excel deu duoc.',
        minutes: 7,
      },
    ],
  },
  {
    customerName: 'Pham Duc',
    phone: '0934567890',
    status: 'open',
    priority: null,
    messages: [{ type: 'contact', content: 'Hello', minutes: 0 }],
  },
  {
    customerName: 'Vo Thi Huong',
    phone: '0945678901',
    status: 'open',
    priority: 'high',
    messages: [
      {
        type: 'contact',
        content: 'Chung toi can cau hinh webhook de tich hop voi he thong ERP noi bo',
        minutes: 0,
      },
      {
        type: 'agent',
        content: 'Chao chi Huong, chi can tich hop nhung endpoint nao a?',
        minutes: 5,
      },
      {
        type: 'contact',
        content:
          'Can webhook cho: tao don hang moi, cap nhat trang thai don, va thong bao khi don hang hoan thanh. API dau ra can format JSON theo chuan cua he thong ERP FPT.',
        minutes: 10,
      },
    ],
  },
];

async function run() {
  console.log('========================================');
  console.log(' FULL PIPELINE TEST');
  console.log(' Chatwoot -> DB -> LLM -> Jira');
  console.log('========================================\n');

  // Step 1: Verify connections
  console.log('--- Step 1: Verify connections ---');

  // Groq
  const groq = new OpenAI({ apiKey: llmKey });
  console.log('  Groq API: OK');

  // Jira
  const me = await axios.get(`${jiraDomain}/rest/api/3/myself`, { headers: jiraHeaders });
  const myAccountId = me.data.accountId;
  console.log(`  Jira: ${me.data.displayName} (${myAccountId})`);

  // DB
  await prisma.$connect();
  console.log('  Database: connected\n');

  // Step 2: Create test org + contacts + conversations
  console.log('--- Step 2: Seed test data ---');

  // Create org
  let org = await prisma.organization.findFirst({ where: { slug: 'test-pipeline' } });
  if (!org) {
    org = await prisma.organization.create({
      data: {
        name: 'Test Pipeline Org',
        slug: 'test-pipeline',
        jiraConfig: { enabled: true },
      },
    });
    console.log(`  Created org: ${org.id}`);
  } else {
    console.log(`  Using existing org: ${org.id}`);
  }

  // Reset old test data
  await prisma.chatwootMessage.deleteMany({
    where: { conversation: { organizationId: org.id } },
  });
  await prisma.chatwootConversation.deleteMany({ where: { organizationId: org.id } });
  await prisma.chatwootContact.deleteMany({ where: { organizationId: org.id } });
  console.log('  Cleaned old test data');

  // Create contacts + conversations + messages
  const createdConvs: any[] = [];

  for (let i = 0; i < testConversations.length; i++) {
    const tc = testConversations[i];

    const contact = await prisma.chatwootContact.create({
      data: {
        organizationId: org.id,
        chatwootContactId: `test-contact-${i}`,
        chatwootInboxId: 'test-inbox-1',
        name: tc.customerName,
        phoneNumber: tc.phone,
      },
    });

    const now = new Date();
    const conv = await prisma.chatwootConversation.create({
      data: {
        organizationId: org.id,
        contactId: contact.id,
        chatwootConversationId: `test-conv-${Date.now()}-${i}`,
        chatwootInboxId: 'test-inbox-1',
        chatwootAccountId: 'test-account-1',
        status: tc.status,
        priority: tc.priority,
        firstMessageAt: new Date(now.getTime() - 30 * 60000),
        lastMessageAt: now,
        ticketCreated: false,
      },
    });

    // Create messages
    for (const msg of tc.messages) {
      await prisma.chatwootMessage.create({
        data: {
          conversationId: conv.id,
          chatwootMessageId: `test-msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          content: msg.content,
          messageType: msg.type === 'contact' ? 'incoming' : 'outgoing',
          senderType: msg.type,
          senderName: msg.type === 'contact' ? tc.customerName : 'Agent',
          createdAt: new Date(now.getTime() - (30 - msg.minutes) * 60000),
        },
      });
    }

    createdConvs.push({ conv, contact, tc });
    console.log(`  [${i + 1}] ${tc.customerName} (${tc.status}) - ${tc.messages.length} msgs`);
  }

  console.log(`  Total: ${createdConvs.length} conversations seeded\n`);

  // Step 3: Run LLM analysis on each conversation
  console.log('--- Step 3: LLM Analysis (Groq) ---');

  const analysisResults: any[] = [];

  for (const { conv, tc } of createdConvs) {
    const messages = await prisma.chatwootMessage.findMany({
      where: { conversationId: conv.id },
      orderBy: { createdAt: 'asc' },
    });

    const messageHistory = messages.map((m) => `[${m.senderType}] ${m.content}`).join('\n');

    const prompt = `You are a customer support ticket analyzer. Analyze the following conversation and determine if a Jira support ticket should be created.

Rules for creating a ticket:
- Customer reports a bug, error, or system issue -> CREATE ticket
- Customer requests a new feature or change -> CREATE ticket
- Customer asks for help with configuration/setup -> CREATE ticket
- Customer has a complaint or escalation -> CREATE ticket
- Customer is just greeting or saying thanks -> DO NOT create ticket
- Conversation is just small talk or general questions -> DO NOT create ticket
- Agent already resolved the issue -> DO NOT create ticket (unless it's a recurring issue)

Conversation:
Customer: ${tc.customerName}
Status: ${tc.status}
Messages:
${messageHistory}

Respond in EXACTLY this JSON format (no markdown, no code blocks):
{
  "shouldCreateTicket": true/false,
  "reason": "brief reason in Vietnamese",
  "ticketData": {
    "summary": "concise ticket title in Vietnamese (max 100 chars)",
    "description": "detailed description in Vietnamese",
    "priority": "urgent|high|medium|low",
    "category": "bug|feature_request|support|configuration|complaint",
    "customerIssue": "one-line summary of customer's issue in Vietnamese"
  }
}

If shouldCreateTicket is false, set ticketData to null.`;

    try {
      const start = Date.now();
      const response = await groq.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: 'llama-3.3-70b-versatile',
        temperature: 0.1,
        max_tokens: 1024,
      });

      const text = response.choices[0]?.message?.content || '';
      const cleaned = text
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);
      const latency = Date.now() - start;

      analysisResults.push({ conv, tc, analysis: parsed, latency });

      const icon = parsed.shouldCreateTicket ? '  -> CREATE' : '  -> SKIP';
      console.log(`  [${tc.customerName}] ${icon} (${latency}ms) - ${parsed.reason}`);
    } catch (error: any) {
      console.error(`  [${tc.customerName}] ERROR: ${error.message}`);
      analysisResults.push({ conv, tc, analysis: null });
    }
  }

  // Step 4: Create Jira tickets for approved conversations
  console.log('\n--- Step 4: Create Jira Tickets ---');

  const ticketsToCreate = analysisResults.filter((r) => r.analysis?.shouldCreateTicket);

  console.log(`  ${ticketsToCreate.length} tickets to create\n`);

  const createdTickets: any[] = [];

  for (const { conv, tc, analysis } of ticketsToCreate) {
    const td = analysis.ticketData;

    const priorityMap: Record<string, string> = {
      urgent: '1',
      high: '2',
      medium: '3',
      low: '4',
    };

    const payload = {
      fields: {
        project: { key: 'AAM' },
        issuetype: { name: 'Task' },
        summary: `[Test Pipeline] [${tc.customerName}] ${td.summary}`.substring(0, 255),
        description: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: [
                    `Customer: ${tc.customerName}`,
                    `Category: ${td.category}`,
                    `AI Analysis: ${analysis.reason}`,
                    `Issue: ${td.customerIssue}`,
                    '',
                    td.description,
                    '',
                    '--- Auto-created by AI Pipeline Test ---',
                  ].join('\n'),
                },
              ],
            },
          ],
        },
        priority: { id: priorityMap[td.priority] || '3' },
        assignee: { id: myAccountId },
        labels: ['test', 'ai-pipeline', 'auto-scheduler', td.category],
        // AAM requires dates
        customfield_10823: new Date().toISOString().split('T')[0],
        duedate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      },
    };

    try {
      const response = await axios.post(`${jiraDomain}/rest/api/3/issue`, payload, {
        headers: jiraHeaders,
      });

      createdTickets.push({
        key: response.data.key,
        customer: tc.customerName,
        summary: td.summary,
        priority: td.priority,
        category: td.category,
      });

      // Update DB
      await prisma.chatwootConversation.update({
        where: { id: conv.id },
        data: {
          ticketCreated: true,
          ticketCreatedAt: new Date(),
          jiraIssueKey: response.data.key,
        },
      });

      console.log(`  ${response.data.key} | ${tc.customerName} | ${td.summary}`);
      console.log(`    Priority: ${td.priority} | Category: ${td.category}`);
      console.log(`    Labels: test, ai-pipeline, auto-scheduler, ${td.category}\n`);

      await new Promise((r) => setTimeout(r, 500));
    } catch (error: any) {
      console.error(
        `  FAILED [${tc.customerName}]: ${error.response?.data?.errors ? JSON.stringify(error.response.data.errors) : error.message}`,
      );
    }
  }

  // Mark skipped conversations
  const skipped = analysisResults.filter((r) => !r.analysis?.shouldCreateTicket);
  for (const { conv } of skipped) {
    await prisma.chatwootConversation.update({
      where: { id: conv.id },
      data: { ticketCreated: true, ticketCreatedAt: new Date() },
    });
  }

  // Summary
  console.log('\n' + '='.repeat(60));
  console.log(' PIPELINE TEST RESULTS');
  console.log('='.repeat(60));
  console.log(`  Conversations processed: ${testConversations.length}`);
  console.log(`  LLM approved for tickets: ${ticketsToCreate.length}`);
  console.log(`  LLM rejected (no ticket): ${testConversations.length - ticketsToCreate.length}`);
  console.log(`  Jira tickets created: ${createdTickets.length}`);

  if (createdTickets.length > 0) {
    console.log('\n  Created tickets:');
    createdTickets.forEach((t, i) => {
      console.log(`    ${i + 1}. ${t.key} - [${t.category}] ${t.customer}: ${t.summary}`);
    });
    console.log(`\n  View: https://gosmartlog.atlassian.net/jira/core/projects/AAM/list`);
  }

  console.log('\n' + '='.repeat(60));

  await prisma.$disconnect();
}

run().catch((err) => {
  console.error('Pipeline error:', err);
  prisma.$disconnect();
  process.exit(1);
});
