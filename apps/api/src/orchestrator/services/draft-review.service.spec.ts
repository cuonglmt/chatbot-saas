import { DraftReviewService, bandOf } from './draft-review.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';

function makeService(opts: { traces?: any[]; reviews?: any[]; traceRow?: any } = {}) {
  const prisma = {
    orchestratorTraceRecord: {
      findMany: jest.fn().mockResolvedValue(opts.traces ?? []),
      findFirst: jest.fn().mockResolvedValue(opts.traceRow ?? null),
    },
    aiDraftReview: {
      findMany: jest.fn().mockResolvedValue(opts.reviews ?? []),
      upsert: jest.fn().mockImplementation(async (args: any) => ({ id: 'rev-1', ...args.create })),
    },
  };
  const service = new DraftReviewService(prisma as any);
  return { service, prisma };
}

const traceRow = (id: string, over: any = {}) => ({
  id,
  ts: new Date('2026-07-09T10:00:00Z'),
  chatwootConversationId: 42,
  inboxId: 10,
  customerName: 'Cust',
  deliveryAction: 'escalated',
  deliveryReason: 'low_confidence',
  confidence: 0.9,
  inputMessages: [
    { senderType: 'contact', content: 'lỗi phiếu nhập' },
    { senderType: 'agent', content: 'đã nhận' },
  ],
  aggregatedReply: 'Draft trả lời',
  ...over,
});

describe('bandOf', () => {
  it('maps confidence to the CONFIDENCE_SCORE bands', () => {
    expect(bandOf(0.95)).toBe('>=0.9');
    expect(bandOf(0.9)).toBe('>=0.9');
    expect(bandOf(0.7)).toBe('0.7-0.9');
    expect(bandOf(0.4)).toBe('0.4-0.7');
    expect(bandOf(0.1)).toBe('<0.4');
  });
});

describe('DraftReviewService', () => {
  it('listUngraded filters out already-reviewed traces and keeps only customer messages', async () => {
    const { service } = makeService({
      traces: [traceRow('t1'), traceRow('t2')],
      reviews: [{ traceId: 't1' }],
    });
    const { drafts } = await service.listUngraded('org-1');
    expect(drafts).toHaveLength(1);
    expect(drafts[0].traceId).toBe('t2');
    expect(drafts[0].customerMessages).toEqual(['lỗi phiếu nhập']);
    expect(drafts[0].draft).toBe('Draft trả lời');
  });

  it('review() rejects an invalid grade', async () => {
    const { service } = makeService({ traceRow: traceRow('t1') });
    await expect(service.review('org-1', 't1', { grade: 'good' })).rejects.toThrow(BadRequestException);
  });

  it('review() 404s on a trace outside the org', async () => {
    const { service, prisma } = makeService({ traceRow: null });
    await expect(service.review('org-1', 't-x', { grade: 'dung' })).rejects.toThrow(NotFoundException);
    expect(prisma.orchestratorTraceRecord.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 't-x', organizationId: 'org-1' } }),
    );
  });

  it('review() upserts by traceId with snapshotted trace fields', async () => {
    const { service, prisma } = makeService({ traceRow: traceRow('t1') });
    await service.review('org-1', 't1', { grade: 'sua_nhe', note: 'sửa xưng hô' }, 'user-9');
    const args = prisma.aiDraftReview.upsert.mock.calls[0][0];
    expect(args.where).toEqual({ traceId: 't1' });
    expect(args.create).toMatchObject({
      organizationId: 'org-1',
      traceId: 't1',
      inboxId: 10,
      confidence: 0.9,
      deliveryAction: 'escalated',
      grade: 'sua_nhe',
      note: 'sửa xưng hô',
      reviewedBy: 'user-9',
    });
    expect(args.update).toMatchObject({ grade: 'sua_nhe' }); // re-grade overwrites
  });

  it('stats() buckets grades per day × confidence band', async () => {
    const { service } = makeService({
      reviews: [
        { createdAt: new Date('2026-07-09T01:00:00Z'), confidence: 0.9, grade: 'dung' },
        { createdAt: new Date('2026-07-09T02:00:00Z'), confidence: 0.9, grade: 'dung' },
        { createdAt: new Date('2026-07-09T03:00:00Z'), confidence: 0.9, grade: 'sai' },
        { createdAt: new Date('2026-07-09T04:00:00Z'), confidence: 0.5, grade: 'sua_nhe' },
        { createdAt: new Date('2026-07-08T04:00:00Z'), confidence: 0.2, grade: 'sai' },
      ],
    });
    const res = await service.stats('org-1', { days: 30, bucket: 'day' });

    expect(res.totals).toEqual({ dung: 2, suaNhe: 1, sai: 2, total: 5 });
    const day9 = res.periods.find((p) => p.period === '2026-07-09')!;
    expect(day9.bands).toEqual([
      { band: '>=0.9', dung: 2, suaNhe: 0, sai: 1, total: 3 },
      { band: '0.4-0.7', dung: 0, suaNhe: 1, sai: 0, total: 1 },
    ]);
    const day8 = res.periods.find((p) => p.period === '2026-07-08')!;
    expect(day8.bands).toEqual([{ band: '<0.4', dung: 0, suaNhe: 0, sai: 1, total: 1 }]);
  });
});
