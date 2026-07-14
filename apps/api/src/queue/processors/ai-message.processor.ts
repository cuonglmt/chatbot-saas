import { Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { OrchestratorService } from '@/orchestrator/services/orchestrator.service';
import { AiProcessMessageJob } from '../interfaces/ai-job.interface';

/**
 * Consumes the `ai-response` queue. As of Phase 3 it is a thin adapter that
 * delegates each (batched) message job to the tier-1 OrchestratorService
 * (segmentation → problem match → ticket action → aggregated RAG reply).
 */
@Processor('ai-response')
export class AiMessageProcessor {
  private readonly logger = new Logger(AiMessageProcessor.name);

  constructor(private readonly orchestrator: OrchestratorService) {}

  @Process('process-message')
  async processMessage(job: Job<AiProcessMessageJob>) {
    try {
      return await this.orchestrator.process(job.data);
    } catch (error: any) {
      this.logger.error(`Orchestrator failed for conversation ${job.data.conversationId}:`, error);
      throw error; // let Bull retry
    }
  }
}
