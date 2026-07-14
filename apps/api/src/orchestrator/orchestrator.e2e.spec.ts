/**
 * Orchestrator E2E demonstration — runs the REAL tier-1 pipeline against a real
 * Postgres + real ProblemMatch/Problem store (deterministic stub embeddings),
 * with the LLM-dependent agents (Segmentation/Response/Router) and Jira stubbed
 * so each agent's input→output is printed. Guarded behind ORCH_E2E so it does
 * not run in the normal suite.
 *
 *   ORCH_E2E=1 DATABASE_URL=postgres://... npx jest orchestrator.e2e.spec.ts
 */
import { PrismaClient } from '@prisma/client';
import { OrchestratorService } from './services/orchestrator.service';
import { ProblemStoreService } from '@/modules/problems/services/problem-store.service';
import { ProblemMatchService } from '@/modules/problems/services/problem-match.service';

const RUN = !!process.env.ORCH_E2E;
const d = RUN ? describe : describe.skip;

const ORG = '11111111-1111-1111-1111-111111111111';
const CUST = '22222222-2222-2222-2222-222222222222';

// Deterministic 1024-d "embeddings": anything about sync/DO12345 → vec(0),
// everything else → vec(1). So the new issue1 collides with the seeded closed
// problem (→ reopen) and issue2 is unique (→ new).
const vec = (i: number) => {
  const v = new Array(1024).fill(0);
  v[i] = 1;
  return v;
};
const vectorFor = (t: string) => (/sync|do12345/i.test(t) ? vec(0) : vec(1));

const log = (...a: any[]) => console.log(...a);

d('Orchestrator E2E (real DB + ProblemMatch, stubbed LLM agents)', () => {
  const prisma = new PrismaClient();
  const config = {
    get: (k: string, dft?: any) =>
      (({
        AI_AUTO_REPLY_ENABLED: 'true',
        AI_CONFIDENCE_THRESHOLD: '0.70',
        ORCH_CONTEXT_MESSAGES: '15',
        PROBLEM_DEDUP_DAYS: '21',
        PROBLEM_SIM_HIGH: '0.85',
        PROBLEM_SIM_LOW: '0.70',
        PROBLEM_MATCH_TOPK: '5',
      } as Record<string, string>)[k] ?? dft),
  };
  const embedding = {
    generateEmbedding: async (text: string) => ({
      embedding: vectorFor(text),
      tokenCount: 0,
      taskType: 'SEMANTIC_SIMILARITY',
    }),
  };
  const store = new ProblemStoreService(prisma as any);
  const matchReal = new ProblemMatchService(config as any, store, embedding as any);

  let convId = '';

  beforeAll(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE problems, chatwoot_messages, chatwoot_conversations, chatwoot_contacts, jira_tickets RESTART IDENTITY CASCADE',
    );
    await prisma.organization.upsert({ where: { id: ORG }, update: {}, create: { id: ORG, name: 'E2E', slug: 'e2e-orch' } });
    await prisma.customer.upsert({ where: { id: CUST }, update: {}, create: { id: CUST, organizationId: ORG, name: 'KH A', code: 'kha' } });
    const contact = await prisma.chatwootContact.create({
      data: { organizationId: ORG, chatwootContactId: 'cc1', chatwootInboxId: '777', externalId: 'zalo_1', name: 'KH A', customerId: CUST },
    });
    const conv = await prisma.chatwootConversation.create({
      data: { organizationId: ORG, contactId: contact.id, chatwootConversationId: '9001', chatwootInboxId: '777', chatwootAccountId: '1', status: 'open', firstMessageAt: new Date() },
    });
    convId = conv.id;
    await prisma.chatwootMessage.createMany({
      data: [
        { conversationId: conv.id, chatwootMessageId: 'm1', content: 'Đơn DO12345 bị lỗi sync', messageType: 'incoming', senderType: 'contact' },
        { conversationId: conv.id, chatwootMessageId: 'm2', content: 'cho hỏi cách tạo booking nữa', messageType: 'incoming', senderType: 'contact' },
      ],
    });
    // Pre-existing CLOSED problem + its closed ticket (same vector as issue1).
    const oldTicket = await prisma.jiraTicket.create({
      data: { organizationId: ORG, jiraIssueKey: 'STM-OLD', customerName: 'KH A', customerIdJira: 'cc1', summary: 'old sync', priority: 'Medium', issueType: 'Task', picIdJira: 'x', timeRaised: new Date(), status: 'closed' },
    });
    const p = await store.create(
      { organizationId: ORG, customerId: CUST, conversationId: conv.id, title: 'Đơn DO12345 lỗi sync (cũ)', description: 'sync cũ', referenceCodes: ['DO12345'] },
      vectorFor('sync do12345'),
    );
    await store.setStatus(p.id, 'closed');
    await store.linkTicket(p.id, oldTicket.id);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('runs the full pipeline and prints each agent output', async () => {
    const issues = [
      { summary: 'Đơn DO12345 lỗi sync', description: 'sync failed', priority: 'high', category: 'bug', system: 'STM', customerIssue: 'sync', issueSubCategory: 'Sync' },
      { summary: 'Hỏi cách tạo booking', description: 'tạo booking thế nào', priority: 'medium', category: 'support', system: 'COS', customerIssue: 'howto' },
    ];

    // [1] SEGMENTATION (stub)
    const analyzer = {
      analyzeConversation: async (input: any) => {
        log('\n========== [1] SEGMENTATION AGENT ==========');
        log('  input messages:', input.messages.map((m: any) => m.content));
        log('  → extracted issues:', issues.map((i) => i.summary));
        return { shouldCreateTicket: true, issues };
      },
    };

    // [2] PROBLEM-MATCH (REAL, wrapped to log)
    const match = {
      resolve: async (i: any) => {
        const r = await matchReal.resolve(i);
        log('\n---------- [2] PROBLEM-MATCH AGENT ----------');
        log(`  issue: "${i.title}"  refs=${JSON.stringify(r.referenceCodes)}`);
        log(`  → action=${r.action}  matchedBy=${r.matchedBy}  similarity=${(r.similarity || 0).toFixed(3)}`);
        return r;
      },
    };

    // [3] TICKET-AGENT (stub; creates real ticket rows so linkTicket FK holds)
    const ticketAgent = {
      isJiraConfigured: () => true,
      createTicket: async (ctx: any, issue: any) => {
        const t = await prisma.jiraTicket.create({
          data: { organizationId: ORG, jiraIssueKey: `NEW-${issue.system}`, customerName: ctx.customerName, customerIdJira: ctx.contactChatwootId || 'x', summary: issue.summary.slice(0, 200), priority: 'Medium', issueType: 'Task', picIdJira: 'x', timeRaised: new Date(), status: 'open' },
        });
        log(`  [3] TICKET-AGENT create → ${t.jiraIssueKey}`);
        return { ticketId: t.id, jiraIssueKey: t.jiraIssueKey };
      },
      reopenTicket: async (_org: string, id: string, note: string) => log(`  [3] TICKET-AGENT reopen ticket ${id.slice(0, 8)} :: ${note}`),
      commentTicket: async (id: string, c: string) => log(`  [3] TICKET-AGENT comment ${id.slice(0, 8)} :: ${c}`),
      markAiReceived: async (id: string) => log(`  [3] TICKET-AGENT markAiReceived ${id.slice(0, 8)}`),
    };

    // [4] RESPONSE / RAG (stub)
    const chat = {
      chat: async (_org: string, req: any) => {
        const reply = `Phản hồi RAG cho: "${req.message.split('\n')[0]}"`;
        log(`  [4] RESPONSE(RAG) → "${reply}" (confidence=high)`);
        return { reply, confidence: 'high', sources: [], shouldCreateTicket: false, performanceMs: 1 };
      },
    };

    const chatwootApi = {
      sendMessage: async (p: any) => {
        log('\n========== [5] DELIVER → SEND ==========');
        log(`  to chatwoot conv ${p.conversationId}:\n  ${p.content.replace(/\n/g, '\n  ')}`);
        return {};
      },
      addLabel: async (p: any) => log(`\n[5] DELIVER → ESCALATE labels=${JSON.stringify(p.labels)}`),
    };
    const messageService = { createMessage: async () => ({}) };
    const router = { isEnabled: () => false, route: async () => ({ reply: '', escalated: true, usedTool: null }) };
    const trace = { record: () => {}, list: () => [], stats: () => ({}) };
    const contextAgent = {
      build: async () => undefined,
      resolveGroupName: async () => null,
      resolveGroup: async () => ({ groupId: null, groupName: null }),
    };
    // Inbox 777 is not an email inbox → email-intake branches are skipped in this e2e.
    const emailIntake = { isEmailInbox: () => false };
    const knowledgeGap = { recordMiss: async () => undefined };

    const orch = new OrchestratorService(
      prisma as any, config as any, analyzer as any, chat as any, match as any,
      store as any, ticketAgent as any, chatwootApi as any, messageService as any, router as any,
      trace as any, contextAgent as any, emailIntake as any, knowledgeGap as any,
    );

    const msgs = await prisma.chatwootMessage.findMany({ where: { conversationId: convId }, orderBy: { createdAt: 'asc' } });
    const res: any = await orch.process({
      organizationId: ORG, conversationId: convId, chatwootConversationId: 9001, chatwootInboxId: 777,
      messageId: msgs[msgs.length - 1].id, messageIds: msgs.map((m) => m.id), priority: 3,
    } as any);

    log('\n========== [RESULT] ==========', JSON.stringify(res));
    const problems = await prisma.problem.findMany({ where: { organizationId: ORG }, orderBy: { createdAt: 'asc' } });
    log('\n========== [PROBLEM STORE] ==========');
    problems.forEach((p) => log(`  - "${p.title}"  status=${p.status}  occ=${p.occurrenceCount}  reopen=${p.reopenCount}  ticket=${p.ticketId ? 'linked' : 'none'}`));

    expect(res.success).toBe(true);
    // issue1 reopened the seeded problem; issue2 created a new problem (2 total).
    expect(problems.length).toBe(2);
    expect(problems.some((p) => p.status === 'reopened')).toBe(true);
  });
});
