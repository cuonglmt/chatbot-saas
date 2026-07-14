import { Injectable, Logger } from '@nestjs/common';
import { VectorSearchService } from './vector-search.service';
import { FullTextSearchService, FullTextResult } from './full-text-search.service';
import { SearchResult } from '../interfaces/search-result.interface';

export interface HybridSearchOptions {
  topK?: number;
  minSimilarity?: number;
  minRank?: number;
  departmentId?: string;
  category?: string;
  system?: string; // COS, STM, SWM — flows to BOTH vector + FTS legs (tenant/system scope)
  excludeSystem?: string;
  rrfK?: number; // RRF constant (default: 60)
}

export interface HybridSearchResult {
  id: string;
  knowledgeBaseId: string;
  content: string;
  chunkIndex: number;
  /** Raw cosine similarity (0-1) from the vector leg; 0 if the chunk was found by FTS only.
   *  Carried through so callers (chat.service) keep their cosine-band fallback + context filter
   *  — the RRF `scores` are tiny (~1/60) and NOT comparable to cosine. */
  vectorSimilarity: number;
  scores: {
    vector: number;
    fullText: number;
    hybrid: number;
  };
  metadata?: Record<string, any>;
}

export interface HybridSearchResponse {
  results: HybridSearchResult[];
  total: number;
  performanceMs: number;
  breakdown: {
    vectorMs: number;
    fullTextMs: number;
    fusionMs: number;
  };
}

@Injectable()
export class HybridSearchService {
  private readonly logger = new Logger(HybridSearchService.name);
  private readonly DEFAULT_RRF_K = 60;

  constructor(
    private vectorSearchService: VectorSearchService,
    private fullTextSearchService: FullTextSearchService,
  ) {}

  async search(
    organizationId: string,
    queryText: string,
    options: HybridSearchOptions = {},
  ): Promise<HybridSearchResponse> {
    const overallStart = Date.now();
    const { topK = 10, rrfK = this.DEFAULT_RRF_K, ...searchOptions } = options;

    // Execute searches in parallel
    const vectorStart = Date.now();
    const vectorPromise = this.vectorSearchService.searchByText(organizationId, queryText, {
      topK: topK * 2, // Get more results for better fusion
      ...searchOptions,
    });

    const fullTextStart = Date.now();
    const fullTextPromise = this.fullTextSearchService.search(organizationId, queryText, {
      topK: topK * 2,
      ...searchOptions,
    });

    const [vectorResults, fullTextResults] = await Promise.all([vectorPromise, fullTextPromise]);

    const vectorMs = Date.now() - vectorStart;
    const fullTextMs = Date.now() - fullTextStart;

    // Apply RRF fusion
    const fusionStart = Date.now();
    const fusedResults = this.reciprocalRankFusion(
      vectorResults.results,
      fullTextResults,
      rrfK,
      topK,
    );
    const fusionMs = Date.now() - fusionStart;

    const performanceMs = Date.now() - overallStart;

    this.logger.log(
      `Hybrid search completed in ${performanceMs}ms (vector: ${vectorMs}ms, text: ${fullTextMs}ms, fusion: ${fusionMs}ms, results: ${fusedResults.length})`,
    );

    return {
      results: fusedResults,
      total: fusedResults.length,
      performanceMs,
      breakdown: {
        vectorMs,
        fullTextMs,
        fusionMs,
      },
    };
  }

  private reciprocalRankFusion(
    vectorResults: SearchResult[],
    fullTextResults: FullTextResult[],
    k: number,
    topK: number,
  ): HybridSearchResult[] {
    // Create rank maps
    const vectorRanks = new Map<string, number>();
    vectorResults.forEach((result, index) => {
      vectorRanks.set(result.id, index + 1);
    });

    const textRanks = new Map<string, number>();
    fullTextResults.forEach((result, index) => {
      textRanks.set(result.id, index + 1);
    });

    // Get all unique chunk IDs
    const allIds = new Set([
      ...vectorResults.map((r) => r.id),
      ...fullTextResults.map((r) => r.id),
    ]);

    // Calculate RRF scores
    const rrfScores: Array<{
      id: string;
      score: number;
      vectorScore: number;
      textScore: number;
      result: SearchResult | FullTextResult;
    }> = [];

    for (const id of allIds) {
      const vectorRank = vectorRanks.get(id) || 0;
      const textRank = textRanks.get(id) || 0;

      // RRF formula: score = sum(1 / (k + rank_i))
      const vectorRRF = vectorRank > 0 ? 1 / (k + vectorRank) : 0;
      const textRRF = textRank > 0 ? 1 / (k + textRank) : 0;
      const rrfScore = vectorRRF + textRRF;

      // Get result object (prefer vector result for content)
      const result =
        vectorResults.find((r) => r.id === id) || fullTextResults.find((r) => r.id === id);

      if (result) {
        rrfScores.push({
          id,
          score: rrfScore,
          vectorScore: vectorRRF,
          textScore: textRRF,
          result,
        });
      }
    }

    // Sort by RRF score and take top-K
    rrfScores.sort((a, b) => b.score - a.score);
    const topResults = rrfScores.slice(0, topK);

    // Build hybrid results
    return topResults.map((item) => ({
      id: item.result.id,
      knowledgeBaseId: item.result.knowledgeBaseId,
      content: item.result.content,
      chunkIndex: item.result.chunkIndex,
      // `result` prefers the vector hit (see above); a SearchResult carries `similarity`, a
      // FullTextResult does not → 0 for FTS-only chunks.
      vectorSimilarity: (item.result as SearchResult).similarity ?? 0,
      scores: {
        vector: item.vectorScore,
        fullText: item.textScore,
        hybrid: item.score,
      },
      metadata: item.result.metadata,
    }));
  }
}
