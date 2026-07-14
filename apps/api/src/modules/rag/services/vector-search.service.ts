import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../common/services/prisma.service';
import { EmbeddingGenerationService } from './embedding-generation.service';
import { TaskType } from '../interfaces/embedding.interface';
import { SearchResult, VectorSearchResult } from '../interfaces/search-result.interface';
import { SYSTEM_CODES } from '../../../common/system-codes';

export interface SearchOptions {
  topK?: number;
  minSimilarity?: number;
  departmentId?: string;
  category?: string;
  system?: string; // COS, STM, SWM - filter by tags
  excludeSystem?: string; // Exclude a system from results
}

@Injectable()
export class VectorSearchService {
  private readonly logger = new Logger(VectorSearchService.name);
  private readonly DEFAULT_TOP_K = 10;
  // bge-m3 (1024d) cosine for relevant Vietnamese pairs sits ~0.55–0.68 (measured on the
  // live KB 2026-07-08); 0.7 would filter out genuine matches. 0.45 keeps the relevant band.
  private readonly DEFAULT_MIN_SIMILARITY = 0.45;

  constructor(
    private prisma: PrismaService,
    private embeddingService: EmbeddingGenerationService,
    private configService: ConfigService,
  ) {}

  async searchByText(
    organizationId: string,
    queryText: string,
    options: SearchOptions = {},
  ): Promise<VectorSearchResult> {
    const startTime = Date.now();

    // 1. Generate query embedding
    const { embedding: queryEmbedding } = await this.embeddingService.generateEmbedding(queryText, {
      taskType: TaskType.RETRIEVAL_QUERY,
    });

    // 2. Search by embedding
    const result = await this.searchByEmbedding(organizationId, queryEmbedding, options);

    const performanceMs = Date.now() - startTime;
    this.logger.debug(
      `Text search completed in ${performanceMs}ms (${result.results.length} results)`,
    );

    return {
      ...result,
      performanceMs,
    };
  }

  async searchByEmbedding(
    organizationId: string,
    queryEmbedding: number[],
    options: SearchOptions = {},
  ): Promise<VectorSearchResult> {
    const startTime = Date.now();
    const {
      topK = this.DEFAULT_TOP_K,
      minSimilarity = this.DEFAULT_MIN_SIMILARITY,
      departmentId,
      category,
      system,
      excludeSystem,
    } = options;

    const expectedDim = parseInt(this.configService.get('GEMINI_OUTPUT_DIMENSIONALITY', '1024'), 10);
    if (queryEmbedding.length !== expectedDim) {
      throw new Error(
        `Invalid embedding dimension: ${queryEmbedding.length} (expected: ${expectedDim})`,
      );
    }

    // Build WHERE clause for filters
    const filters: string[] = [`kc.organization_id = $1::uuid`];
    const params: any[] = [organizationId];
    let paramIndex = 2;

    if (departmentId) {
      filters.push(`kb.department_id = $${paramIndex}::uuid`);
      params.push(departmentId);
      paramIndex++;
    }

    if (category) {
      filters.push(`kb.category = $${paramIndex}`);
      params.push(category);
      paramIndex++;
    }

    // 'default' (and empty) means "no system scope" → search all. Only apply a filter for a
    // concrete system value.
    if (system && system !== 'default') {
      if ((SYSTEM_CODES as readonly string[]).includes(system)) {
        // Canonical system: return this system's KB + system-agnostic KB (no canonical tag at
        // all, incl. NULL tags — e.g. Training/general docs), while excluding KB that belongs to
        // ANOTHER system. The excluded-systems list is DERIVED from SYSTEM_CODES (single source
        // of truth); the codes are trusted constants, so inlining them carries no injection risk.
        const codesLiteral = SYSTEM_CODES.map((c) => `'${c}'`).join(', ');
        filters.push(
          `($${paramIndex} = ANY(kb.tags) OR kb.tags IS NULL OR NOT (kb.tags && ARRAY[${codesLiteral}]))`,
        );
        params.push(system);
        paramIndex++;
      } else {
        // Non-canonical / legacy tag (e.g. an inbox mapped to a custom tag): exact match only, so
        // it can't accidentally pull in every system-agnostic doc.
        filters.push(`$${paramIndex} = ANY(kb.tags)`);
        params.push(system);
        paramIndex++;
      }
    }

    if (excludeSystem) {
      filters.push(`NOT ($${paramIndex} = ANY(kb.tags))`);
      params.push(excludeSystem);
      paramIndex++;
    }

    // Add embedding parameter
    const embeddingParam = `$${paramIndex}`;
    params.push(JSON.stringify(queryEmbedding));
    paramIndex++;

    // Add similarity threshold
    const similarityParam = `$${paramIndex}`;
    params.push(1 - minSimilarity); // Convert similarity to distance (cosine distance = 1 - similarity)
    paramIndex++;

    // Add topK
    const topKParam = `$${paramIndex}`;
    params.push(topK);

    // Vector search query with HNSW index (includes system tag for re-ranking)
    const query = `
      SELECT
        kc.id,
        kc.knowledge_base_id AS "knowledgeBaseId",
        kc.content,
        kc.chunk_index AS "chunkIndex",
        kc.metadata,
        1 - (kc.embedding <=> ${embeddingParam}::vector) AS similarity,
        kb.tags[1] AS "systemTag"
      FROM knowledge_chunks kc
      INNER JOIN knowledge_base kb ON kc.knowledge_base_id = kb.id
      WHERE ${filters.join(' AND ')}
        AND kc.embedding IS NOT NULL
        AND kb.is_active = true
        AND kb.processing_status = 'indexed'
        AND (kc.embedding <=> ${embeddingParam}::vector) < ${similarityParam}
      ORDER BY kc.embedding <=> ${embeddingParam}::vector
      LIMIT ${topKParam}
    `;

    this.logger.debug(`Executing vector search with filters: ${filters.join(', ')}`);

    const results = await this.prisma.$queryRawUnsafe<any[]>(query, ...params);

    const searchResults: SearchResult[] = results.map((row) => ({
      id: row.id,
      knowledgeBaseId: row.knowledgeBaseId,
      content: row.content,
      chunkIndex: row.chunkIndex,
      similarity: Number(row.similarity),
      metadata: row.metadata,
      systemTag: row.systemTag || undefined,
    }));

    const performanceMs = Date.now() - startTime;

    this.logger.log(
      `Vector search completed: ${searchResults.length} results in ${performanceMs}ms (topK: ${topK}, minSim: ${minSimilarity})`,
    );

    return {
      results: searchResults,
      total: searchResults.length,
      query: {
        embedding: queryEmbedding,
        filters: { departmentId, category },
        topK,
      },
      performanceMs,
    };
  }

  async getSimilarChunks(
    organizationId: string,
    chunkId: string,
    topK: number = 5,
  ): Promise<SearchResult[]> {
    // Get the chunk embedding using raw query
    const chunks = await this.prisma.$queryRaw<any[]>`
      SELECT embedding
      FROM knowledge_chunks
      WHERE id = ${chunkId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND embedding IS NOT NULL
    `;

    if (!chunks || chunks.length === 0 || !chunks[0].embedding) {
      throw new NotFoundException('Chunk not found or has no embedding');
    }

    const embedding = chunks[0].embedding as number[];

    // Search for similar chunks (excluding the original)
    const result = await this.searchByEmbedding(organizationId, embedding, {
      topK: topK + 1,
      minSimilarity: 0.5,
    });

    // Filter out the original chunk
    return result.results.filter((r) => r.id !== chunkId).slice(0, topK);
  }
}
