export interface AiResponse {
  content: string;
  confidence: number; // 0.0 - 1.0
  kbSources: string[]; // KB entry IDs
  reasoning?: string;
  metadata?: {
    model?: string;
    tokensUsed?: number;
    latencyMs?: number;
  };
}

export interface AiContextMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
}

export interface AiGenerateRequest {
  organizationId: string;
  userMessage: string;
  conversationHistory: AiContextMessage[];
  metadata?: Record<string, any>;
}
