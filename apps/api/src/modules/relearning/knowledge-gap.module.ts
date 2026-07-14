import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/services/prisma.module';
import { KnowledgeGapService } from './knowledge-gap.service';

/**
 * Lightweight module exposing just KnowledgeGapService (RAG-miss ledger writer),
 * so the orchestrator can depend on it without pulling in the whole relearning
 * pairing pipeline (avoids module cycles). ZaloGroupContextService is @Global.
 */
@Module({
  imports: [PrismaModule],
  providers: [KnowledgeGapService],
  exports: [KnowledgeGapService],
})
export class KnowledgeGapModule {}
