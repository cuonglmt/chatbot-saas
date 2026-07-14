import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VectorSearchService } from './vector-search.service';
import { PrismaService } from '../../../common/services/prisma.service';
import { EmbeddingGenerationService } from './embedding-generation.service';

describe('VectorSearchService', () => {
  let service: VectorSearchService;
  let prismaService: PrismaService;
  let embeddingService: EmbeddingGenerationService;

  const mockEmbedding = Array(1024).fill(0.1);
  const mockSearchResults = [
    {
      id: 'chunk-1',
      knowledgeBaseId: 'kb-1',
      content: 'Test content 1',
      chunkIndex: 0,
      metadata: {},
      similarity: 0.95,
    },
    {
      id: 'chunk-2',
      knowledgeBaseId: 'kb-1',
      content: 'Test content 2',
      chunkIndex: 1,
      metadata: {},
      similarity: 0.85,
    },
  ];

  beforeEach(async () => {
    const mockPrisma = {
      $queryRawUnsafe: jest.fn(),
      $queryRaw: jest.fn(),
    };

    const mockEmbeddingService = {
      generateEmbedding: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VectorSearchService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: EmbeddingGenerationService, useValue: mockEmbeddingService },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('1024') } },
      ],
    }).compile();

    service = module.get<VectorSearchService>(VectorSearchService);
    prismaService = module.get<PrismaService>(PrismaService);
    embeddingService = module.get<EmbeddingGenerationService>(EmbeddingGenerationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('searchByEmbedding', () => {
    it('should search using embedding vector', async () => {
      (prismaService.$queryRawUnsafe as jest.Mock).mockResolvedValue(mockSearchResults);

      const result = await service.searchByEmbedding('org-1', mockEmbedding);

      expect(result.results).toHaveLength(2);
      expect(result.results[0].similarity).toBe(0.95);
      expect(result.total).toBe(2);
      expect(result.performanceMs).toBeGreaterThanOrEqual(0);
      expect(prismaService.$queryRawUnsafe).toHaveBeenCalled();
    });

    it('should apply filters correctly', async () => {
      (prismaService.$queryRawUnsafe as jest.Mock).mockResolvedValue([]);

      await service.searchByEmbedding('org-1', mockEmbedding, {
        departmentId: 'dept-1',
        category: 'faq',
        minSimilarity: 0.8,
        topK: 5,
      });

      const callArgs = (prismaService.$queryRawUnsafe as jest.Mock).mock.calls[0];
      const query = callArgs[0];

      expect(query).toContain('kb.department_id');
      expect(query).toContain('kb.category');
      expect(callArgs).toContain('dept-1');
      expect(callArgs).toContain('faq');
    });

    it('should throw error for invalid embedding dimension', async () => {
      const invalidEmbedding = [0.1, 0.2]; // Only 2 dimensions

      await expect(service.searchByEmbedding('org-1', invalidEmbedding)).rejects.toThrow(
        'Invalid embedding dimension',
      );
    });
  });

  describe('searchByText', () => {
    it('should generate embedding and search', async () => {
      (embeddingService.generateEmbedding as jest.Mock).mockResolvedValue({
        embedding: mockEmbedding,
        tokenCount: 10,
        taskType: 'RETRIEVAL_QUERY',
      });
      (prismaService.$queryRawUnsafe as jest.Mock).mockResolvedValue(mockSearchResults);

      const result = await service.searchByText('org-1', 'test query');

      expect(embeddingService.generateEmbedding).toHaveBeenCalledWith('test query', {
        taskType: 'RETRIEVAL_QUERY',
      });
      expect(result.results).toHaveLength(2);
      expect(result.performanceMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe('getSimilarChunks', () => {
    it('should find similar chunks', async () => {
      (prismaService.$queryRaw as jest.Mock).mockResolvedValueOnce([{ embedding: mockEmbedding }]);
      (prismaService.$queryRawUnsafe as jest.Mock).mockResolvedValueOnce([
        ...mockSearchResults,
        {
          id: 'original-chunk',
          knowledgeBaseId: 'kb-1',
          content: 'Original',
          chunkIndex: 2,
          metadata: {},
          similarity: 1.0,
        },
      ]);

      const result = await service.getSimilarChunks('org-1', 'original-chunk', 2);

      expect(result).toHaveLength(2);
      expect(result.find((r) => r.id === 'original-chunk')).toBeUndefined();
      expect(prismaService.$queryRaw).toHaveBeenCalled();
    });

    it('should throw error if chunk not found', async () => {
      (prismaService.$queryRaw as jest.Mock).mockResolvedValue([]);

      await expect(service.getSimilarChunks('org-1', 'nonexistent', 5)).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
