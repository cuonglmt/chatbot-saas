import { Module } from '@nestjs/common';
import { RagModule } from '../rag/rag.module';
import { ProblemStoreService } from './services/problem-store.service';
import { ProblemMatchService } from './services/problem-match.service';

/**
 * Problem store + matching (orchestrator Phase 2). Standalone and reusable;
 * the Phase 3 orchestrator consumes these services. PrismaService and
 * ConfigModule are global; RagModule provides EmbeddingGenerationService.
 */
@Module({
  imports: [RagModule],
  providers: [ProblemStoreService, ProblemMatchService],
  exports: [ProblemStoreService, ProblemMatchService],
})
export class ProblemsModule {}
