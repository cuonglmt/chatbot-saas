import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmbeddingGenerationService } from '@/modules/rag/services/embedding-generation.service';
import { TaskType } from '@/modules/rag/interfaces/embedding.interface';
import { ProblemStoreService } from './problem-store.service';
import { decide } from '../problem-decision';
import { extractReferenceCodes } from '../reference-code.util';
import {
  ProblemMatchInput,
  ProblemMatchResult,
} from '../interfaces/problem-match.interface';

/**
 * The "ProblemMatch agent": for an extracted issue, decide whether it is NEW,
 * should APPEND to an open problem, or REOPEN a closed one.
 *
 * Pure read — it embeds + searches + decides but does NOT mutate the store or
 * touch Jira. The orchestrator (Phase 3) performs the side effects via
 * ProblemStoreService after it executes the ticket action.
 */
@Injectable()
export class ProblemMatchService {
  private readonly logger = new Logger(ProblemMatchService.name);

  private readonly dedupDays: number;
  private readonly simHigh: number;
  private readonly simHighSameConv: number;
  private readonly simLow: number;
  private readonly topK: number;

  constructor(
    private readonly config: ConfigService,
    private readonly store: ProblemStoreService,
    private readonly embeddingService: EmbeddingGenerationService,
  ) {
    this.dedupDays = parseInt(this.config.get('PROBLEM_DEDUP_DAYS', '21'), 10);
    this.simHigh = parseFloat(this.config.get('PROBLEM_SIM_HIGH', '0.85'));
    // Lower bar for a candidate in the SAME conversation (dedupes reworded/fragmented repeats).
    this.simHighSameConv = parseFloat(this.config.get('PROBLEM_SIM_SAME_CONV', '0.75'));
    this.simLow = parseFloat(this.config.get('PROBLEM_SIM_LOW', '0.70'));
    this.topK = parseInt(this.config.get('PROBLEM_MATCH_TOPK', '5'), 10);
  }

  async resolve(input: ProblemMatchInput): Promise<ProblemMatchResult> {
    const referenceCodes =
      input.referenceCodes ??
      extractReferenceCodes(`${input.title}\n${input.description}`);

    const { embedding } = await this.embeddingService.generateEmbedding(
      `${input.title}\n${input.description}`,
      { taskType: TaskType.SEMANTIC_SIMILARITY },
    );

    const candidates = await this.store.findSimilar(input.organizationId, embedding, {
      customerId: input.customerId,
      conversationId: input.conversationId,
      sinceDays: this.dedupDays,
      topK: this.topK,
      minSimilarity: this.simLow,
    });

    const decision = decide(candidates, referenceCodes, {
      simHigh: this.simHigh,
      simHighSameConv: this.simHighSameConv,
      conversationId: input.conversationId,
    });

    return { ...decision, embedding, referenceCodes };
  }
}
