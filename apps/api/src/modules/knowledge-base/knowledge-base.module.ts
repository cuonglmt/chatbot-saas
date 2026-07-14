import { Module } from '@nestjs/common';
import { KnowledgeBaseService } from './knowledge-base.service';
import { KnowledgeChunkService } from './knowledge-chunk.service';
import { KnowledgeBaseController } from './knowledge-base.controller';
import { KnowledgeLearningService } from './knowledge-learning.service';
import { KnowledgeLearningController } from './knowledge-learning.controller';
import { AuditLogService } from '../../common/services/audit-log.service';
import { RagModule } from '../rag/rag.module';
import { DraftJudgeService } from './draft-judge.service';
import { LlmChainService } from '../../ai-engine/llm-chain.service';

// LlmChainService is provided locally (a 2nd, stateless instance) rather than by importing
// AiEngineModule — that would create a cycle KnowledgeBase → AiEngine → Chatwoot → KnowledgeBase.
// Its only deps are ConfigService + PrismaService (both global), so a local instance is safe.
@Module({
  imports: [RagModule],
  controllers: [KnowledgeBaseController, KnowledgeLearningController],
  providers: [
    KnowledgeBaseService,
    KnowledgeChunkService,
    KnowledgeLearningService,
    AuditLogService,
    LlmChainService,
    DraftJudgeService,
  ],
  exports: [KnowledgeBaseService, KnowledgeChunkService, KnowledgeLearningService, DraftJudgeService],
})
export class KnowledgeBaseModule {}
