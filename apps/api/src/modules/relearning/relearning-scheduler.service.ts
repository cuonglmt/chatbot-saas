import { InjectQueue } from '@nestjs/bull';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Queue } from 'bull';
import { PrismaService } from '../../common/services/prisma.service';

/**
 * Every 10 minutes, enqueue a pairing job for each open RAG-miss gap that is past
 * the grace window (giving the ASM time to actually answer in the group). Gated by
 * RELEARNING_ENABLED (default off). Only gaps with a resolved zalo_group_id are
 * pairable — the ASM answer lives in that group's persisted messages.
 */
@Injectable()
export class RelearningSchedulerService {
  private readonly logger = new Logger(RelearningSchedulerService.name);
  private readonly enabled: boolean;
  private readonly graceMin: number;
  private readonly batchSize: number;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    @InjectQueue('relearning') private readonly queue: Queue,
  ) {
    this.enabled = this.config.get('RELEARNING_ENABLED', 'false') === 'true';
    this.graceMin = parseInt(this.config.get('RELEARNING_GRACE_MIN', '30'), 10);
    this.batchSize = parseInt(this.config.get('RELEARNING_BATCH_SIZE', '50'), 10);
    this.logger.log(`Relearning scheduler: ${this.enabled ? 'enabled' : 'OFF'} (grace=${this.graceMin}m)`);
  }

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'relearning-pair' })
  async enqueuePairing() {
    if (!this.enabled) return;
    const cutoff = new Date(Date.now() - this.graceMin * 60000);
    await this.sweepUnpairableGaps();
    const gaps = await this.prisma.knowledgeGap.findMany({
      where: {
        status: 'open',
        detectedAt: { lt: cutoff },
        zaloGroupId: { not: null },
      },
      orderBy: { detectedAt: 'asc' },
      take: this.batchSize,
      select: { id: true, organizationId: true },
    });
    if (!gaps.length) return;

    for (const gap of gaps) {
      await this.queue.add(
        'pair-gap',
        { organizationId: gap.organizationId, gapId: gap.id },
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          // Remove on complete AND on fail so the jobId is freed immediately — Bull ignores
          // every re-add while a retained job with this id exists in ANY state. A retained
          // FAILED job (e.g. 3 attempts exhausted while the LLM was rate-limited) would
          // otherwise block its gap from ever being retried, even after quota returns; this
          // cron is the retry loop of record, failure detail lives in the processor logs.
          // jobId still dedups a job that is currently in-flight.
          removeOnComplete: true,
          removeOnFail: true,
          jobId: `gap:${gap.id}`, // dedup: one in-flight job per gap
        },
      );
    }
    this.logger.log(`Enqueued ${gaps.length} relearning pairing job(s)`);
  }

  /**
   * Gaps with no zaloGroupId are never enqueued (there is no group thread to pair
   * from), so without this sweep they would sit 'open' forever. Age them out to
   * 'no_answer' on the same schedule pairGap uses for pairable gaps.
   */
  private async sweepUnpairableGaps() {
    const maxAgeMin = parseInt(this.config.get('RELEARNING_MAX_AGE_MIN', '1440'), 10);
    const ageCutoff = new Date(Date.now() - maxAgeMin * 60000);
    const { count } = await this.prisma.knowledgeGap.updateMany({
      where: { status: 'open', zaloGroupId: null, detectedAt: { lt: ageCutoff } },
      data: { status: 'no_answer' },
    });
    if (count > 0) this.logger.log(`Aged out ${count} unpairable gap(s) (no zalo group) to no_answer`);
  }
}
