import { decide } from './problem-decision';
import { extractReferenceCodes } from './reference-code.util';
import { ProblemCandidate } from './interfaces/problem-match.interface';

const THRESH = { simHigh: 0.85 };

const cand = (over: Partial<ProblemCandidate>): ProblemCandidate => ({
  id: 'p1',
  title: 't',
  status: 'open',
  ticketId: 'tk1',
  referenceCodes: [],
  similarity: 0.5,
  conversationId: null,
  ...over,
});

describe('extractReferenceCodes', () => {
  it('extracts DO/DI/ST/PO codes and 6+ digit numbers, normalized & deduped', () => {
    expect(extractReferenceCodes('Đơn DO 12345 và DI:678 lỗi')).toEqual(['DO12345', 'DI678']);
    expect(extractReferenceCodes('mã 998877 bị treo')).toEqual(['998877']);
    expect(extractReferenceCodes('do123 DO123')).toEqual(['DO123']); // dedupe, case-insensitive
  });

  it('returns [] for text with no codes', () => {
    expect(extractReferenceCodes('không tạo được booking')).toEqual([]);
    expect(extractReferenceCodes('')).toEqual([]);
  });
});

describe('decide', () => {
  it('returns new when there are no candidates', () => {
    const d = decide([], [], THRESH);
    expect(d.action).toBe('new');
    expect(d.problem).toBeNull();
    expect(d.matchedBy).toBeNull();
  });

  it('matches by reference code regardless of similarity, and appends to an open problem', () => {
    const candidates = [cand({ id: 'low', similarity: 0.2, referenceCodes: ['DO12345'] })];
    const d = decide(candidates, ['DO12345'], THRESH);
    expect(d.matchedBy).toBe('refcode');
    expect(d.action).toBe('append');
    expect(d.problem?.id).toBe('low');
  });

  it('reopens when the ref-code match is on a closed problem', () => {
    const candidates = [cand({ id: 'c', status: 'closed', similarity: 0.1, referenceCodes: ['ST999'] })];
    const d = decide(candidates, ['ST999'], THRESH);
    expect(d.matchedBy).toBe('refcode');
    expect(d.action).toBe('reopen');
  });

  it('matches the most-similar candidate at/above simHigh by vector', () => {
    const candidates = [
      cand({ id: 'a', similarity: 0.80 }),
      cand({ id: 'b', similarity: 0.92, status: 'resolved' }),
    ];
    const d = decide(candidates, [], THRESH);
    expect(d.matchedBy).toBe('vector');
    expect(d.problem?.id).toBe('b');
    expect(d.action).toBe('reopen'); // resolved -> reopen
  });

  it('treats gray-zone similarity (below simHigh) as new', () => {
    const candidates = [cand({ id: 'a', similarity: 0.80 }), cand({ id: 'b', similarity: 0.7 })];
    const d = decide(candidates, [], THRESH);
    expect(d.action).toBe('new');
    expect(d.problem).toBeNull();
    expect(d.similarity).toBeCloseTo(0.8); // reports best candidate similarity
  });

  it('reopened status counts as open -> append', () => {
    const candidates = [cand({ id: 'r', status: 'reopened', similarity: 0.95 })];
    const d = decide(candidates, [], THRESH);
    expect(d.action).toBe('append');
  });

  it('same-conversation gray-zone candidate matches with the lower threshold (dedup repeat)', () => {
    const candidates = [cand({ id: 'same', similarity: 0.78, conversationId: 'conv-1' })];
    // Without same-conv awareness (0.78 < 0.85) this would be "new" — see the gray-zone test.
    const d = decide(candidates, [], { simHigh: 0.85, simHighSameConv: 0.75, conversationId: 'conv-1' });
    expect(d.action).toBe('append');
    expect(d.matchedBy).toBe('vector');
    expect(d.problem?.id).toBe('same');
  });

  it('different-conversation gray-zone candidate stays new (no over-merge)', () => {
    const candidates = [cand({ id: 'other', similarity: 0.78, conversationId: 'conv-2' })];
    const d = decide(candidates, [], { simHigh: 0.85, simHighSameConv: 0.75, conversationId: 'conv-1' });
    expect(d.action).toBe('new');
    expect(d.problem).toBeNull();
  });
});
