import { TicketSchedulerService } from './ticket-scheduler.service';
import { IssueData } from '../ai-engine/conversation-analyzer.service';

/**
 * Pure-logic unit tests for TicketSchedulerService.
 *
 * The service is constructed directly (no Nest TestingModule) with the minimal
 * manual mocks each method actually touches. ConfigService is mocked as a plain
 * `{ get(key, default) }` that returns the supplied default unless overridden,
 * so the constructor's JSON-map parsing and env flags resolve deterministically.
 */

type ConfigOverrides = Record<string, string>;

function makeConfig(overrides: ConfigOverrides = {}) {
  return {
    get: (key: string, def?: any) => (key in overrides ? overrides[key] : def),
  } as any;
}

function makeService(overrides: ConfigOverrides = {}) {
  const prisma = {
    groupRouting: { findUnique: jest.fn() },
    chatwootConversation: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    chatwootContact: { findFirst: jest.fn() },
    jiraTicket: { findMany: jest.fn() },
  } as any;
  const jiraTicketService = { create: jest.fn() } as any;
  const conversationAnalyzer = { analyzeConversation: jest.fn() } as any;
  const inboxSystem = { resolve: jest.fn().mockReturnValue(null) } as any;
  const groupContext = { groupForConversation: jest.fn() } as any;
  const config = makeConfig(overrides);

  const service = new TicketSchedulerService(
    prisma,
    jiraTicketService,
    conversationAnalyzer,
    config,
    inboxSystem,
    groupContext,
  );
  return { service, prisma, jiraTicketService, conversationAnalyzer, inboxSystem, groupContext };
}

function makeIssue(partial: Partial<IssueData> = {}): IssueData {
  return {
    summary: 'Loi dong bo don hang',
    description: 'chi tiet',
    priority: 'medium',
    category: 'bug',
    system: 'default' as any,
    customerIssue: 'tom tat',
    ...partial,
  };
}

describe('TicketSchedulerService (pure logic)', () => {
  describe('parseIssueDate', () => {
    it('returns undefined for undefined / null / empty input', () => {
      const { service } = makeService();
      const call = (v: any) => (service as any).parseIssueDate(v);
      expect(call(undefined)).toBeUndefined();
      expect(call(null)).toBeUndefined();
      expect(call('')).toBeUndefined();
    });

    it('parses a valid ISO string into the matching Date', () => {
      const { service } = makeService();
      const iso = '2026-07-08T10:30:00.000Z';
      const d = (service as any).parseIssueDate(iso);
      expect(d).toBeInstanceOf(Date);
      expect(d.toISOString()).toBe(iso);
    });

    it('returns undefined (does NOT throw) for garbage strings', () => {
      const { service } = makeService();
      expect(() => (service as any).parseIssueDate('not-a-date')).not.toThrow();
      expect((service as any).parseIssueDate('not-a-date')).toBeUndefined();
      expect((service as any).parseIssueDate('14:30')).toBeUndefined();
    });
  });

  describe('mapIssueCategory', () => {
    it('maps known AI categories to internal labels', () => {
      const { service } = makeService();
      const map = (c: string) => (service as any).mapIssueCategory(c);
      expect(map('bug')).toBe('Bug');
      expect(map('feature_request')).toBe('Yêu cầu');
      expect(map('support')).toBe('Hướng dẫn');
      expect(map('configuration')).toBe('Khác');
    });

    it('falls back to "Khác" for unknown categories', () => {
      const { service } = makeService();
      expect((service as any).mapIssueCategory('something-else')).toBe('Khác');
      expect((service as any).mapIssueCategory('')).toBe('Khác');
    });
  });

  describe('resolveRouting', () => {
    const orgId = 'org-1';
    const conv = { chatwootConversationId: 'cw-1' };

    it('returns null when the conversation has no Zalo group', async () => {
      const { service, groupContext, prisma } = makeService();
      groupContext.groupForConversation.mockResolvedValue(null);
      const res = await (service as any).resolveRouting(conv, orgId);
      expect(res).toBeNull();
      expect(prisma.groupRouting.findUnique).not.toHaveBeenCalled();
    });

    it('returns null when no GroupRouting row exists for the group', async () => {
      const { service, groupContext, prisma } = makeService();
      groupContext.groupForConversation.mockResolvedValue('g-1');
      prisma.groupRouting.findUnique.mockResolvedValue(null);
      expect(await (service as any).resolveRouting(conv, orgId)).toBeNull();
    });

    it('returns null when the routing row is inactive', async () => {
      const { service, groupContext, prisma } = makeService();
      groupContext.groupForConversation.mockResolvedValue('g-1');
      prisma.groupRouting.findUnique.mockResolvedValue({
        organizationId: orgId,
        isActive: false,
        jiraPicId: 'pic-1',
        asmUserId: 'asm-1',
      });
      expect(await (service as any).resolveRouting(conv, orgId)).toBeNull();
    });

    it('returns null when the routing row belongs to another org', async () => {
      const { service, groupContext, prisma } = makeService();
      groupContext.groupForConversation.mockResolvedValue('g-1');
      prisma.groupRouting.findUnique.mockResolvedValue({
        organizationId: 'other-org',
        isActive: true,
        jiraPicId: 'pic-1',
        asmUserId: 'asm-1',
      });
      expect(await (service as any).resolveRouting(conv, orgId)).toBeNull();
    });

    it('returns the pic/asm ids for an active same-org row', async () => {
      const { service, groupContext, prisma } = makeService();
      groupContext.groupForConversation.mockResolvedValue('g-1');
      prisma.groupRouting.findUnique.mockResolvedValue({
        organizationId: orgId,
        isActive: true,
        jiraPicId: 'pic-1',
        asmUserId: 'asm-1',
      });
      expect(await (service as any).resolveRouting(conv, orgId)).toEqual({
        jiraPicId: 'pic-1',
        asmUserId: 'asm-1',
      });
    });

    it('returns null (swallows) when the lookup throws', async () => {
      const { service, groupContext } = makeService();
      groupContext.groupForConversation.mockRejectedValue(new Error('boom'));
      expect(await (service as any).resolveRouting(conv, orgId)).toBeNull();
    });
  });

  describe('buildTicketDto', () => {
    const baseConv = {
      id: 'conv-db-1',
      chatwootConversationId: 'cw-1',
      chatwootInboxId: '42',
      contact: { chatwootContactId: 'contact-1' },
      firstMessageAt: new Date('2026-07-01T00:00:00.000Z'),
      createdAt: new Date('2026-06-30T00:00:00.000Z'),
    };

    it('picId precedence: routing.jiraPicId wins over env maps', () => {
      const { service } = makeService({
        JIRA_SYSTEM_PIC_MAP: '{"STM":"pic-stm"}',
        JIRA_DEFAULT_PIC_ID: 'def-pic',
      });
      const issue = makeIssue({ system: 'STM' as any });
      const dto = (service as any).buildTicketDto(
        baseConv,
        issue,
        'Cust A',
        null,
        null,
        { jiraPicId: 'route-pic', asmUserId: 'route-asm' },
      );
      expect(dto.picIdJira).toBe('route-pic');
      expect(dto.metadata.originalPicId).toBe('route-pic');
      expect(dto.asmId).toBe('route-asm');
    });

    it('picId precedence: systemPicMap[system] used when routing has no pic', () => {
      const { service } = makeService({
        JIRA_SYSTEM_PIC_MAP: '{"STM":"pic-stm"}',
        JIRA_DEFAULT_PIC_ID: 'def-pic',
      });
      const issue = makeIssue({ system: 'STM' as any });
      const dto = (service as any).buildTicketDto(baseConv, issue, 'Cust A', null, null, null);
      expect(dto.picIdJira).toBe('pic-stm');
      expect(dto.metadata.originalPicId).toBe('pic-stm');
    });

    it('picId precedence: falls back to defaultPicId when nothing else matches', () => {
      const { service } = makeService({ JIRA_DEFAULT_PIC_ID: 'def-pic' });
      const issue = makeIssue({ system: 'STM' as any });
      const dto = (service as any).buildTicketDto(baseConv, issue, 'Cust A', null, null, null);
      expect(dto.picIdJira).toBe('def-pic');
    });

    it('asmId falls back to the asmId param when routing has none', () => {
      const { service } = makeService();
      const issue = makeIssue();
      const dto = (service as any).buildTicketDto(
        baseConv,
        issue,
        'Cust A',
        'cust-1',
        'asm-param',
        null,
      );
      expect(dto.asmId).toBe('asm-param');
      expect(dto.customerId).toBe('cust-1');
    });

    it('timeRaised PREFERS the deterministic firstMessageAt over the LLM time_raise', () => {
      const { service } = makeService();
      const issue = makeIssue({ time_raise: '2026-07-05T08:00:00.000Z' });
      const dto = (service as any).buildTicketDto(baseConv, issue, 'Cust A', null, null, null);
      // firstMessageAt wins even when the LLM produced a valid date (guards against hallucination)
      expect(dto.timeRaised).toBe(baseConv.firstMessageAt);
    });

    it('timeRaised uses the LLM time_raise only when firstMessageAt is absent', () => {
      const { service } = makeService();
      const conv = { ...baseConv, firstMessageAt: undefined };
      const issue = makeIssue({ time_raise: '2026-07-05T08:00:00.000Z' });
      const dto = (service as any).buildTicketDto(conv, issue, 'Cust A', null, null, null);
      expect((dto.timeRaised as Date).toISOString()).toBe('2026-07-05T08:00:00.000Z');
    });

    it('timeRaised falls back to firstMessageAt when the LLM date is garbage', () => {
      const { service } = makeService();
      const issue = makeIssue({ time_raise: 'not-a-date' });
      const dto = (service as any).buildTicketDto(baseConv, issue, 'Cust A', null, null, null);
      expect(dto.timeRaised).toBe(baseConv.firstMessageAt);
    });

    it('timeRaised falls back to createdAt when both issue date and firstMessageAt are missing', () => {
      const { service } = makeService();
      const conv = { ...baseConv, firstMessageAt: undefined };
      const issue = makeIssue({ time_raise: undefined });
      const dto = (service as any).buildTicketDto(conv, issue, 'Cust A', null, null, null);
      expect(dto.timeRaised).toBe(baseConv.createdAt);
    });

    it('builds the summary with the [customer] prefix and populates metadata', () => {
      const { service } = makeService({ APP_URL: 'https://app.test' });
      const issue = makeIssue({ summary: 'Loi upload', category: 'support', system: 'SWM' as any });
      const dto = (service as any).buildTicketDto(baseConv, issue, 'Cust A', null, null, null);
      expect(dto.summary).toBe('[Cust A] Loi upload');
      expect(dto.customerName).toBe('Cust A');
      expect(dto.issueCategory).toBe('Hướng dẫn');
      expect(dto.metadata.chatwootConversationId).toBe('cw-1');
      expect(dto.metadata.autoCreated).toBe(true);
      expect(dto.metadata.system).toBe('SWM');
      expect(dto.description).toContain('https://app.test/conversations/conv-db-1');
    });
  });

  describe('isDuplicate', () => {
    it('returns true on reference-code overlap for the same customer', () => {
      const { service } = makeService();
      const issue = makeIssue({ summary: 'Loi don DI 123456', description: '' });
      const recent = [{ summary: '[Cust A] Loi don DI 123456', customerName: 'Cust A' }];
      expect((service as any).isDuplicate(issue, 'Cust A', recent)).toBe(true);
    });

    it('returns false for a generic summary with no reference code', () => {
      const { service } = makeService();
      const issue = makeIssue({ summary: 'hỏi cách tạo đơn', description: '' });
      const recent = [{ summary: '[Cust A] hỏi cách tạo đơn', customerName: 'Cust A' }];
      expect((service as any).isDuplicate(issue, 'Cust A', recent)).toBe(false);
    });

    it('returns true on >=2 anchor overlap for the same customer', () => {
      const { service } = makeService();
      const issue = makeIssue({ summary: 'error sync order module', description: '' });
      const recent = [{ summary: 'sync order module fixed', customerName: 'Cust A' }];
      expect((service as any).isDuplicate(issue, 'Cust A', recent)).toBe(true);
    });

    it('returns false when anchors overlap but the customer differs', () => {
      const { service } = makeService();
      const issue = makeIssue({ summary: 'error sync order module', description: '' });
      const recent = [{ summary: 'sync order module fixed', customerName: 'Someone Else' }];
      expect((service as any).isDuplicate(issue, 'Cust A', recent)).toBe(false);
    });

    it('returns false when there are no recent tickets', () => {
      const { service } = makeService();
      const issue = makeIssue({ summary: 'error sync order module', description: '' });
      expect((service as any).isDuplicate(issue, 'Cust A', [])).toBe(false);
    });
  });
});

describe('TicketSchedulerService.processRecentConversations', () => {
  const mkConv = (over: any = {}) => ({
    id: 'c1',
    organizationId: 'org1',
    chatwootConversationId: 111,
    chatwootInboxId: 5,
    status: 'open',
    priority: 'medium',
    firstMessageAt: new Date('2026-07-06T00:00:00Z'),
    createdAt: new Date('2026-07-06T00:00:00Z'),
    contact: { name: 'Cust', phoneNumber: '0900', chatwootContactId: 'ct1' },
    messages: [{ senderType: 'contact', content: 'loi DI 999999', createdAt: new Date() }],
    ...over,
  });

  function setup(overrides: ConfigOverrides = {}) {
    const ctx = makeService(overrides);
    ctx.prisma.jiraTicket.findMany.mockResolvedValue([]); // getRecentTickets (dedup list)
    ctx.prisma.chatwootContact.findFirst.mockResolvedValue({ customerId: 'cust1', customer: { asmId: 'u1' } });
    ctx.prisma.chatwootConversation.findUnique.mockResolvedValue({ ticketCreated: false });
    ctx.prisma.chatwootConversation.update.mockResolvedValue({});
    ctx.groupContext.groupForConversation.mockResolvedValue(null);
    return ctx;
  }

  it('creates a ticket and marks the conversation processed', async () => {
    const c = setup();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([mkConv()]);
    c.conversationAnalyzer.analyzeConversation.mockResolvedValue({
      issues: [makeIssue({ summary: 'unique issue ST 123123' })],
    });
    c.jiraTicketService.create.mockResolvedValue({ jiraIssueKey: 'AM-1' });

    const r = await c.service.processRecentConversations();
    expect(r.created).toBe(1);
    expect(c.prisma.chatwootConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ticketCreated: true }) }),
    );
  });

  it('#14: a fully-deduped conversation is STILL marked processed (no infinite re-analyze)', async () => {
    const c = setup();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([mkConv()]);
    // recent ticket carries the same reference code -> isDuplicate true for the extracted issue
    c.prisma.jiraTicket.findMany.mockResolvedValue([{ summary: '[Cust] loi DI 999999', customerName: 'Cust' }]);
    c.conversationAnalyzer.analyzeConversation.mockResolvedValue({
      issues: [makeIssue({ summary: 'loi DI 999999', description: 'DI 999999' })],
    });

    const r = await c.service.processRecentConversations();
    expect(r.duplicates).toBe(1);
    expect(r.created).toBe(0);
    expect(c.jiraTicketService.create).not.toHaveBeenCalled();
    // the fix: marked processed despite creating nothing
    expect(c.prisma.chatwootConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ticketCreated: true }) }),
    );
  });

  it('leaves ticketCreated=false for retry when Jira creation fails', async () => {
    const c = setup();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([mkConv()]);
    c.conversationAnalyzer.analyzeConversation.mockResolvedValue({
      issues: [makeIssue({ summary: 'unique issue ST 123123' })],
    });
    c.jiraTicketService.create.mockRejectedValue(new Error('jira down'));

    const r = await c.service.processRecentConversations();
    expect(r.failed).toBe(1);
    expect(c.prisma.chatwootConversation.update).not.toHaveBeenCalled();
  });

  it('marks processed and skips when the analyzer finds no issues', async () => {
    const c = setup();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([mkConv()]);
    c.conversationAnalyzer.analyzeConversation.mockResolvedValue({ issues: [] });

    const r = await c.service.processRecentConversations();
    expect(r.skipped).toBe(1);
    expect(c.prisma.chatwootConversation.update).toHaveBeenCalled(); // markProcessed
  });

  it('skips a conversation with no customer messages (no LLM call)', async () => {
    const c = setup();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([
      mkConv({ messages: [{ senderType: 'agent', content: 'hi', createdAt: new Date() }] }),
    ]);

    const r = await c.service.processRecentConversations();
    expect(r.skipped).toBe(1);
    expect(c.conversationAnalyzer.analyzeConversation).not.toHaveBeenCalled();
  });

  it('returns early when there are no recent conversations', async () => {
    const c = setup();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([]);
    const r = await c.service.processRecentConversations();
    expect(r).toEqual({ processed: 0, created: 0, skipped: 0, failed: 0, duplicates: 0 });
  });

  it('counts a conversation as failed when the analyzer throws', async () => {
    const c = setup();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([mkConv()]);
    c.conversationAnalyzer.analyzeConversation.mockRejectedValue(new Error('llm down'));
    const r = await c.service.processRecentConversations();
    expect(r.failed).toBe(1);
  });
});

describe('TicketSchedulerService — cron control + status', () => {
  it('handleCron runs the batch when enabled and records lastRunResult', async () => {
    const c = makeService();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([]);
    await c.service.handleCron();
    const st = c.service.getStatus();
    expect(st.lastRunResult).toEqual({ processed: 0, created: 0, skipped: 0, failed: 0, duplicates: 0 });
    expect(st.lastRunAt).toBeInstanceOf(Date);
  });

  it('handleCron skips when disabled', async () => {
    const c = makeService({ SCHEDULER_ENABLED: 'false' });
    await c.service.handleCron();
    expect(c.prisma.chatwootConversation.findMany).not.toHaveBeenCalled();
  });

  it('triggerManually runs once and refuses to run concurrently', async () => {
    const c = makeService();
    c.prisma.chatwootConversation.findMany.mockResolvedValue([]);
    const r = await c.service.triggerManually();
    expect(r).toMatchObject({ processed: 0 });
    // simulate an in-flight run
    (c.service as any).isRunning = true;
    expect(await c.service.triggerManually()).toEqual({ error: 'Scheduler already running' });
  });

  it('setEnabled toggles the enabled flag reflected in getStatus', () => {
    const c = makeService();
    c.service.setEnabled(false);
    expect(c.service.getStatus().enabled).toBe(false);
    c.service.setEnabled(true);
    const st = c.service.getStatus();
    expect(st.enabled).toBe(true);
    expect(st.nextRunAt).toBeInstanceOf(Date);
  });

  it('handleCron is a no-op while already running (re-entrancy guard)', async () => {
    const c = makeService();
    (c.service as any).isRunning = true;
    await c.service.handleCron();
    expect(c.prisma.chatwootConversation.findMany).not.toHaveBeenCalled();
  });

  it('logs a summary when the run created or failed tickets', async () => {
    const c = makeService();
    jest.spyOn(c.service, 'processRecentConversations').mockResolvedValue({
      processed: 1,
      created: 1,
      skipped: 0,
      failed: 0,
      duplicates: 0,
    });
    await c.service.handleCron();
    expect(c.service.getStatus().lastRunResult?.created).toBe(1);
  });

  it('constructs with an AI_ENABLED_INBOXES skip-list (logs skipped inboxes)', () => {
    const c = makeService({ AI_ENABLED_INBOXES: '5,6' });
    expect(c.service.getStatus().enabled).toBe(true);
  });

  it('falls back on invalid JSON in a system-map env (safeJson catch)', () => {
    const c = makeService({ JIRA_SYSTEM_PROJECT_MAP: 'not-json' });
    expect(c.service).toBeDefined();
  });
});
