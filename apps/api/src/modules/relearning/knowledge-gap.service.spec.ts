import { KnowledgeGapService } from './knowledge-gap.service';

function makeService(opts: {
  entries: Array<{ oa: boolean; s: string; text: string }>;
  reporterId?: string;
  existingGap?: { id: string } | null;
}) {
  const prisma = {
    knowledgeGap: {
      findFirst: jest.fn().mockResolvedValue(opts.existingGap ?? null),
      create: jest.fn().mockResolvedValue({ id: 'gap-1' }),
      update: jest.fn().mockResolvedValue({ id: 'gap-1' }),
    },
  };
  const groupContext = {
    contextForConversation: jest
      .fn()
      .mockResolvedValue({ entries: opts.entries, reporterId: opts.reporterId ?? 'rep-1' }),
    groupForConversation: jest.fn().mockResolvedValue('group-1'),
  };
  const service = new KnowledgeGapService(prisma as any, groupContext as any);
  return { service, prisma };
}

const baseInput = {
  organizationId: 'org-1',
  chatwootConversationId: 42,
  chatwootConversationDbId: 'conv-db-1',
  system: 'swm',
  topScore: 0.2,
};

describe('KnowledgeGapService.recordMiss', () => {
  it('sanitizes mention tokens and media placeholders out of the question', async () => {
    const { service, prisma } = makeService({
      entries: [
        { oa: false, s: 'rep-1', text: '[@2000189048102850981] kho 020 không xuất được' },
        { oa: false, s: 'rep-1', text: '[Hình ảnh]' },
        { oa: false, s: 'rep-1', text: 'mã chuyến CO0103709 bị lỗi' },
      ],
    });
    await service.recordMiss(baseInput as any);

    expect(prisma.knowledgeGap.create).toHaveBeenCalledTimes(1);
    const question = prisma.knowledgeGap.create.mock.calls[0][0].data.question;
    expect(question).toBe('kho 020 không xuất được\nmã chuyến CO0103709 bị lỗi');
    expect(question).not.toContain('[@');
    expect(question).not.toContain('[Hình ảnh]');
  });

  it('does not create a gap when all reporter messages are mention/media noise', async () => {
    const { service, prisma } = makeService({
      entries: [
        { oa: false, s: 'rep-1', text: '[Hình ảnh]' },
        { oa: false, s: 'rep-1', text: '[@2000189048102850981]' },
      ],
    });
    await service.recordMiss(baseInput as any);
    expect(prisma.knowledgeGap.create).not.toHaveBeenCalled();
    expect(prisma.knowledgeGap.update).not.toHaveBeenCalled();
  });

  it('bumps occurrences on an existing open gap instead of duplicating', async () => {
    const { service, prisma } = makeService({
      entries: [{ oa: false, s: 'rep-1', text: 'phiếu soạn tổng không xem được' }],
      existingGap: { id: 'gap-existing' },
    });
    await service.recordMiss(baseInput as any);
    expect(prisma.knowledgeGap.create).not.toHaveBeenCalled();
    expect(prisma.knowledgeGap.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'gap-existing' } }),
    );
  });

  it('falls back to other non-OA messages when the reporter has none', async () => {
    const { service, prisma } = makeService({
      entries: [
        { oa: true, s: 'oa', text: 'ASM đang xử lý' },
        { oa: false, s: 'other-user', text: 'đơn 09C2 check xuất không được' },
      ],
      reporterId: 'rep-1',
    });
    await service.recordMiss(baseInput as any);
    const question = prisma.knowledgeGap.create.mock.calls[0][0].data.question;
    expect(question).toBe('đơn 09C2 check xuất không được');
  });
});
