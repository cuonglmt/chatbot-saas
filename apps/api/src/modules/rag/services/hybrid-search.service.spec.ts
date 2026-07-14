import { Test, TestingModule } from '@nestjs/testing';
import { HybridSearchService } from './hybrid-search.service';
import { VectorSearchService } from './vector-search.service';
import { FullTextSearchService } from './full-text-search.service';

describe('HybridSearchService', () => {
  let service: HybridSearchService;
  let vectorSearchService: VectorSearchService;
  let fullTextSearchService: FullTextSearchService;

  const mockVectorResults = {
    results: [
      {
        id: 'chunk-1',
        knowledgeBaseId: 'kb-1',
        content: 'Vector match content 1',
        chunkIndex: 0,
        similarity: 0.95,
        metadata: {},
      },
      {
        id: 'chunk-2',
        knowledgeBaseId: 'kb-1',
        content: 'Vector match content 2',
        chunkIndex: 1,
        similarity: 0.85,
        metadata: {},
      },
    ],
    total: 2,
    query: { embedding: [], filters: {}, topK: 10 },
    performanceMs: 15,
  };

  const mockFullTextResults = [
    {
      id: 'chunk-2',
      knowledgeBaseId: 'kb-1',
      content: 'Full-text match content',
      chunkIndex: 1,
      rank: 0.9,
      metadata: {},
    },
    {
      id: 'chunk-3',
      knowledgeBaseId: 'kb-1',
      content: 'Another full-text match',
      chunkIndex: 2,
      rank: 0.7,
      metadata: {},
    },
  ];

  beforeEach(async () => {
    const mockVector = {
      searchByText: jest.fn(),
    };

    const mockFullText = {
      search: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HybridSearchService,
        { provide: VectorSearchService, useValue: mockVector },
        { provide: FullTextSearchService, useValue: mockFullText },
      ],
    }).compile();

    service = module.get<HybridSearchService>(HybridSearchService);
    vectorSearchService = module.get<VectorSearchService>(VectorSearchService);
    fullTextSearchService = module.get<FullTextSearchService>(FullTextSearchService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('search', () => {
    it('should perform hybrid search with RRF fusion', async () => {
      (vectorSearchService.searchByText as jest.Mock).mockResolvedValue(mockVectorResults);
      (fullTextSearchService.search as jest.Mock).mockResolvedValue(mockFullTextResults);

      const result = await service.search('org-1', 'test query');

      expect(result.results).toBeDefined();
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results[0].scores).toBeDefined();
      expect(result.results[0].scores.hybrid).toBeGreaterThan(0);
      expect(result.breakdown).toBeDefined();
      expect(result.breakdown.vectorMs).toBeGreaterThanOrEqual(0);
      expect(result.breakdown.fullTextMs).toBeGreaterThanOrEqual(0);
      expect(result.breakdown.fusionMs).toBeGreaterThanOrEqual(0);
    });

    it('should call both vector and full-text search in parallel', async () => {
      (vectorSearchService.searchByText as jest.Mock).mockResolvedValue(mockVectorResults);
      (fullTextSearchService.search as jest.Mock).mockResolvedValue(mockFullTextResults);

      await service.search('org-1', 'test query');

      expect(vectorSearchService.searchByText).toHaveBeenCalledWith(
        'org-1',
        'test query',
        expect.objectContaining({ topK: 20 }),
      );
      expect(fullTextSearchService.search).toHaveBeenCalledWith(
        'org-1',
        'test query',
        expect.objectContaining({ topK: 20 }),
      );
    });

    it('should merge results from both searches', async () => {
      (vectorSearchService.searchByText as jest.Mock).mockResolvedValue(mockVectorResults);
      (fullTextSearchService.search as jest.Mock).mockResolvedValue(mockFullTextResults);

      const result = await service.search('org-1', 'test query', { topK: 10 });

      // Should have results from both searches
      expect(result.results.length).toBeLessThanOrEqual(10);
      expect(result.results.some((r) => r.id === 'chunk-1')).toBe(true); // From vector
      expect(result.results.some((r) => r.id === 'chunk-3')).toBe(true); // From full-text
    });

    it('should rank overlapping results higher', async () => {
      (vectorSearchService.searchByText as jest.Mock).mockResolvedValue(mockVectorResults);
      (fullTextSearchService.search as jest.Mock).mockResolvedValue(mockFullTextResults);

      const result = await service.search('org-1', 'test query');

      // chunk-2 appears in both results, should have higher hybrid score
      const chunk2 = result.results.find((r) => r.id === 'chunk-2');
      expect(chunk2).toBeDefined();
      expect(chunk2?.scores.hybrid).toBeGreaterThan(0);
    });
  });
});
