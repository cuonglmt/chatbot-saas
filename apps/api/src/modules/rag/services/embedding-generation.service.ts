import {
  Injectable,
  Logger,
  InternalServerErrorException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { encode } from 'gpt-tokenizer';
import {
  TaskType,
  EmbeddingOptions,
  EmbeddingResult,
  BatchEmbeddingResult,
} from '../interfaces/embedding.interface';

@Injectable()
export class EmbeddingGenerationService {
  private readonly logger = new Logger(EmbeddingGenerationService.name);
  private readonly genAI!: GoogleGenerativeAI;
  // Note: embedContent() method not in GenerativeModel type definitions but exists at runtime
  private readonly model: any;
  private readonly outputDimensionality: number;
  private requestCount = 0;
  private readonly DAILY_LIMIT = 1500;
  private readonly BATCH_SIZE = 10;
  private readonly BATCH_DELAY_MS = 100;

  private readonly ollamaUrl: string;
  private readonly ollamaModel: string;
  private readonly useOllama: boolean;
  // Opt-in nomic task prefixes ("search_query:"/"search_document:"). Only meaningful for nomic
  // models (see applyNomicPrefix); inert for bge-m3, which is the current model.
  private readonly ollamaPrefix: boolean;

  constructor(private configService: ConfigService) {
    // Ollama (local, no rate limit) - preferred
    this.ollamaUrl = this.configService.get<string>('OLLAMA_URL', 'http://127.0.0.1:11435');
    // Default must match the vector(1024) schema. bge-m3 = 1024d (current single space);
    // nomic-embed-text = 768d and would break ingest/search if selected by accident.
    this.ollamaModel = this.configService.get<string>('OLLAMA_EMBED_MODEL', 'bge-m3');
    this.useOllama = this.configService.get<string>('EMBEDDING_PROVIDER', 'ollama') === 'ollama';
    // Default OFF: empirically the nomic English task-prefixes HURT this Vietnamese KB
    // (relevant cosine 0.76→0.66, worse separation vs noise). Opt-in only.
    this.ollamaPrefix = this.configService.get<string>('OLLAMA_EMBED_PREFIX', 'false') === 'true';

    // Gemini (fallback)
    const apiKey = this.configService.get<string>('GEMINI_API_KEY');
    if (apiKey) {
      this.genAI = new GoogleGenerativeAI(apiKey);
      const modelName =
        this.configService.get<string>('GEMINI_EMBEDDING_MODEL') || 'gemini-embedding-001';
      this.model = this.genAI.getGenerativeModel({ model: modelName });
    }

    const dimStr = this.configService.get<string>('GEMINI_OUTPUT_DIMENSIONALITY');
    this.outputDimensionality = dimStr ? parseInt(dimStr, 10) : 1024;

    this.logger.log(
      `Initialized: ${this.useOllama ? `Ollama(${this.ollamaModel}@${this.ollamaUrl})` : 'Gemini'}, dims: ${this.outputDimensionality}`,
    );
  }

  async generateEmbedding(text: string, options: EmbeddingOptions = {}): Promise<EmbeddingResult> {
    // Input validation
    if (!text || !text.trim()) {
      throw new BadRequestException('Text content cannot be empty');
    }

    const tokenCount = encode(text).length;
    if (tokenCount > 8192) {
      throw new BadRequestException(`Text too long: ${tokenCount} tokens (max: 8192)`);
    }

    const {
      taskType = TaskType.RETRIEVAL_DOCUMENT,
      outputDimensionality = this.outputDimensionality,
    } = options;

    // Ollama is the single embedding space. NEVER fall back to Gemini here: bge-m3 and Gemini
    // live in DIFFERENT vector spaces, and a Gemini vector (also 1024d) passes the dimension
    // guard while silently corrupting retrieval once written into the bge-m3 index. So on any
    // Ollama failure we fail loudly and let the caller retry Ollama — regardless of whether
    // GEMINI_API_KEY is set. (Gemini remains usable only when EMBEDDING_PROVIDER=gemini, i.e.
    // Gemini is itself the single space — the branch below.)
    if (this.useOllama) {
      try {
        return await this.generateViaOllama(text, tokenCount, taskType);
      } catch (error: any) {
        this.logger.error(`Ollama embedding failed: ${error.message}`);
        throw new InternalServerErrorException(
          `Embedding failed: Ollama unavailable (${error.message})`,
        );
      }
    }

    if (this.requestCount >= this.DAILY_LIMIT) {
      throw new InternalServerErrorException('Daily embedding generation limit reached');
    }

    // Gemini fallback with retry
    const maxRetries = 3;
    let lastError: any;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const result = await this.model.embedContent({
          content: { parts: [{ text }] },
          taskType,
          outputDimensionality,
        });

        this.requestCount++;

        const embedding = this.normalizeVector(result.embedding.values);

        this.logger.debug(
          `Generated ${outputDimensionality}d embedding via Gemini (request: ${this.requestCount}/${this.DAILY_LIMIT})`,
        );

        return {
          embedding,
          tokenCount,
          taskType,
        };
      } catch (error: any) {
        lastError = error;
        this.logger.warn(`Gemini attempt ${attempt}/${maxRetries} failed: ${error?.message}`);

        if (attempt < maxRetries) {
          const delayMs = Math.pow(2, attempt) * 1000;
          await this.delay(delayMs);
        }
      }
    }

    this.logger.error(
      `Embedding failed after ${maxRetries} attempts: ${lastError?.message}`,
      lastError?.stack,
    );
    throw new InternalServerErrorException('Failed to generate embedding after retries');
  }

  async batchGenerate(
    texts: string[],
    options: EmbeddingOptions = {},
  ): Promise<BatchEmbeddingResult> {
    const embeddings: number[][] = [];
    const failedIndices: number[] = [];
    let totalTokens = 0;

    for (let i = 0; i < texts.length; i += this.BATCH_SIZE) {
      const batch = texts.slice(i, i + this.BATCH_SIZE);

      const batchResults = await Promise.allSettled(
        batch.map((text, idx) =>
          this.generateEmbedding(text, options).then((result) => ({
            result,
            originalIndex: i + idx,
          })),
        ),
      );

      batchResults.forEach((result, batchIdx) => {
        if (result.status === 'fulfilled') {
          embeddings.push(result.value.result.embedding);
          totalTokens += result.value.result.tokenCount;
        } else {
          const originalIndex = i + batchIdx;
          failedIndices.push(originalIndex);
          this.logger.warn(`Failed to generate embedding for index ${originalIndex}`);
        }
      });

      if (i + this.BATCH_SIZE < texts.length) {
        await this.delay(this.BATCH_DELAY_MS);
      }
    }

    this.logger.log(
      `Batch completed: ${embeddings.length}/${texts.length} successful, ${failedIndices.length} failed`,
    );

    return {
      embeddings,
      totalTokens,
      failedIndices,
    };
  }

  /**
   * Prepend the nomic-embed-text task prefix. nomic was trained with these and expects
   * them; omitting them collapses queries and documents into one space, hurting
   * asymmetric retrieval. Only applied for nomic models and when enabled.
   */
  private applyNomicPrefix(text: string, taskType: TaskType): string {
    if (!this.ollamaPrefix || !/nomic/i.test(this.ollamaModel)) return text;
    const prefix =
      taskType === TaskType.RETRIEVAL_QUERY
        ? 'search_query: '
        : taskType === TaskType.CLASSIFICATION
          ? 'classification: '
          : 'search_document: '; // RETRIEVAL_DOCUMENT + SEMANTIC_SIMILARITY (symmetric)
    return prefix + text;
  }

  private async generateViaOllama(
    text: string,
    tokenCount: number,
    taskType: TaskType,
  ): Promise<EmbeddingResult> {
    const input = this.applyNomicPrefix(text.substring(0, 8000), taskType);
    const response = await fetch(`${this.ollamaUrl}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.ollamaModel, input }),
    });

    if (!response.ok) {
      throw new Error(`Ollama embed failed: ${response.status}`);
    }

    const data = await response.json();
    const embedding = this.normalizeVector(data.embeddings[0]);

    this.logger.debug(`Generated ${embedding.length}d embedding via Ollama`);

    return { embedding, tokenCount, taskType };
  }

  normalizeVector(vector: number[]): number[] {
    const magnitude = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));

    if (magnitude === 0) {
      this.logger.warn('Zero vector encountered, cannot normalize');
      return vector;
    }

    return vector.map((v) => v / magnitude);
  }

  getRateLimitStatus(): { used: number; limit: number; remaining: number } {
    return {
      used: this.requestCount,
      limit: this.DAILY_LIMIT,
      remaining: this.DAILY_LIMIT - this.requestCount,
    };
  }

  resetRateLimit(): void {
    this.requestCount = 0;
    this.logger.log('Rate limit counter reset');
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
