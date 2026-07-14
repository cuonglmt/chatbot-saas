import { TicketAgentService } from './ticket-agent.service';

/**
 * Covers the SLA-relevant TicketAgent logic:
 *  - markAiReceived: stamps real reply time + clears pendingAt, stamps once, no-op when Jira off
 *  - resolveRouting: GroupRouting lookup guards (no group / inactive / wrong org)
 *  - buildDto (via createTicket): PIC precedence GroupRouting > systemPicMap > default; originalPicId
 *  - parseIssueDate: guards Invalid Date from LLM strings
 */
function makeSvc(env: Record<string, string> = {}) {
  const config = { get: (k: string, d?: any) => (k in env ? env[k] : d) } as any;
  const prisma = {
    jiraTicket: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    groupRouting: { findUnique: jest.fn() },
  } as any;
  const jiraTicketService = {
    create: jest.fn().mockResolvedValue({ id: 'db1', jiraIssueKey: 'AM-1' }),
    update: jest.fn(),
  } as any;
  const jiraApi = { updateTimeFields: jest.fn().mockResolvedValue(undefined), addComment: jest.fn() } as any;
  const inboxSystem = { resolve: jest.fn().mockReturnValue(null) } as any;
  const svc = new TicketAgentService(config, prisma, jiraTicketService, jiraApi, inboxSystem);
  return { svc, prisma, jiraTicketService, jiraApi, inboxSystem };
}

const CONFIGURED = {
  JIRA_DOMAIN: 'https://x.atlassian.net',
  JIRA_DEFAULT_PIC_ID: 'default-pic',
  JIRA_SYSTEM_PIC_MAP: '{"STM":"stm-pic"}',
  JIRA_SYSTEM_PROJECT_MAP: '{"default":"AM"}',
  JIRA_SYSTEM_TEAM_PIC_MAP: '{"default":"13097"}',
};

const baseCtx: any = {
  organizationId: 'org-1',
  customerName: 'Cust',
  chatwootInboxId: 1,
  chatwootConversationId: 100,
  chatwootConversationDbId: 'conv-db',
  firstMessageAt: new Date('2026-07-06T00:00:00Z'),
};
const issue: any = { summary: 'S', description: 'D', priority: 'high', category: 'bug', system: 'STM' };

describe('TicketAgentService.markAiReceived', () => {
  it('no-op when Jira is not configured', async () => {
    const { svc, prisma } = makeSvc({});
    await svc.markAiReceived('db1');
    expect(prisma.jiraTicket.findUnique).not.toHaveBeenCalled();
  });

  it('stamps timeResponse=now + clears pendingAt + mirrors to Jira (once)', async () => {
    const { svc, prisma, jiraApi } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue({
      id: 'db1',
      jiraIssueKey: 'AM-1',
      timeRaised: new Date('2026-07-06T00:00:00Z'),
      timeResponse: null,
      metadata: {},
    });
    await svc.markAiReceived('db1');
    const data = prisma.jiraTicket.update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeInstanceOf(Date);
    expect(data.pendingAt).toBeNull();
    expect(data.metadata.aiReplied).toBe(true);
    expect(jiraApi.updateTimeFields).toHaveBeenCalledWith('AM-1', { timeResponse: data.timeResponse });
  });

  it('does not overwrite an existing timeResponse', async () => {
    const { svc, prisma } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue({
      id: 'db1',
      jiraIssueKey: 'AM-1',
      timeResponse: new Date(),
      metadata: {},
    });
    await svc.markAiReceived('db1');
    expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
  });
});

describe('TicketAgentService.resolveRouting (private)', () => {
  const call = (svc: any, ctx: any) => (svc as any).resolveRouting(ctx);

  it('null when there is no zaloGroupId', async () => {
    const { svc, prisma } = makeSvc(CONFIGURED);
    expect(await call(svc, { ...baseCtx })).toBeNull();
    expect(prisma.groupRouting.findUnique).not.toHaveBeenCalled();
  });

  it('null when the row is inactive', async () => {
    const { svc, prisma } = makeSvc(CONFIGURED);
    prisma.groupRouting.findUnique.mockResolvedValue({ isActive: false, organizationId: 'org-1', jiraPicId: 'p', asmUserId: 'u' });
    expect(await call(svc, { ...baseCtx, zaloGroupId: 'g1' })).toBeNull();
  });

  it('null when the row belongs to another org', async () => {
    const { svc, prisma } = makeSvc(CONFIGURED);
    prisma.groupRouting.findUnique.mockResolvedValue({ isActive: true, organizationId: 'other', jiraPicId: 'p', asmUserId: 'u' });
    expect(await call(svc, { ...baseCtx, zaloGroupId: 'g1' })).toBeNull();
  });

  it('returns pic/asm for an active same-org row', async () => {
    const { svc, prisma } = makeSvc(CONFIGURED);
    prisma.groupRouting.findUnique.mockResolvedValue({ isActive: true, organizationId: 'org-1', jiraPicId: 'group-pic', asmUserId: 'u1' });
    expect(await call(svc, { ...baseCtx, zaloGroupId: 'g1' })).toEqual({ jiraPicId: 'group-pic', asmUserId: 'u1' });
  });
});

describe('TicketAgentService.createTicket — PIC precedence (buildDto)', () => {
  it('no-op returns nulls when Jira off', async () => {
    const { svc, jiraTicketService } = makeSvc({});
    const r = await svc.createTicket({ ...baseCtx }, issue);
    expect(r).toEqual({ ticketId: null, jiraIssueKey: null });
    expect(jiraTicketService.create).not.toHaveBeenCalled();
  });

  it('GroupRouting PIC/ASM wins; stored as originalPicId', async () => {
    const { svc, prisma, jiraTicketService } = makeSvc(CONFIGURED);
    prisma.groupRouting.findUnique.mockResolvedValue({ isActive: true, organizationId: 'org-1', jiraPicId: 'group-pic', asmUserId: 'u9' });
    await svc.createTicket({ ...baseCtx, zaloGroupId: 'g1', system: 'STM' }, issue);
    const dto = jiraTicketService.create.mock.calls[0][1];
    expect(dto.picIdJira).toBe('group-pic');
    expect(dto.asmId).toBe('u9');
    expect(dto.metadata.originalPicId).toBe('group-pic');
  });

  it('falls back to systemPicMap[system] when no routing', async () => {
    const { svc, jiraTicketService } = makeSvc(CONFIGURED);
    await svc.createTicket({ ...baseCtx, system: 'STM' }, issue);
    const dto = jiraTicketService.create.mock.calls[0][1];
    expect(dto.picIdJira).toBe('stm-pic');
  });

  it('falls back to JIRA_DEFAULT_PIC_ID when system not mapped', async () => {
    const { svc, jiraTicketService } = makeSvc(CONFIGURED);
    await svc.createTicket({ ...baseCtx, system: 'COS' }, { ...issue, system: 'COS' });
    const dto = jiraTicketService.create.mock.calls[0][1];
    expect(dto.picIdJira).toBe('default-pic');
  });

  it('attributes to the Zalo group name, embeds sourceContext, defaults unknown priority', async () => {
    const { svc, jiraTicketService } = makeSvc(CONFIGURED);
    await svc.createTicket({ ...baseCtx, groupName: 'Nhóm ABC', system: 'STM' }, { ...issue, priority: 'low' }, 'CTX-BLOCK');
    const dto = jiraTicketService.create.mock.calls[0][1];
    expect(dto.summary).toContain('Nhóm ABC');
    expect(dto.description).toContain('CTX-BLOCK');
    expect(dto.priority).toBe('Medium'); // 'low' not in map -> default Medium
    expect(dto.metadata.zaloGroupName).toBe('Nhóm ABC');
  });

  it('returns nulls (never throws) when Jira create fails', async () => {
    const { svc, jiraTicketService } = makeSvc(CONFIGURED);
    jiraTicketService.create.mockRejectedValue(new Error('jira down'));
    const r = await svc.createTicket({ ...baseCtx, system: 'STM' }, issue);
    expect(r).toEqual({ ticketId: null, jiraIssueKey: null });
  });

  it('uses LLM system + ctx.asmId, maps unknown category, defaults priority, falls back timeRaised', async () => {
    const { svc, jiraTicketService, inboxSystem } = makeSvc(CONFIGURED);
    inboxSystem.resolve.mockReturnValue(null);
    await svc.createTicket(
      { ...baseCtx, asmId: 'ctx-asm', firstMessageAt: null }, // no group, no ctx.system -> LLM system
      { ...issue, system: 'SWM', category: 'weird-cat', priority: 'medium', issueSubCategory: 'Sync' },
    );
    const dto = jiraTicketService.create.mock.calls[0][1];
    expect(dto.asmId).toBe('ctx-asm'); // routing null -> ctx.asmId
    expect(dto.module).toBe('SWM'); // LLM-provided system
    expect(dto.issueCategory).toBe('Khác'); // unknown category -> default
    expect(dto.priority).toBe('Medium'); // 'medium' -> Medium
    expect(dto.issueSubCategory).toBe('Sync');
    expect(dto.timeRaised).toBeInstanceOf(Date); // firstMessageAt null -> new Date()
    expect(dto.summary).toContain('[Cust]'); // no groupName -> [customerName]
    expect(dto.metadata.zaloGroupName).toBeUndefined();
  });
});

describe('TicketAgentService.reopenTicket', () => {
  it('no-op when Jira is off', async () => {
    const { svc, prisma } = makeSvc({});
    await svc.reopenTicket('org-1', 'db1', 'note');
    expect(prisma.jiraTicket.findUnique).not.toHaveBeenCalled();
  });

  it('no-op when the ticket is not found', async () => {
    const { svc, jiraTicketService, prisma } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue(null);
    await svc.reopenTicket('org-1', 'db1', 'note');
    expect(jiraTicketService.update).not.toHaveBeenCalled();
  });

  it('transitions to to_do and comments when configured', async () => {
    const { svc, prisma, jiraTicketService, jiraApi } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue({ id: 'db1', jiraIssueKey: 'AM-1' });
    await svc.reopenTicket('org-1', 'db1', 'reopened');
    expect(jiraTicketService.update).toHaveBeenCalledWith('org-1', 'db1', { status: 'to_do' }, 'system-orchestrator');
    expect(jiraApi.addComment).toHaveBeenCalledWith('AM-1', 'reopened');
  });
});

describe('TicketAgentService.commentTicket', () => {
  it('no-op (logs) when Jira is off', async () => {
    const { svc, jiraApi } = makeSvc({});
    await svc.commentTicket('db1', 'hi');
    expect(jiraApi.addComment).not.toHaveBeenCalled();
  });

  it('adds a comment when the ticket exists', async () => {
    const { svc, prisma, jiraApi } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue({ id: 'db1', jiraIssueKey: 'AM-1' });
    await svc.commentTicket('db1', 'hello');
    expect(jiraApi.addComment).toHaveBeenCalledWith('AM-1', 'hello');
  });
});

describe('TicketAgentService.parseIssueDate (private)', () => {
  const p = (svc: any, v: any) => (svc as any).parseIssueDate(v);
  it('undefined for missing/invalid; Date for valid ISO', () => {
    const { svc } = makeSvc(CONFIGURED);
    expect(p(svc, undefined)).toBeUndefined();
    expect(p(svc, '')).toBeUndefined();
    expect(p(svc, 'not-a-date')).toBeUndefined();
    expect(p(svc, '2026-07-06T00:00:00Z')).toEqual(new Date('2026-07-06T00:00:00Z'));
  });
});

describe('TicketAgentService — resilience (config + catch/log)', () => {
  it('isJiraConfigured reflects the JIRA_DOMAIN flag', () => {
    expect(makeSvc(CONFIGURED).svc.isJiraConfigured()).toBe(true);
    expect(makeSvc({}).svc.isJiraConfigured()).toBe(false);
  });

  it('tolerates invalid JSON in a system map (safeJson fallback)', () => {
    const { svc } = makeSvc({ ...CONFIGURED, JIRA_SYSTEM_PIC_MAP: 'not-json' });
    expect(svc.isJiraConfigured()).toBe(true); // constructed without throwing
  });

  it('reopenTicket swallows Jira errors', async () => {
    const { svc, prisma, jiraTicketService } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue({ id: 'db1', jiraIssueKey: 'AM-1' });
    jiraTicketService.update.mockRejectedValue(new Error('down'));
    await expect(svc.reopenTicket('org-1', 'db1', 'n')).resolves.toBeUndefined();
  });

  it('markAiReceived swallows update errors', async () => {
    const { svc, prisma } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue({ id: 'db1', jiraIssueKey: 'AM-1', timeResponse: null, timeRaised: new Date(), metadata: {} });
    prisma.jiraTicket.update.mockRejectedValue(new Error('down'));
    await expect(svc.markAiReceived('db1')).resolves.toBeUndefined();
  });

  it('commentTicket swallows addComment errors', async () => {
    const { svc, prisma, jiraApi } = makeSvc(CONFIGURED);
    prisma.jiraTicket.findUnique.mockResolvedValue({ id: 'db1', jiraIssueKey: 'AM-1' });
    jiraApi.addComment.mockRejectedValue(new Error('down'));
    await expect(svc.commentTicket('db1', 'c')).resolves.toBeUndefined();
  });

  it('resolveRouting swallows lookup errors', async () => {
    const { svc, prisma } = makeSvc(CONFIGURED);
    prisma.groupRouting.findUnique.mockRejectedValue(new Error('db down'));
    expect(await (svc as any).resolveRouting({ ...baseCtx, zaloGroupId: 'g1' })).toBeNull();
  });
});
