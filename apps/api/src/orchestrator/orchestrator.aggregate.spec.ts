import { aggregateReply, ReplyPart } from './orchestrator.aggregate';

const part = (over: Partial<ReplyPart>): ReplyPart => ({
  summary: 'Lỗi sync DO123',
  action: 'new',
  reply: 'Bạn thử lại nhé.',
  jiraIssueKey: null,
  ...over,
});

describe('aggregateReply', () => {
  it('returns the fallback when there are no parts', () => {
    expect(aggregateReply([], 'Chào bạn!')).toBe('Chào bạn!');
    expect(aggregateReply([])).toBe('');
  });

  it('returns the single reply verbatim for one part (no numbering)', () => {
    expect(aggregateReply([part({ reply: 'Hướng dẫn: ...' })])).toBe('Hướng dẫn: ...');
  });

  it('numbers multiple parts and notes action + ticket key', () => {
    const out = aggregateReply([
      part({ summary: 'A', action: 'new', jiraIssueKey: 'COS-1', reply: 'r1' }),
      part({ summary: 'B', action: 'reopen', jiraIssueKey: 'COS-2', reply: 'r2' }),
    ]);
    expect(out).toContain('Mình ghi nhận 2 vấn đề:');
    expect(out).toContain('1. A — đã ghi nhận (mã COS-1). r1');
    expect(out).toContain('2. B — đã mở lại yêu cầu trước đó (mã COS-2). r2');
  });

  it('omits the ticket key when none', () => {
    const out = aggregateReply([
      part({ summary: 'A', action: 'append', jiraIssueKey: null }),
      part({ summary: 'B' }),
    ]);
    expect(out).toContain('1. A — đã cập nhật vào yêu cầu đang xử lý.');
    expect(out).not.toContain('(mã');
  });
});
