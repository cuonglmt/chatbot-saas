import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../common/services/prisma.service';
import { SYSTEM_CODES } from '../../../common/system-codes';

export interface FullTextResult {
  id: string;
  knowledgeBaseId: string;
  content: string;
  chunkIndex: number;
  rank: number;
  metadata?: Record<string, any>;
}

export interface FullTextSearchOptions {
  topK?: number;
  minRank?: number;
  departmentId?: string;
  category?: string;
  system?: string; // COS, STM, SWM - filter by tags (mirror VectorSearchService)
  excludeSystem?: string;
}

@Injectable()
export class FullTextSearchService {
  private readonly logger = new Logger(FullTextSearchService.name);
  private readonly TEXT_CONFIG = 'vietnamese';
  private readonly DEFAULT_TOP_K = 20;
  private readonly DEFAULT_MIN_RANK = 0.01;

  constructor(private prisma: PrismaService) {}

  async search(
    organizationId: string,
    queryText: string,
    options: FullTextSearchOptions = {},
  ): Promise<FullTextResult[]> {
    const startTime = Date.now();
    const {
      topK = this.DEFAULT_TOP_K,
      minRank = this.DEFAULT_MIN_RANK,
      departmentId,
      category,
      system,
      excludeSystem,
    } = options;

    // Build WHERE clause. organization_id/department_id are uuid columns — the params
    // arrive as text, so they MUST be cast (::uuid) or Postgres throws 42883
    // "operator does not exist: uuid = text" (this made FTS — and thus hybrid — always fail).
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

    // System-tag filter — MUST mirror VectorSearchService (vector-search.service.ts) or hybrid
    // fusion leaks cross-system KB (the FTS leg would return STM/SWM/COS chunks the vector leg
    // filtered out). 'default'/empty = no scope. Canonical code: this system + system-agnostic
    // KB (no canonical tag / NULL tags), excluding other systems. SYSTEM_CODES are trusted
    // constants so inlining them carries no injection risk.
    if (system && system !== 'default') {
      if ((SYSTEM_CODES as readonly string[]).includes(system)) {
        const codesLiteral = SYSTEM_CODES.map((c) => `'${c}'`).join(', ');
        filters.push(
          `($${paramIndex} = ANY(kb.tags) OR kb.tags IS NULL OR NOT (kb.tags && ARRAY[${codesLiteral}]))`,
        );
        params.push(system);
        paramIndex++;
      } else {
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

    // Add query parameters
    const queryParam = `$${paramIndex}`;
    params.push(queryText);
    paramIndex++;

    const minRankParam = `$${paramIndex}`;
    params.push(minRank);
    paramIndex++;

    const topKParam = `$${paramIndex}`;
    params.push(topK);

    // Full-text search query with BM25-like ranking (ts_rank_cd)
    const query = `
      SELECT
        kc.id,
        kc.knowledge_base_id AS "knowledgeBaseId",
        kc.content,
        kc.chunk_index AS "chunkIndex",
        kc.metadata,
        ts_rank_cd(
          to_tsvector('${this.TEXT_CONFIG}', kc.content),
          plainto_tsquery('${this.TEXT_CONFIG}', ${queryParam}),
          32 /* normalization flag: divide by document length */
        ) AS rank
      FROM knowledge_chunks kc
      INNER JOIN knowledge_base kb ON kc.knowledge_base_id = kb.id
      WHERE ${filters.join(' AND ')}
        AND kb.is_active = true
        AND kb.processing_status = 'indexed'
        AND to_tsvector('${this.TEXT_CONFIG}', kc.content) @@
            plainto_tsquery('${this.TEXT_CONFIG}', ${queryParam})
      ORDER BY rank DESC
      LIMIT ${topKParam}
    `;

    this.logger.debug(`Full-text search query: "${queryText}"`);

    const results = await this.prisma.$queryRawUnsafe<any[]>(query, ...params);

    // Filter by minimum rank
    const filteredResults: FullTextResult[] = results
      .filter((row) => Number(row.rank) >= minRank)
      .map((row) => ({
        id: row.id,
        knowledgeBaseId: row.knowledgeBaseId,
        content: row.content,
        chunkIndex: row.chunkIndex,
        rank: Number(row.rank),
        metadata: row.metadata,
      }));

    const performanceMs = Date.now() - startTime;
    this.logger.log(
      `Full-text search completed: ${filteredResults.length} results in ${performanceMs}ms (query: "${queryText}")`,
    );

    return filteredResults;
  }
}
