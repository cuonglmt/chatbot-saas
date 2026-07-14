import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../../common/services/prisma.module';
import { AiEngineModule } from '../../ai-engine/ai-engine.module';
import { KnowledgeBaseModule } from '../knowledge-base/knowledge-base.module';
import { KnowledgeGapModule } from './knowledge-gap.module';
import { RelearningPairingService } from './relearning-pairing.service';
import { RelearningSchedulerService } from './relearning-scheduler.service';
import { RelearningProcessor } from './relearning.processor';
import { ConversationLearningService } from './conversation-learning.service';

/**
 * Relearning pairing pipeline: a @Cron scheduler enqueues jobs for open RAG-miss
 * gaps (see KnowledgeGapModule), a Bull processor pulls the ASM's answer from the
 * persisted Zalo group thread, an LLM extracts a clean Q&A pair, and the existing
 * capture() flow turns it into a /knowledge-learning draft. Gated by RELEARNING_ENABLED.
 */
@Module({
  imports: [
    ConfigModule,
    ScheduleModule,
    PrismaModule,
    AiEngineModule,
    KnowledgeBaseModule,
    KnowledgeGapModule,
    BullModule.registerQueue({ name: 'relearning' }),
  ],
  providers: [
    RelearningPairingService,
    RelearningSchedulerService,
    RelearningProcessor,
    ConversationLearningService,
  ],
})
export class RelearningModule {}
