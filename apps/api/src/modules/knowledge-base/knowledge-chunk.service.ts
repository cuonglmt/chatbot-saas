import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { CreateKnowledgeChunkDto } from './dto';

@Injectable()
export class KnowledgeChunkService {
  private readonly logger = new Logger(KnowledgeChunkService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Create a knowledge chunk
   */
  async create(organizationId: string, dto: CreateKnowledgeChunkDto) {
    this.logger.debug(`Creating chunk for KB: ${dto.knowledgeBaseId}, index: ${dto.chunkIndex}`);

    // Verify knowledge base exists and belongs to org
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: {
        id: dto.knowledgeBaseId,
        organizationId,
      },
    });

    if (!kb) {
      throw new NotFoundException('Knowledge base document not found');
    }

    return this.prisma.knowledgeChunk.create({
      data: {
        knowledgeBaseId: dto.knowledgeBaseId,
        organizationId,
        content: dto.content,
        chunkIndex: dto.chunkIndex,
        startOffset: dto.startOffset,
        endOffset: dto.endOffset,
        tokenCount: dto.tokenCount,
        metadata: dto.metadata || {},
      },
    });
  }

  /**
   * Bulk create chunks for a knowledge base document
   */
  async createMany(organizationId: string, chunks: CreateKnowledgeChunkDto[]) {
    this.logger.debug(`Bulk creating ${chunks.length} chunks for org: ${organizationId}`);

    if (chunks.length === 0) {
      return [];
    }

    // Verify ALL referenced knowledge bases belong to this organization
    const kbIds = [...new Set(chunks.map((c) => c.knowledgeBaseId))];
    const kbCount = await this.prisma.knowledgeBase.count({
      where: {
        id: { in: kbIds },
        organizationId,
      },
    });

    if (kbCount !== kbIds.length) {
      throw new NotFoundException('One or more knowledge base documents not found in organization');
    }

    // Create chunks in a transaction. The `embedding` column is Prisma `Unsupported("vector(1024)")`,
    // which Prisma's data API silently drops — so embeddings MUST be written via raw SQL with a
    // `::vector` cast (same pattern as ProblemStoreService).
    const createdChunks = await this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const chunk of chunks) {
        const row = await tx.knowledgeChunk.create({
          data: {
            knowledgeBaseId: chunk.knowledgeBaseId,
            organizationId,
            content: chunk.content,
            chunkIndex: chunk.chunkIndex,
            startOffset: chunk.startOffset,
            endOffset: chunk.endOffset,
            tokenCount: chunk.tokenCount,
            metadata: chunk.metadata || {},
          },
        });

        if (chunk.embedding && chunk.embedding.length > 0) {
          // Guard against NaN/Infinity: a bad value would make the ::vector cast throw and
          // abort the whole transaction (losing every chunk). Skip the embedding instead.
          if (chunk.embedding.every((n) => Number.isFinite(n))) {
            const vectorLiteral = `[${chunk.embedding.join(',')}]`;
            await tx.$executeRawUnsafe(
              `UPDATE knowledge_chunks SET embedding = $1::vector WHERE id = $2::uuid`,
              vectorLiteral,
              row.id,
            );
          } else {
            this.logger.warn(
              `Skipping embedding for chunk ${row.id}: contains non-finite values`,
            );
          }
        }
        results.push(row);
      }
      return results;
    },
      // Large documents produce dozens of chunks → 2 round-trips each. Raise the interactive
      // transaction timeout well above Prisma's 5s default so big batches don't abort (P2028).
      { timeout: parseInt(process.env.KB_CHUNK_TX_TIMEOUT_MS ?? '120000', 10), maxWait: 10000 },
    );

    this.logger.log(`Created ${createdChunks.length} chunks for KB: ${kbIds.join(', ')}`);
    return createdChunks;
  }

  /**
   * List chunks for a knowledge base document
   */
  async findByKnowledgeBase(organizationId: string, knowledgeBaseId: string) {
    this.logger.debug(`Fetching chunks for KB: ${knowledgeBaseId}`);

    return this.prisma.knowledgeChunk.findMany({
      where: {
        knowledgeBaseId,
        organizationId,
      },
      orderBy: { chunkIndex: 'asc' },
    });
  }

  /**
   * Delete all chunks for a knowledge base
   */
  async deleteByKnowledgeBase(organizationId: string, knowledgeBaseId: string) {
    this.logger.log(`Deleting all chunks for KB: ${knowledgeBaseId}`);

    await this.prisma.knowledgeChunk.deleteMany({
      where: {
        knowledgeBaseId,
        organizationId,
      },
    });

    return { success: true, message: 'All chunks deleted' };
  }
}
