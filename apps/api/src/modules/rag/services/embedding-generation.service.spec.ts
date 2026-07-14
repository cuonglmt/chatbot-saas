import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { EmbeddingGenerationService } from './embedding-generation.service';
import { TaskType } from '../interfaces/embedding.interface';

describe('EmbeddingGenerationService', () => {
  let service: EmbeddingGenerationService;
  let configService: ConfigService;

  const mockEmbedContent = jest.fn();
  const mockModel = {
    embedContent: mockEmbedContent,
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmbeddingGenerationService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              const config: Record<string, string> = {
                GEMINI_API_KEY: 'test-api-key',
                GEMINI_EMBEDDING_MODEL: 'text-embedding-004',
                GEMINI_OUTPUT_DIMENSIONALITY: '1024',
              };
              return config[key];
            }),
          },
        },
      ],
    }).compile();

    service = module.get<EmbeddingGenerationService>(EmbeddingGenerationService);
    configService = module.get<ConfigService>(ConfigService);

    // Mock the model
    (service as any).model = mockModel;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('generateEmbedding', () => {
    it('should generate embedding successfully', async () => {
      const mockEmbedding = Array(1024).fill(0.1);
      mockEmbedContent.mockResolvedValue({
        embedding: { values: mockEmbedding },
      });

      const result = await service.generateEmbedding('test text');

      expect(result.embedding).toBeDefined();
      expect(result.embedding.length).toBe(1024);
      expect(result.tokenCount).toBeGreaterThan(0);
      expect(result.taskType).toBe(TaskType.RETRIEVAL_DOCUMENT);
    });

    it('should throw error for empty text', async () => {
      await expect(service.generateEmbedding('')).rejects.toThrow(BadRequestException);
      await expect(service.generateEmbedding('   ')).rejects.toThrow(BadRequestException);
    });

    it('should throw error for text exceeding max tokens', async () => {
      // Need more text to exceed 8192 tokens
      const longText = 'a '.repeat(10000); // ~10K tokens
      await expect(service.generateEmbedding(longText)).rejects.toThrow(BadRequestException);
    });

    it('should retry on failure', async () => {
      mockEmbedContent
        .mockRejectedValueOnce(new Error('Network error'))
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({
          embedding: { values: Array(1024).fill(0.1) },
        });

      const result = await service.generateEmbedding('test text');

      expect(result.embedding).toBeDefined();
      expect(mockEmbedContent).toHaveBeenCalledTimes(3);
    }, 10000); // Increase timeout for retries

    it('should throw after max retries', async () => {
      mockEmbedContent.mockRejectedValue(new Error('Network error'));

      await expect(service.generateEmbedding('test text')).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(mockEmbedContent).toHaveBeenCalledTimes(3);
    }, 10000); // Increase timeout for retries
  });

  describe('batchGenerate', () => {
    it('should generate embeddings in batch', async () => {
      const mockEmbedding = Array(1024).fill(0.1);
      mockEmbedContent.mockResolvedValue({
        embedding: { values: mockEmbedding },
      });

      const texts = ['text 1', 'text 2', 'text 3'];
      const result = await service.batchGenerate(texts);

      expect(result.embeddings.length).toBe(3);
      expect(result.failedIndices.length).toBe(0);
      expect(result.totalTokens).toBeGreaterThan(0);
    });

    it('should handle empty texts array', async () => {
      const result = await service.batchGenerate([]);

      expect(result.embeddings.length).toBe(0);
      expect(result.failedIndices.length).toBe(0);
      expect(result.totalTokens).toBe(0);
    });
  });

  describe('normalizeVector', () => {
    it('should normalize vector to unit length', () => {
      const vector = [3, 4]; // magnitude = 5
      const normalized = service.normalizeVector(vector);

      expect(normalized[0]).toBeCloseTo(0.6, 5);
      expect(normalized[1]).toBeCloseTo(0.8, 5);

      const magnitude = Math.sqrt(normalized.reduce((sum, v) => sum + v * v, 0));
      expect(magnitude).toBeCloseTo(1.0, 5);
    });

    it('should handle zero vector', () => {
      const vector = [0, 0, 0];
      const normalized = service.normalizeVector(vector);

      expect(normalized).toEqual([0, 0, 0]);
    });
  });

  describe('getRateLimitStatus', () => {
    it('should return rate limit status', () => {
      const status = service.getRateLimitStatus();

      expect(status).toHaveProperty('used');
      expect(status).toHaveProperty('limit');
      expect(status).toHaveProperty('remaining');
      expect(status.limit).toBe(1500);
    });
  });

  describe('resetRateLimit', () => {
    it('should reset rate limit counter', () => {
      service.resetRateLimit();
      const status = service.getRateLimitStatus();

      expect(status.used).toBe(0);
      expect(status.remaining).toBe(1500);
    });
  });
});
