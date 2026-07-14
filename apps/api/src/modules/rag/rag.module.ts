import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../../common/services/prisma.module';
import { EmbeddingGenerationService } from './services/embedding-generation.service';
import { ChunkingService } from './services/chunking.service';
import { VectorSearchService } from './services/vector-search.service';
import { FullTextSearchService } from './services/full-text-search.service';
import { HybridSearchService } from './services/hybrid-search.service';
import { SystemDetectionService } from './services/system-detection.service';
import { RagController } from './rag.controller';

@Module({
  imports: [ConfigModule, PrismaModule],
  controllers: [RagController],
  providers: [
    EmbeddingGenerationService,
    ChunkingService,
    VectorSearchService,
    FullTextSearchService,
    HybridSearchService,
    SystemDetectionService,
  ],
  exports: [
    EmbeddingGenerationService,
    ChunkingService,
    VectorSearchService,
    FullTextSearchService,
    HybridSearchService,
    SystemDetectionService,
  ],
})
export class RagModule {}
