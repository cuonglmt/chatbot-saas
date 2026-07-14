export enum TaskType {
  RETRIEVAL_DOCUMENT = 'RETRIEVAL_DOCUMENT',
  RETRIEVAL_QUERY = 'RETRIEVAL_QUERY',
  SEMANTIC_SIMILARITY = 'SEMANTIC_SIMILARITY',
  CLASSIFICATION = 'CLASSIFICATION',
}

export interface EmbeddingOptions {
  taskType?: TaskType;
  outputDimensionality?: number;
}

export interface EmbeddingResult {
  embedding: number[];
  tokenCount: number;
  taskType: TaskType;
}

export interface BatchEmbeddingResult {
  embeddings: number[][];
  totalTokens: number;
  failedIndices: number[];
}

export interface ChunkResult {
  content: string;
  index: number;
  metadata: {
    tokenCount: number;
    startToken: number;
    endToken: number;
  };
}
