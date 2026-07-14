import { OrchestratorService } from './orchestrator.service';

/** Build an OrchestratorService with fully mocked collaborators. */
function makeService(opts: {
  autoReply: boolean;
  autoReplyInboxes?: string;
  autoReplyGroups?: string;
  zaloGroupId?: string | null;
}) {
  const conv = {
    id: 'conv-db',
    status: 'open',
    priority: null,
    firstMessageAt: new Date('2026-06-01'),
    aiHandledCount: 0,
    aiConfidenceAvg: null,
    contact: {
      name: 'Cust',
      chatwootContactId: 'cc-1',
      customerId: 'cust-1',
      customer: { asmId: 'asm-1' },
    },
  };

  const prisma = {
    chatwootConversation: {
      findUnique: jest.fn().mockResolvedValue(conv),
      update: jest.fn().mockResolvedValue(conv),
    },
    chatwootMessage: {
      findMany: jest.fn().mockResolvedValue([
        { senderType: 'contact', content: 'xin chào', createdAt: new Date('2026-06-01') },
      ]),
    },
  };

  const config = {
    get: (k: string, d?: any) => {
      const map: Record<string, string> = {
        AI_AUTO_REPLY_ENABLED: opts.autoReply ? 'true' : 'false',
        AI_AUTO_REPLY_INBOXES: opts.autoReplyInboxes ?? '',
        AI_AUTO_REPLY_GROUPS: opts.autoReplyGroups ?? '',
        AI_CONFIDENCE_THRESHOLD: '0.70',
        ORCH_CONTEXT_MESSAGES: '15',
      };
      return map[k] ?? d;
    },
  };

  const analyzer = {
    analyzeConversation: jest.fn().mockResolvedValue({
      shouldCreateTicket: true,
      issues: [
        { summary: 'A', description: 'da', priority: 'high', category: 'bug', system: 'COS', customerIssue: 'x' },
        { summary: 'B', description: 'db', priority: 'medium', category: 'support', system: 'STM', customerIssue: 'y' },
      ],
    }),
  };

  const chat = {
    chat: jest.fn().mockResolvedValue({
      reply: 'reply', confidence: 'high', sources: [], shouldCreateTicket: false, performanceMs: 1,
    }),
  };

  const match = {
    resolve: jest.fn().mockImplementation(async (input: any) => {
      if (input.title === 'A') {
        return { action: 'new', problem: null, similarity: 0, matchedBy: null, embedding: [0.1], referenceCodes: ['DO1'] };
      }
      return {
        action: 'append',
        problem: { id: 'p2', ticketId: 'tk2', status: 'open', title: 'B', referenceCodes: [], similarity: 0.9 },
        similarity: 0.9, matchedBy: 'vector', embedding: [0.2], referenceCodes: [],
      };
    }),
  };

  const store = {
    create: jest.fn().mockResolvedValue({ id: 'p1' }),
    linkTicket: jest.fn().mockResolvedValue(undefined),
    recordOccurrence: jest.fn().mockResolvedValue(undefined),
    markReopened: jest.fn().mockResolvedValue(undefined),
  };

  const ticketAgent = {
    createTicket: jest.fn().mockResolvedValue({ ticketId: 't1', jiraIssueKey: 'COS-1' }),
    commentTicket: jest.fn().mockResolvedValue(undefined),
    reopenTicket: jest.fn().mockResolvedValue(undefined),
    markAiReceived: jest.fn().mockResolvedValue(undefined),
  };

  const chatwootApi = {
    sendMessage: jest.fn().mockResolvedValue({}),
    addLabel: jest.fn().mockResolvedValue({}),
  };
  const messageService = { createMessage: jest.fn().mockResolvedValue({}) };

  // Router disabled by default so the 0-issue path exercises the Phase-3 fallback.
  const router = {
    isEnabled: jest.fn().mockReturnValue(false),
    route: jest.fn(),
  };

  const trace = { record: jest.fn(), list: jest.fn(), stats: jest.fn() };
  const contextAgent = {
    build: jest.fn().mockResolvedValue(undefined),
    resolveGroupName: jest.fn().mockResolvedValue(null),
    resolveGroup: jest
      .fn()
      .mockResolvedValue({ groupId: opts.zaloGroupId ?? null, groupName: null }),
  };
  // Non-email inbox by default → email-intake branches are skipped.
  const emailIntake = { isEmailInbox: jest.fn().mockReturnValue(false) };
  const knowledgeGap = { recordMiss: jest.fn().mockResolvedValue(undefined) };

  const service = new OrchestratorService(
    prisma as any, config as any, analyzer as any, chat as any, match as any,
    store as any, ticketAgent as any, chatwootApi as any, messageService as any, router as any,
    trace as any, contextAgent as any, emailIntake as any, knowledgeGap as any,
  );
  return { service, prisma, analyzer, chat, match, store, ticketAgent, chatwootApi, messageService, router, trace, contextAgent, emailIntake, knowledgeGap };
}

const JOB = {
  organizationId: 'org-1',
  conversationId: 'conv-db',
  chatwootConversationId: 42,
  chatwootInboxId: 7,
  messageId: 'm1',
  messageIds: ['m1', 'm2'],
  priority: 3,
};

describe('OrchestratorService.process', () => {
  it('dispatches new -> create+link, append -> comment+recordOccurrence, and sends when auto-reply on', async () => {
    const m = makeService({ autoReply: true });
    const res = await m.service.process(JOB);

    expect(m.ticketAgent.createTicket).toHaveBeenCalledTimes(1); // only the 'new' issue
    expect(m.store.create).toHaveBeenCalledTimes(1);
    expect(m.store.linkTicket).toHaveBeenCalledWith('p1', 't1');

    expect(m.store.recordOccurrence).toHaveBeenCalledWith('p2');
    expect(m.ticketAgent.commentTicket).toHaveBeenCalledWith('tk2', expect.stringContaining('B'));

    expect(m.chat.chat).toHaveBeenCalledTimes(2); // one RAG reply per issue
    expect(m.chatwootApi.sendMessage).toHaveBeenCalledTimes(1);
    expect(m.chatwootApi.addLabel).not.toHaveBeenCalled();
    expect((res as any).action).toBe('replied');
  });

  it('escalates when auto-reply is off: posts the AI draft as a PRIVATE note (not to the customer) and labels needs-agent', async () => {
    const m = makeService({ autoReply: false });
    const res = await m.service.process(JOB);

    // The draft is surfaced as a private note for the human agent — never sent
    // to the customer (no public outgoing message).
    expect(m.chatwootApi.sendMessage).toHaveBeenCalledTimes(1);
    expect(m.chatwootApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ private: true, conversationId: 42 }),
    );
    expect(m.chatwootApi.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ private: false }),
    );
    expect(m.chatwootApi.addLabel).toHaveBeenCalledWith(
      expect.objectContaining({ labels: ['needs-agent'] }),
    );
    expect((res as any).action).toBe('escalated');
  });

  it('on a new issue with Jira off (no ticketId) creates the Problem but does not link a ticket', async () => {
    const m = makeService({ autoReply: false });
    m.ticketAgent.createTicket.mockResolvedValue({ ticketId: null, jiraIssueKey: null });
    m.analyzer.analyzeConversation.mockResolvedValue({
      shouldCreateTicket: true,
      issues: [{ summary: 'A', description: 'da', priority: 'high', category: 'bug', system: 'COS', customerIssue: 'x' }],
    });

    await m.service.process(JOB);

    expect(m.store.create).toHaveBeenCalledTimes(1);
    expect(m.store.linkTicket).not.toHaveBeenCalled();
  });

  it('runs a single fallback chat when no issues are detected and the router is disabled', async () => {
    const m = makeService({ autoReply: false });
    m.analyzer.analyzeConversation.mockResolvedValue({ shouldCreateTicket: false, issues: [] });

    await m.service.process(JOB);

    expect(m.router.route).not.toHaveBeenCalled();
    expect(m.chat.chat).toHaveBeenCalledTimes(1);
    expect(m.ticketAgent.createTicket).not.toHaveBeenCalled();
    expect(m.store.create).not.toHaveBeenCalled();
  });

  it('uses the router on the 0-issue path when enabled; a direct reply is sent (auto-reply on)', async () => {
    const m = makeService({ autoReply: true });
    m.analyzer.analyzeConversation.mockResolvedValue({ shouldCreateTicket: false, issues: [] });
    m.router.isEnabled.mockReturnValue(true);
    m.router.route.mockResolvedValue({ reply: 'Chào bạn!', escalated: false, usedTool: 'smalltalk' });

    await m.service.process(JOB);

    expect(m.router.route).toHaveBeenCalledTimes(1);
    expect(m.chat.chat).not.toHaveBeenCalled(); // router replaces the fallback chat
    expect(m.chatwootApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Chào bạn!' }),
    );
  });

  it('escalates (no send) when the router asks for a human, even with auto-reply on', async () => {
    const m = makeService({ autoReply: true });
    m.analyzer.analyzeConversation.mockResolvedValue({ shouldCreateTicket: false, issues: [] });
    m.router.isEnabled.mockReturnValue(true);
    m.router.route.mockResolvedValue({ reply: '', escalated: true, usedTool: 'escalateToHuman' });

    await m.service.process(JOB);

    expect(m.chatwootApi.sendMessage).not.toHaveBeenCalled();
    expect(m.chatwootApi.addLabel).toHaveBeenCalledWith(
      expect.objectContaining({ labels: ['needs-agent'] }),
    );
  });

  it('records a knowledge gap on deliberate human escalation (relearning-relevant)', async () => {
    const m = makeService({ autoReply: true });
    m.analyzer.analyzeConversation.mockResolvedValue({ shouldCreateTicket: false, issues: [] });
    m.router.isEnabled.mockReturnValue(true);
    m.router.route.mockResolvedValue({ reply: '', escalated: true, usedTool: 'escalateToHuman' });

    await m.service.process(JOB);

    expect(m.knowledgeGap.recordMiss).toHaveBeenCalledTimes(1);
    const traceArg = m.trace.record.mock.calls[0][0];
    expect(traceArg.delivery.reason).toBe('human_requested');
  });

  it('does NOT record a knowledge gap when the router escalated due to infra failure (failed=true)', async () => {
    const m = makeService({ autoReply: true });
    m.analyzer.analyzeConversation.mockResolvedValue({ shouldCreateTicket: false, issues: [] });
    m.router.isEnabled.mockReturnValue(true);
    m.router.route.mockResolvedValue({ reply: '', escalated: true, usedTool: null, failed: true });

    await m.service.process(JOB);

    expect(m.knowledgeGap.recordMiss).not.toHaveBeenCalled();
    const traceArg = m.trace.record.mock.calls[0][0];
    expect(traceArg.delivery.reason).toBe('llm_failure');
    expect(traceArg.delivery.action).toBe('escalated');
  });

  it('does NOT record a knowledge gap when the per-issue RAG reply was degraded (chain dead)', async () => {
    const m = makeService({ autoReply: false });
    m.chat.chat.mockResolvedValue({
      reply: 'Xin lỗi, hệ thống AI tạm thời quá tải...',
      confidence: 'no_match',
      sources: [],
      shouldCreateTicket: false,
      performanceMs: 1,
      degraded: true,
    });

    await m.service.process(JOB);

    expect(m.knowledgeGap.recordMiss).not.toHaveBeenCalled();
    const traceArg = m.trace.record.mock.calls[0][0];
    expect(traceArg.delivery.reason).toBe('llm_failure');
  });

  it('per-inbox pilot: global off + inbox listed in AI_AUTO_REPLY_INBOXES → public reply', async () => {
    const m = makeService({ autoReply: false, autoReplyInboxes: '7,12' }); // JOB inbox = 7
    const res = await m.service.process(JOB);

    expect(m.chatwootApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ private: false }),
    );
    expect((res as any).action).toBe('replied');
    const traceArg = m.trace.record.mock.calls[0][0];
    expect(traceArg.delivery.autoReply).toBe(true); // effective value, not the global flag
  });

  it('per-inbox pilot: inbox NOT listed → still escalates (private note)', async () => {
    const m = makeService({ autoReply: false, autoReplyInboxes: '12,15' });
    const res = await m.service.process(JOB);

    expect(m.chatwootApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ private: true }),
    );
    expect((res as any).action).toBe('escalated');
  });

  it('per-inbox pilot: listed inbox but low confidence → escalates and records a gap', async () => {
    const m = makeService({ autoReply: false, autoReplyInboxes: '7' });
    m.chat.chat.mockResolvedValue({
      reply: 'Tôi không tìm thấy thông tin.',
      confidence: 'no_match',
      sources: [],
      shouldCreateTicket: false,
      performanceMs: 1,
    });
    const res = await m.service.process(JOB);

    expect((res as any).action).toBe('escalated');
    expect(m.knowledgeGap.recordMiss).toHaveBeenCalledTimes(1);
  });

  it('per-inbox pilot: malformed CSV entries are dropped, valid ids still work', async () => {
    const m = makeService({ autoReply: false, autoReplyInboxes: 'abc,,7' });
    const res = await m.service.process(JOB);
    expect((res as any).action).toBe('replied');
  });

  it('per-group pilot: global off + conversation group listed in AI_AUTO_REPLY_GROUPS → public reply', async () => {
    const m = makeService({
      autoReply: false,
      autoReplyGroups: 'grp-test-1,grp-other',
      zaloGroupId: 'grp-test-1',
    });
    const res = await m.service.process(JOB);

    expect(m.chatwootApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ private: false }),
    );
    expect((res as any).action).toBe('replied');
    expect(m.trace.record.mock.calls[0][0].delivery.autoReply).toBe(true);
  });

  it('per-group pilot: conversation from a group NOT listed → still escalates', async () => {
    const m = makeService({
      autoReply: false,
      autoReplyGroups: 'grp-other',
      zaloGroupId: 'grp-test-1',
    });
    const res = await m.service.process(JOB);
    expect((res as any).action).toBe('escalated');
    expect(m.chatwootApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ private: true }),
    );
  });

  it('per-group pilot: conversation with no group resolved → escalates (list does not leak)', async () => {
    const m = makeService({ autoReply: false, autoReplyGroups: 'grp-test-1', zaloGroupId: null });
    const res = await m.service.process(JOB);
    expect((res as any).action).toBe('escalated');
  });

  it('still records a gap for a genuine low-confidence miss (not degraded)', async () => {
    const m = makeService({ autoReply: false });
    m.chat.chat.mockResolvedValue({
      reply: 'Tôi không tìm thấy thông tin.',
      confidence: 'no_match',
      sources: [],
      shouldCreateTicket: false,
      performanceMs: 1,
    });

    await m.service.process(JOB);

    expect(m.knowledgeGap.recordMiss).toHaveBeenCalledTimes(1);
    const traceArg = m.trace.record.mock.calls[0][0];
    expect(traceArg.delivery.reason).toBe('low_confidence');
  });
});
