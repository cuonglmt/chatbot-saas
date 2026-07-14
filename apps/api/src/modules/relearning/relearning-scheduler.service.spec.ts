import { RelearningSchedulerService } from './relearning-scheduler.service';

function makeService(opts: { enabled?: boolean; gaps?: Array<{ id: string; organizationId: string }> } = {}) {
  const config = {
    get: (k: string, d?: any) => {
      const map: Record<string, string> = {
        RELEARNING_ENABLED: opts.enabled === false ? 'false' : 'true',
        RELEARNING_GRACE_MIN: '30',
        RELEARNING_BATCH_SIZE: '50',
        RELEARNING_MAX_AGE_MIN: '1440',
      };
      return map[k] ?? d;
    },
  };
  const prisma = {
    knowledgeGap: {
      findMany: jest.fn().mockResolvedValue(opts.gaps ?? []),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const queue = { add: jest.fn().mockResolvedValue({}) };
  const service = new RelearningSchedulerService(config as any, prisma as any, queue as any);
  return { service, prisma, queue };
}

describe('RelearningSchedulerService.enqueuePairing', () => {
  it('enqueues with removeOnFail:true so a failed job never blocks its jobId from retry', async () => {
    const { service, queue } = makeService({ gaps: [{ id: 'g1', organizationId: 'org-1' }] });
    await service.enqueuePairing();

    expect(queue.add).toHaveBeenCalledTimes(1);
    const [name, payload, jobOpts] = queue.add.mock.calls[0];
    expect(name).toBe('pair-gap');
    expect(payload).toEqual({ organizationId: 'org-1', gapId: 'g1' });
    expect(jobOpts.jobId).toBe('gap:g1');
    expect(jobOpts.removeOnComplete).toBe(true);
    expect(jobOpts.removeOnFail).toBe(true);
    expect(jobOpts.attempts).toBe(3);
  });

  it('only targets open gaps past grace with a zalo group id', async () => {
    const { service, prisma } = makeService({ gaps: [] });
    await service.enqueuePairing();

    const where = prisma.knowledgeGap.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('open');
    expect(where.zaloGroupId).toEqual({ not: null });
    expect(where.detectedAt.lt).toBeInstanceOf(Date);
  });

  it('ages out unpairable gaps (no zalo group) older than RELEARNING_MAX_AGE_MIN', async () => {
    const { service, prisma } = makeService({ gaps: [] });
    await service.enqueuePairing();

    expect(prisma.knowledgeGap.updateMany).toHaveBeenCalledTimes(1);
    const arg = prisma.knowledgeGap.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual(
      expect.objectContaining({ status: 'open', zaloGroupId: null }),
    );
    expect(arg.data).toEqual({ status: 'no_answer' });
  });

  it('does nothing when disabled', async () => {
    const { service, prisma, queue } = makeService({ enabled: false });
    await service.enqueuePairing();
    expect(prisma.knowledgeGap.findMany).not.toHaveBeenCalled();
    expect(prisma.knowledgeGap.updateMany).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });
});
