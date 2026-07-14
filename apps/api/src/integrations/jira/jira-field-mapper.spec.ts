import {
  validateCreateIssueParams,
  formatJiraDateTime,
  formatDescription,
  mapCustomFields,
  getUserFriendlyMessage,
} from './jira-field-mapper';

const FIELD_CFG = {
  customFieldTimeRaise: 'customfield_12129',
  customFieldTimeResponse: 'customfield_12131',
  customFieldTimeCompleted: 'customfield_12130',
  customFieldTeamPic: 'customfield_12492',
  customFieldCategory: 'customfield_10998',
  customFieldTicketType: 'customfield_12360',
};

const base = { summary: 'S', description: 'D' } as any;

describe('validateCreateIssueParams', () => {
  it('accepts a minimal valid payload', () => {
    expect(() => validateCreateIssueParams(base)).not.toThrow();
  });
  it('rejects empty summary', () => {
    expect(() => validateCreateIssueParams({ ...base, summary: '  ' })).toThrow(/Summary is required/);
  });
  it('rejects summary > 255 chars', () => {
    expect(() => validateCreateIssueParams({ ...base, summary: 'x'.repeat(256) })).toThrow(/255/);
  });
  it('rejects empty description', () => {
    expect(() => validateCreateIssueParams({ ...base, description: '' })).toThrow(/Description is required/);
  });
  it('rejects description over the limit', () => {
    expect(() => validateCreateIssueParams({ ...base, description: 'x'.repeat(32768) })).toThrow(/32767/);
  });
  it('rejects an invalid priority', () => {
    expect(() => validateCreateIssueParams({ ...base, priority: 'Bogus' })).toThrow(/Invalid priority/);
  });
  it('rejects an invalid issue type', () => {
    expect(() => validateCreateIssueParams({ ...base, issueType: 'Nope' })).toThrow(/Invalid issue type/);
  });
  it('rejects a malformed project key', () => {
    expect(() => validateCreateIssueParams({ ...base, projectKey: 'am-1' })).toThrow(/uppercase/);
  });
});

describe('formatJiraDateTime (+0700, no off-by-one)', () => {
  it('renders the instant in fixed +0700', () => {
    // 2026-07-06T18:00:00Z + 7h = 2026-07-07 01:00 the NEXT day, tagged +0700
    expect(formatJiraDateTime(new Date('2026-07-06T18:00:00.000Z'))).toBe('2026-07-07T01:00:00.000+0700');
  });
  it('pads all components', () => {
    expect(formatJiraDateTime(new Date('2026-01-02T00:03:04.005Z'))).toBe('2026-01-02T07:03:04.005+0700');
  });
});

describe('formatDescription', () => {
  it('wraps a plain line in a doc paragraph', () => {
    const doc = formatDescription('hello world');
    expect(doc.type).toBe('doc');
    expect(doc.content[0].content[0].text).toBe('hello world');
  });
  it('turns a URL into a link mark', () => {
    const doc = formatDescription('see https://x.io/a now');
    const marks = doc.content[0].content.find((n: any) => n.marks)?.marks;
    expect(marks[0].type).toBe('link');
  });
  it('bolds a known label line', () => {
    const doc = formatDescription('Khách hàng: ACME');
    expect(doc.content[0].content[0].marks[0].type).toBe('strong');
  });
  it('falls back to a single paragraph for empty text', () => {
    const doc = formatDescription('');
    expect(doc.content[0].content[0].text).toBe('No description');
  });
});

describe('mapCustomFields', () => {
  const t = new Date('2026-07-06T00:00:00.000Z');

  it('maps the three SLA datetime fields when writeTimeFields=true', () => {
    const f = mapCustomFields({ ...base, timeRaised: t, timeResponse: t, timeCompleted: t } as any, FIELD_CFG, true);
    expect(f['customfield_12129']).toBe(formatJiraDateTime(t));
    expect(f['customfield_12131']).toBe(formatJiraDateTime(t));
    expect(f['customfield_12130']).toBe(formatJiraDateTime(t));
  });

  it('omits the datetime fields when writeTimeFields=false', () => {
    const f = mapCustomFields({ ...base, timeRaised: t } as any, FIELD_CFG, false);
    expect(f['customfield_12129']).toBeUndefined();
  });

  it('maps team-pic / category / ticket-type / start / due', () => {
    const f = mapCustomFields(
      { ...base, teamPicId: '1', categoryId: '2', ticketTypeId: '3', startDate: '2026-07-06', dueDate: '2026-07-13' } as any,
      FIELD_CFG,
    );
    expect(f['customfield_12492']).toEqual({ id: '1' });
    expect(f['customfield_10998']).toEqual({ id: '2' });
    expect(f['customfield_12360']).toEqual({ id: '3' });
    expect(f['customfield_10823']).toBe('2026-07-06');
    expect(f['duedate']).toBe('2026-07-13');
  });
});

describe('getUserFriendlyMessage', () => {
  it.each([
    [400, /Invalid request/],
    [401, /Authentication failed/],
    [403, /Access denied/],
    [404, /not found/],
    [429, /Rate limit/],
    [500, /temporarily unavailable/],
    [502, /temporarily unavailable/],
    [418, /An error occurred/],
  ])('%i -> friendly message', (status, re) => {
    expect(getUserFriendlyMessage(status as number, 'Ctx')).toMatch(re as RegExp);
  });
});
