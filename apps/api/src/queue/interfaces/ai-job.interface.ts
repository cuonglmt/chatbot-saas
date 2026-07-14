/**
 * Job interfaces for Bull queue
 * Used for AI message processing and conversation management
 */

export interface AiProcessMessageJob {
  organizationId: string;
  conversationId: string;
  /** Single message id (legacy / fallback path). */
  messageId: string;
  /**
   * Batch of buffered message ids for this conversation (debounce buffer path).
   * When present, the processor combines these into one AI request.
   * Falls back to [messageId] when absent.
   */
  messageIds?: string[];
  chatwootConversationId: number;
  chatwootInboxId: number;
  priority: number;
  metadata?: {
    slaBreachTime?: Date;
    customerVip?: boolean;
    retryCount?: number;
    urgency?: 'critical' | 'high' | 'medium' | 'low';
  };
}

export interface AiSendResponseJob {
  organizationId: string;
  conversationId: string;
  chatwootConversationId: number;
  chatwootInboxId: number;
  responseContent: string;
  confidence: number;
  aiModel: string;
  kbSources: string[];
  metadata?: {
    processingTime?: number;
    tokensUsed?: number;
  };
}

export interface EscalateConversationJob {
  organizationId: string;
  conversationId: string;
  chatwootConversationId: number;
  reason: string;
  urgency: 'high' | 'medium' | 'low';
  metadata?: {
    aiAttempts?: number;
    lastError?: string;
  };
}

export type QueueJobData = AiProcessMessageJob | AiSendResponseJob | EscalateConversationJob;

export enum QueueJobType {
  PROCESS_MESSAGE = 'process-message',
  SEND_RESPONSE = 'send-response',
  ESCALATE_CONVERSATION = 'escalate-conversation',
}

export enum QueuePriority {
  CRITICAL = 1,
  HIGH = 2,
  NORMAL = 3,
  LOW = 4,
}
