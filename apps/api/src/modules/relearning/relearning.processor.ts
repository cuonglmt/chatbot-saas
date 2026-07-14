import { Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { RelearningPairingService } from './relearning-pairing.service';

export interface RelearningPairJob {
  organizationId: string;
  gapId: string;
}

/** Consumes the `relearning` queue: pair one RAG-miss gap into a KB draft. */
@Processor('relearning')
export class RelearningProcessor {
  private readonly logger = new Logger(RelearningProcessor.name);

  constructor(private readonly pairing: RelearningPairingService) {}

  @Process('pair-gap')
  async pairGap(job: Job<RelearningPairJob>) {
    try {
      return await this.pairing.pairGap(job.data.organizationId, job.data.gapId);
    } catch (error: any) {
      this.logger.error(`Relearning pairing failed for gap ${job.data.gapId}:`, error);
      throw error; // let Bull retry
    }
  }
}
