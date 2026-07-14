export interface SearchResult {
  id: string;
  knowledgeBaseId: string;
  content: string;
  chunkIndex: number;
  similarity: number; // 0-1 range (1 = perfect match)
  metadata?: Record<string, any>;
  systemTag?: string; // KB system tag (STM, SWM, COS, Training)
}

export interface VectorSearchResult {
  results: SearchResult[];
  total: number;
  query: {
    embedding: number[];
    filters?: Record<string, any>;
    topK: number;
  };
  performanceMs: number;
}
