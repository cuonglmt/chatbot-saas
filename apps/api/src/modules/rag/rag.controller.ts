import { Controller, Post, Body, UseGuards, Get, Query } from '@nestjs/common';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../modules/auth/guards/roles.guard';
import { Roles } from '../../modules/auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { VectorSearchService } from './services/vector-search.service';
import { SystemDetectionService } from './services/system-detection.service';
import { PrismaService } from '../../common/services/prisma.service';
import { SearchResult } from './interfaces/search-result.interface';

@Controller('rag')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent', 'viewer')
export class RagController {
  constructor(
    private vectorSearch: VectorSearchService,
    private systemDetection: SystemDetectionService,
    private prisma: PrismaService,
  ) {}

  /**
   * POST /api/v1/rag/search
   * If `system` is provided (from inbox mapping), filter directly.
   * Otherwise, fallback to keyword detection.
   */
  @Post('search')
  async search(
    @CurrentOrganization() orgId: string,
    @Body() body: { query: string; system?: string; topK?: number; minSimilarity?: number },
  ) {
    const { query, system, topK = 5, minSimilarity = 0.3 } = body;

    // Priority: explicit system param > keyword detection fallback
    const detection = system ? null : this.systemDetection.detect(query);
    const targetSystem = system || (
      detection?.confidence !== 'low' ? detection?.detectedSystem : undefined
    ) || undefined;

    const r = await this.vectorSearch.searchByText(orgId, query, {
      topK,
      minSimilarity: targetSystem ? 0.01 : minSimilarity,
      system: targetSystem,
    });

    const enriched = await this.enrichResults(r.results);
    this.logQuery(orgId, query, enriched).catch(() => {});

    return {
      query,
      system: targetSystem || 'all',
      systemDetection: detection ? {
        detected: detection.detectedSystem,
        confidence: detection.confidence,
        keywords: detection.matchedKeywords,
      } : undefined,
      results: enriched,
      total: enriched.length,
      performanceMs: r.performanceMs,
    };
  }

  private async enrichResults(results: SearchResult[]) {
    // Batch-fetch all KB metadata in one query
    const kbIds = [...new Set(results.map((r) => r.knowledgeBaseId))];
    const kbMap = new Map<string, { title: string; tags: string[]; category: string }>();

    if (kbIds.length > 0) {
      const kbs = await this.prisma.knowledgeBase.findMany({
        where: { id: { in: kbIds } },
        select: { id: true, title: true, tags: true, category: true },
      });
      for (const kb of kbs) {
        kbMap.set(kb.id, { title: kb.title, tags: kb.tags, category: kb.category ?? '' });
      }
    }

    return results.map((r) => {
      const kb = kbMap.get(r.knowledgeBaseId);
      return {
        content: r.content,
        similarity: r.similarity,
        chunkIndex: r.chunkIndex,
        source: {
          id: r.knowledgeBaseId,
          title: kb?.title || '',
          system: kb?.tags?.[0] || 'default',
          category: kb?.category || '',
        },
        confidence: r.similarity > 0.75 ? 'high' : r.similarity > 0.5 ? 'medium' : 'low' as const,
      };
    });
  }

  private async logQuery(orgId: string, query: string, enriched: any[]) {
    await this.prisma.kbQueryLog.create({
      data: {
        organizationId: orgId,
        kbId: enriched[0]?.source?.id ?? null,
        query: query.substring(0, 500),
        resultsCount: enriched.length,
        topScore: enriched[0]?.similarity ?? null,
      },
    });
  }

  /**
   * GET /api/v1/rag/stats
   * KB statistics
   */
  @Get('stats')
  async stats(@CurrentOrganization() orgId: string) {
    const [docs, chunks, systems] = await Promise.all([
      this.prisma.knowledgeBase.count({
        where: { organizationId: orgId, processingStatus: 'indexed' },
      }),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT count(*) as total, count(embedding) as embedded FROM knowledge_chunks WHERE organization_id = $1::uuid`,
        orgId,
      ),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT tags[1] as system, count(*)::int as docs FROM knowledge_base WHERE organization_id = $1::uuid AND processing_status = 'indexed' GROUP BY tags[1] ORDER BY docs DESC`,
        orgId,
      ),
    ]);

    return {
      docs,
      chunks: parseInt(chunks[0]?.total || '0'),
      embedded: parseInt(chunks[0]?.embedded || '0'),
      systems,
    };
  }
}
