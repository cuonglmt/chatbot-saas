import { JiraWebhookService, JiraWebhookEvent } from './jira-webhook.service';

/**
 * Focus: the SLA timeline capture the webhook is responsible for —
 * - timeResponse ("Thời gian nhận ticket", HUMAN branch): first assignee change away from
 *   the bot-assigned PIC (metadata.originalPicId). The AI branch (timeResponse := timeRaised)
 *   is stamped by the orchestrator, not here.
 * - timeCompleted ("Thời gian xử lý xong"): first terminal status.
 * Plus the write-back to Jira datetime fields and the echo-loop guard.
 */
const TIME_FIELD_IDS = ['customfield_12129', 'customfield_12131', 'customfield_12130'];

function makeService(ticket: any) {
  const update = jest.fn().mockResolvedValue({});
  const prisma = {
    jiraTicket: {
      findFirst: jest.fn().mockResolvedValue(ticket),
      update,
    },
  } as any;
  const jiraTicketService = {} as any;
  const updateTimeFields = jest.fn().mockResolvedValue(undefined);
  const getIssue = jest.fn().mockResolvedValue(null); // default: fall back to webhook payload
  const jiraApi = {
    updateTimeFields,
    getIssue,
    timeFieldIds: TIME_FIELD_IDS,
    classificationFieldIds: {
      teamPic: 'customfield_12492',
      category: 'customfield_10998',
      ticketType: 'customfield_12360',
    },
  } as any;
  const slaPauseService = { handleStatusChange: jest.fn().mockResolvedValue(undefined) } as any;
  const slaRiskService = {
    loadPolicy: jest.fn().mockResolvedValue({}),
    wasSlaMet: jest.fn().mockReturnValue(true),
    computeFrtDeadline: jest.fn().mockReturnValue(new Date('2026-07-01T13:00:00Z')),
    wasFrtMet: jest.fn().mockReturnValue(true),
  } as any;
  const svc = new JiraWebhookService(
    prisma,
    jiraTicketService,
    jiraApi,
    slaPauseService,
    slaRiskService,
  );
  return { svc, update, updateTimeFields, getIssue, slaRiskService };
}

const baseTicket = (over: Partial<any> = {}) => ({
  id: 't1',
  jiraIssueKey: 'AM-1',
  status: 'open',
  priority: 'Medium',
  picIdJira: 'bot-pic',
  timeRaised: new Date('2026-07-01T09:00:00Z'),
  timeResponse: null,
  timeCompleted: null,
  frtMet: null,
  frtRisk: null,
  frtDeadline: null,
  metadata: { originalPicId: 'bot-pic' },
  ...over,
});

/** Build an issue_updated event; optional changelog items + assignee override. */
const updatedEvent = (
  statusName: string,
  opts: { assigneeId?: string | null; changelog?: any[] } = {},
): JiraWebhookEvent => ({
  webhookEvent: 'jira:issue_updated',
  timestamp: Date.now(),
  issue: {
    id: '1',
    key: 'AM-1',
    fields: {
      summary: 's',
      description: null,
      status: { name: statusName, id: '1' },
      assignee:
        opts.assigneeId === null
          ? null
          : { accountId: opts.assigneeId ?? 'bot-pic', displayName: 'x' },
      priority: { name: 'Medium' },
      updated: '2026-07-02T10:00:00.000+0000',
      created: '2026-07-01T10:00:00.000+0000',
    },
  },
  ...(opts.changelog ? { changelog: { items: opts.changelog } } : {}),
});

const assigneeChange = (from: string | null, to: string | null) => ({
  field: 'assignee',
  fieldId: 'assignee',
  fieldtype: 'jira',
  from: from ?? '',
  fromString: from ?? '',
  to: to ?? '',
  toString: to ?? '',
});

describe('JiraWebhookService — timeResponse (human takeover via assignee)', () => {
  it('stamps timeResponse when a staff other than the bot PIC is assigned', async () => {
    const { svc, update, updateTimeFields } = makeService(baseTicket());
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeInstanceOf(Date);
    expect(updateTimeFields).toHaveBeenCalledWith('AM-1', { timeResponse: data.timeResponse, timeCompleted: undefined });
  });

  it('does NOT stamp when assignee change targets the bot PIC itself', async () => {
    const { svc, update } = makeService(baseTicket({ picIdJira: null }));
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'bot-pic', changelog: [assigneeChange(null, 'bot-pic')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeUndefined();
  });

  it('stamps timeResponse (fallback) when the ticket leaves the initial state without a reassignment', async () => {
    // The common default-mode case: the pre-assigned PIC works the ticket and moves it off
    // To Do without any assignee change. Work-started IS the received moment.
    const { svc, update } = makeService(baseTicket());
    await svc.handleWebhook(updatedEvent('In Progress'));
    const data = update.mock.calls[0][0].data;
    expect(data.status).toBe('in_progress');
    expect(data.timeResponse).toBeInstanceOf(Date);
  });

  it('does NOT stamp on a status move BETWEEN initial states (still awaiting pickup)', async () => {
    const { svc, update } = makeService(baseTicket({ status: 'escalated' }));
    await svc.handleWebhook(updatedEvent('To Do'));
    const data = update.mock.calls[0][0].data;
    expect(data.status).toBe('to_do');
    expect(data.timeResponse).toBeUndefined();
  });

  it('does not overwrite an existing timeResponse (AI branch already set it)', async () => {
    const existing = new Date('2026-07-01T12:00:00Z');
    const { svc, update } = makeService(baseTicket({ timeResponse: existing }));
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeUndefined(); // untouched
  });
});

describe('JiraWebhookService — timeCompleted (terminal status)', () => {
  it('stamps timeCompleted on reaching Done and writes it back to Jira', async () => {
    // timeResponse already set (AI/earlier) so we isolate the timeCompleted stamping.
    const prior = new Date('2026-07-01T10:00:00Z');
    const { svc, update, updateTimeFields } = makeService(
      baseTicket({ status: 'in progress', timeResponse: prior }),
    );
    await svc.handleWebhook(updatedEvent('Done'));
    const data = update.mock.calls[0][0].data;
    expect(data.status).toBe('done');
    expect(data.timeCompleted).toBeInstanceOf(Date);
    expect(data.timeResponse).toBeUndefined(); // untouched (already set)
    expect(updateTimeFields).toHaveBeenCalledWith('AM-1', {
      timeResponse: undefined,
      timeCompleted: data.timeCompleted,
    });
  });

  it('does not set timeCompleted twice', async () => {
    const done = new Date('2026-07-01T13:00:00Z');
    const { svc, update } = makeService(
      baseTicket({ status: 'in progress', timeResponse: done, timeCompleted: done }),
    );
    await svc.handleWebhook(updatedEvent('Done'));
    const data = update.mock.calls[0][0].data;
    expect(data.timeCompleted).toBeUndefined(); // untouched
  });
});

describe('JiraWebhookService — FRT (response-time) outcome stamping', () => {
  it('stamps frtMet + frtRisk + frtDeadline when the response milestone lands', async () => {
    const { svc, update, slaRiskService } = makeService(baseTicket());
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.frtMet).toBe(true); // wasFrtMet mock
    expect(data.frtRisk).toBe('responded');
    expect(data.frtDeadline).toEqual(new Date('2026-07-01T13:00:00Z')); // persisted once
    expect(slaRiskService.wasFrtMet).toHaveBeenCalledWith(
      expect.objectContaining({ timeRaised: new Date('2026-07-01T09:00:00Z') }),
      data.timeResponse,
      expect.anything(),
    );
  });

  it('scores frtMet=false when the ONLY response signal is the closing transition itself', async () => {
    // Direct To Do → Close with no assignee takeover: the work-started fallback stamps the
    // Nhận milestone, but the ticket was closed unanswered — the contract FRT was missed.
    const { svc, update, slaRiskService } = makeService(baseTicket({ status: 'to_do' }));
    await svc.handleWebhook(updatedEvent('Close'));
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeInstanceOf(Date); // milestone still recorded
    expect(data.timeCompleted).toBeInstanceOf(Date);
    expect(data.frtMet).toBe(false);
    expect(data.frtRisk).toBe('breached');
    expect(slaRiskService.wasFrtMet).not.toHaveBeenCalled();
  });

  it('a human takeover on the closing event still counts as a real response', async () => {
    const { svc, update } = makeService(baseTicket({ status: 'to_do' }));
    await svc.handleWebhook(
      updatedEvent('Close', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.frtMet).toBe(true); // wasFrtMet mock — scored, not auto-missed
  });

  it('self-heals: scores frtMet from a timeResponse stamped OUTSIDE the webhook (AI reply)', async () => {
    // markAiReceived set timeResponse directly in the DB; a later unrelated webhook event
    // (no status/assignee change) must still score the outcome while frtMet is null.
    const aiRespondedAt = new Date('2026-07-01T09:05:00Z');
    const { svc, update, slaRiskService } = makeService(
      baseTicket({ timeResponse: aiRespondedAt }),
    );
    await svc.handleWebhook(updatedEvent('open'));
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeUndefined(); // milestone untouched
    expect(data.frtMet).toBe(true);
    expect(data.frtRisk).toBe('responded');
    expect(slaRiskService.wasFrtMet).toHaveBeenCalledWith(
      expect.anything(),
      aiRespondedAt,
      expect.anything(),
    );
  });

  it('recomputes the FRT deadline when the same event overrides timeRaised from Jira', async () => {
    const { svc, update, slaRiskService } = makeService(
      baseTicket({ frtDeadline: new Date('2026-07-01T11:00:00Z') }),
    );
    const correctedRaise = '2026-07-01T06:00:00.000+0000';
    const ev = updatedEvent('open', {
      assigneeId: 'staff-2',
      changelog: [assigneeChange('bot-pic', 'staff-2')],
    });
    (ev.issue.fields as any).customfield_12129 = correctedRaise; // Raise datetime cf
    await svc.handleWebhook(ev);
    const data = update.mock.calls[0][0].data;
    expect(data.timeRaised).toEqual(new Date(correctedRaise));
    // Stored deadline is stale → recomputed from the corrected raise time and persisted.
    expect(slaRiskService.computeFrtDeadline).toHaveBeenCalledWith(
      expect.objectContaining({ timeRaised: new Date(correctedRaise) }),
      expect.anything(),
    );
    expect(data.frtDeadline).toEqual(new Date('2026-07-01T13:00:00Z')); // mock's recomputed value
  });

  it('stamps frtMet=false when the response landed past the deadline', async () => {
    const { svc, update, slaRiskService } = makeService(baseTicket());
    slaRiskService.wasFrtMet.mockReturnValue(false);
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.frtMet).toBe(false);
    expect(data.frtRisk).toBe('responded'); // responded, just late
  });

  it('does not recompute an already-scored FRT outcome', async () => {
    const { svc, update, slaRiskService } = makeService(baseTicket({ frtMet: true }));
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.frtMet).toBeUndefined();
    expect(slaRiskService.wasFrtMet).not.toHaveBeenCalled();
  });

  it('keeps the stored frtDeadline (does not overwrite) when one exists', async () => {
    const stored = new Date('2026-07-01T11:00:00Z');
    const { svc, update, slaRiskService } = makeService(baseTicket({ frtDeadline: stored }));
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.frtDeadline).toBeUndefined();
    expect(slaRiskService.computeFrtDeadline).not.toHaveBeenCalled();
  });

  it('scores frtMet=false when the ticket is completed and no response ever landed', async () => {
    // Already-completed ticket (e.g. closed via a missed-webhook backfill) receives a
    // non-milestone update: no response signal, completing → FRT missed outright.
    const { svc, update } = makeService(
      baseTicket({ timeCompleted: new Date('2026-07-01T20:00:00Z') }),
    );
    await svc.handleWebhook(updatedEvent('open'));
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeUndefined();
    expect(data.frtMet).toBe(false);
    expect(data.frtRisk).toBe('breached');
  });

  it('a policy failure downgrades gracefully (frtRisk still marked responded)', async () => {
    const { svc, update, slaRiskService } = makeService(baseTicket());
    slaRiskService.loadPolicy.mockRejectedValue(new Error('policy down'));
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse).toBeInstanceOf(Date); // milestone stamping unaffected
    expect(data.frtRisk).toBe('responded');
    expect(data.frtMet).toBeUndefined(); // could not be scored — left for the reconciler
  });
});

describe('JiraWebhookService — echo-loop guard', () => {
  it('ignores an event whose changelog touched only our SLA time fields', async () => {
    const { svc, update, updateTimeFields } = makeService(baseTicket());
    await svc.handleWebhook(
      updatedEvent('open', {
        changelog: [
          { field: 'Thời gian nhận ticket', fieldId: 'customfield_12131', fieldtype: 'custom', from: '', fromString: '', to: 'x', toString: 'x' },
        ],
      }),
    );
    // Only the idempotency marker is written; no status/time stamping, no write-back.
    const data = update.mock.calls[0][0].data;
    expect(data.status).toBeUndefined();
    expect(data.timeResponse).toBeUndefined();
    expect(data.timeCompleted).toBeUndefined();
    expect(updateTimeFields).not.toHaveBeenCalled();
  });
});

describe('JiraWebhookService — dispatch, idempotency, other events', () => {
  it('ignores a webhook for an unknown ticket', async () => {
    const { svc, update } = makeService(null);
    const r = await svc.handleWebhook(updatedEvent('Done'));
    expect(r).toEqual({ success: true, message: 'Ticket not found - ignored' });
    expect(update).not.toHaveBeenCalled();
  });

  it('ignores a stale/duplicate event (updated <= lastJiraUpdated)', async () => {
    const { svc, update } = makeService(
      baseTicket({ metadata: { originalPicId: 'bot-pic', lastJiraUpdated: '2026-07-03T10:00:00.000+0000' } }),
    );
    // event.updated is 2026-07-02 (older than lastJiraUpdated 2026-07-03) -> ignored
    await svc.handleWebhook(updatedEvent('Done'));
    expect(update).not.toHaveBeenCalled();
  });

  it('records issue_deleted in metadata (does not delete the row)', async () => {
    const { svc, update } = makeService(baseTicket());
    await svc.handleWebhook({
      webhookEvent: 'jira:issue_deleted',
      timestamp: Date.now(),
      issue: { id: '1', key: 'AM-1', fields: {} as any },
    } as any);
    const data = update.mock.calls[0][0].data;
    expect(data.metadata.deletedInJira).toBe(true);
  });

  it('appends a comment and de-duplicates by comment id', async () => {
    const { svc, update } = makeService(baseTicket({ metadata: { comments: [{ id: 'c1' }] } }));
    // duplicate id -> skipped (no update)
    await svc.handleWebhook({
      webhookEvent: 'comment_created',
      timestamp: Date.now(),
      issue: { id: '1', key: 'AM-1', fields: {} as any },
      comment: { id: 'c1', author: { displayName: 'x' }, body: 'b', created: 'now' },
    } as any);
    expect(update).not.toHaveBeenCalled();

    const fresh = makeService(baseTicket({ metadata: { comments: [{ id: 'c1' }] } }));
    await fresh.svc.handleWebhook({
      webhookEvent: 'comment_created',
      timestamp: Date.now(),
      issue: { id: '1', key: 'AM-1', fields: {} as any },
      comment: { id: 'c2', author: { displayName: 'x' }, body: 'b', created: 'now' },
    } as any);
    const data = fresh.update.mock.calls[0][0].data;
    expect(data.metadata.comments).toHaveLength(2);
  });

  it('returns processing_error (still HTTP-safe) when a handler throws', async () => {
    const { svc } = makeService(baseTicket());
    // force the lookup to throw
    (svc as any).prisma.jiraTicket.findFirst = jest.fn().mockRejectedValue(new Error('boom'));
    const r = await svc.handleWebhook(updatedEvent('Done'));
    expect(r).toEqual({ success: false, message: 'processing_error' });
  });
});

describe('JiraWebhookService.validateSignature', () => {
  const { createHmac } = require('crypto');
  const secret = 's3cr3t';
  const payload = '{"a":1}';
  const good = createHmac('sha256', secret).update(payload).digest('hex');

  it('accepts a correct HMAC-SHA256 signature', () => {
    const { svc } = makeService(baseTicket());
    expect(svc.validateSignature(payload, good, secret)).toBe(true);
  });

  it('rejects a wrong signature of equal length', () => {
    const { svc } = makeService(baseTicket());
    const bad = good.slice(0, -1) + (good.endsWith('0') ? '1' : '0');
    expect(svc.validateSignature(payload, bad, secret)).toBe(false);
  });

  it('rejects a length-mismatched signature', () => {
    const { svc } = makeService(baseTicket());
    expect(svc.validateSignature(payload, 'ab', secret)).toBe(false);
  });
});

describe('JiraWebhookService — best-effort error paths', () => {
  it('unhandled webhook event is a no-op success (default dispatch)', async () => {
    const { svc, update } = makeService(baseTicket());
    const r = await svc.handleWebhook({
      webhookEvent: 'board_updated',
      timestamp: Date.now(),
      issue: { id: '1', key: 'AM-1', fields: {} as any },
    } as any);
    expect(r.success).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });

  it('slaMet compute failure does not break timeCompleted stamping', async () => {
    const { svc, update } = makeService(baseTicket({ status: 'in progress', timeResponse: new Date() }));
    (svc as any).slaRiskService.loadPolicy = jest.fn().mockRejectedValue(new Error('policy down'));
    await svc.handleWebhook(updatedEvent('Done'));
    const data = update.mock.calls[0][0].data;
    expect(data.timeCompleted).toBeInstanceOf(Date);
    expect(data.slaMet).toBeUndefined();
  });

  it('swallows a Jira write-back failure', async () => {
    const { svc } = makeService(baseTicket({ status: 'in progress', timeResponse: new Date() }));
    (svc as any).jiraApi.updateTimeFields = jest.fn().mockRejectedValue(new Error('jira down'));
    const r = await svc.handleWebhook(updatedEvent('Done'));
    expect(r.success).toBe(true);
  });

  it('swallows a pause/resume failure on status change', async () => {
    const { svc } = makeService(baseTicket({ status: 'in progress', timeResponse: new Date() }));
    (svc as any).slaPauseService.handleStatusChange = jest.fn().mockRejectedValue(new Error('pause down'));
    const r = await svc.handleWebhook(updatedEvent('ON HOLD'));
    expect(r.success).toBe(true);
  });
});

describe('JiraWebhookService — milestones use the Jira event time (not now)', () => {
  const EVENT_TIME = new Date('2026-07-02T10:00:00.000+0000');

  it('timeCompleted equals issue.fields.updated', async () => {
    const { svc, update } = makeService(baseTicket({ status: 'in progress', timeResponse: new Date() }));
    await svc.handleWebhook(updatedEvent('Done'));
    const data = update.mock.calls[0][0].data;
    expect(data.timeCompleted.toISOString()).toBe(EVENT_TIME.toISOString());
  });

  it('timeResponse (human takeover) equals issue.fields.updated', async () => {
    const { svc, update } = makeService(baseTicket());
    await svc.handleWebhook(
      updatedEvent('open', { assigneeId: 'staff-2', changelog: [assigneeChange('bot-pic', 'staff-2')] }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.timeResponse.toISOString()).toBe(EVENT_TIME.toISOString());
  });

  it('falls back to now when issue.fields.updated is missing/garbled', async () => {
    const { svc, update } = makeService(baseTicket({ status: 'in progress', timeResponse: new Date() }));
    const evt = updatedEvent('Done');
    (evt.issue.fields as any).updated = 'garbage';
    // idempotency guard reads lastJiraUpdated; baseTicket has none, so this still processes
    await svc.handleWebhook(evt);
    const data = update.mock.calls[0][0].data;
    expect(data.timeCompleted).toBeInstanceOf(Date); // fell back to a real Date
  });
});

describe('JiraWebhookService — Jira->DB field overrides (summary/description/time)', () => {
  const rawEvent = (fields: any): JiraWebhookEvent => ({
    webhookEvent: 'jira:issue_updated',
    timestamp: 1,
    issue: {
      id: '1',
      key: 'AM-1',
      fields: {
        summary: 's',
        description: null,
        status: { name: 'To Do', id: '1' },
        assignee: null,
        priority: { name: 'Medium' },
        updated: '2026-07-09T10:00:00.000+0000',
        created: '2026-07-01T10:00:00.000+0000',
        ...fields,
      },
    } as any,
  });

  it('overrides DB timeCompleted from the Jira datetime custom field WITHOUT writing it back', async () => {
    const { svc, update, updateTimeFields } = makeService(baseTicket({ status: 'done', timeCompleted: null }));
    // customfield_12130 == completed
    await svc.handleWebhook(rawEvent({ customfield_12130: '2026-07-05T08:30:00.000+0000' }));
    const data = update.mock.calls[0][0].data;
    expect(data.timeCompleted.toISOString()).toBe(new Date('2026-07-05T08:30:00.000+0000').toISOString());
    expect(updateTimeFields).not.toHaveBeenCalled(); // value came FROM Jira → no echo write-back
  });

  it('syncs summary + text description from Jira', async () => {
    const { svc, update } = makeService(baseTicket({ summary: 'old', description: 'old desc' }));
    await svc.handleWebhook(rawEvent({ summary: 'new title', description: 'new desc' }));
    const data = update.mock.calls[0][0].data;
    expect(data.summary).toBe('new title');
    expect(data.description).toBe('new desc');
  });

  it('ignores an ADF (object) description — stores text only', async () => {
    const { svc, update } = makeService(baseTicket({ description: 'keep' }));
    await svc.handleWebhook(rawEvent({ description: { type: 'doc', content: [] } }));
    const data = update.mock.calls[0][0].data;
    expect(data.description).toBeUndefined();
  });
});

describe('JiraWebhookService — Jira native select fields (Team PIC / Category / Ticket type)', () => {
  const evt = (fields: any): JiraWebhookEvent => ({
    webhookEvent: 'jira:issue_updated',
    timestamp: 1,
    issue: {
      id: '1',
      key: 'AM-1',
      fields: {
        summary: 's',
        description: null,
        status: { name: 'To Do', id: '1' },
        assignee: null,
        priority: { name: 'Medium' },
        updated: '2026-07-09T10:00:00.000+0000',
        created: '2026-07-01T10:00:00.000+0000',
        ...fields,
      },
    } as any,
  });

  it('syncs option text (string smart-value and native option object)', async () => {
    const { svc, update } = makeService(baseTicket());
    await svc.handleWebhook(
      evt({
        customfield_12492: 'Team Alpha', // Automation smart-value string
        customfield_10998: { value: 'Bug' }, // native option object
        customfield_12360: { name: 'Sự cố' },
      }),
    );
    const data = update.mock.calls[0][0].data;
    expect(data.teamPic).toBe('Team Alpha');
    expect(data.jiraCategory).toBe('Bug');
    expect(data.jiraTicketType).toBe('Sự cố');
  });

  it('does not wipe stored value when the field is empty', async () => {
    const { svc, update } = makeService(baseTicket({ teamPic: 'Team Alpha' }));
    await svc.handleWebhook(evt({ customfield_12492: '' }));
    const data = update.mock.calls[0][0].data;
    expect(data.teamPic).toBeUndefined();
  });
});

describe('JiraWebhookService — REST-authoritative datetime sync', () => {
  it('reads full ISO datetimes from the REST snapshot (payload is date-only)', async () => {
    const { svc, update, getIssue } = makeService(baseTicket({ status: 'in progress', timeResponse: null }));
    // Automation payload carries date-only (the bug); REST returns full datetime with offset.
    getIssue.mockResolvedValue({
      fields: {
        summary: 's',
        status: { name: 'In Progress', id: '1' },
        assignee: null,
        priority: { name: 'Medium' },
        updated: '2026-07-10T17:30:00.000+0700',
        customfield_12131: '2026-07-10T09:00:00.000+0700',
      },
    });
    const evt: JiraWebhookEvent = {
      webhookEvent: 'jira:issue_updated',
      timestamp: 1,
      issue: { id: '1', key: 'AM-1', fields: {
        summary: 's', description: null, status: { name: 'In Progress', id: '1' },
        assignee: null, priority: { name: 'Medium' }, updated: '2026-07-10', created: '2026-07-01',
      } } as any,
    };
    await svc.handleWebhook(evt);
    const data = update.mock.calls[0][0].data;
    // timeResponse taken from REST customfield with the FULL time (02:00Z == 09:00+07), not midnight
    expect(data.timeResponse.toISOString()).toBe(new Date('2026-07-10T09:00:00.000+0700').toISOString());
    // idempotency marker stored with the full REST datetime, not the date-only payload
    expect(data.metadata.lastJiraUpdated).toBe('2026-07-10T17:30:00.000+0700');
  });
});
