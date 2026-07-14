import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';

/**
 * Chatwoot API Action Service
 * Handles outbound mutation calls: sending messages, assignments, status updates, labels.
 * For read/query operations, see ChatwootApiQueryService.
 */
@Injectable()
export class ChatwootApiService {
  private readonly logger = new Logger(ChatwootApiService.name);
  private readonly httpClient: AxiosInstance;
  private readonly baseUrl: string;
  private readonly apiToken: string;
  private readonly accountId: string;

  constructor(private configService: ConfigService) {
    this.baseUrl = this.configService.get('CHATWOOT_API_BASE_URL', 'https://app.chatwoot.com');
    this.apiToken = this.configService.get('CHATWOOT_API_TOKEN', '');
    this.accountId = this.configService.get('CHATWOOT_ACCOUNT_ID', '1');

    this.httpClient = axios.create({
      baseURL: `${this.baseUrl}/api/v1/accounts/${this.accountId}`,
      headers: {
        api_access_token: this.apiToken,
        'Content-Type': 'application/json',
      },
      timeout: 60000, // 60s timeout for large syncs
    });

    this.logger.log(`Chatwoot API initialized: ${this.baseUrl}, account: ${this.accountId}`);
  }

  /**
   * Send message to a conversation
   */
  async sendMessage(params: {
    conversationId: number;
    content: string;
    messageType?: 'outgoing' | 'incoming';
    private?: boolean;
  }) {
    const {
      conversationId,
      content,
      messageType = 'outgoing',
      private: isPrivate = false,
    } = params;

    try {
      this.logger.debug(`Sending message to conversation ${conversationId}`);

      const response = await this.httpClient.post(`/conversations/${conversationId}/messages`, {
        content,
        message_type: messageType,
        private: isPrivate,
      });

      this.logger.log(`Message sent successfully to conversation ${conversationId}`);
      return response.data;
    } catch (error: any) {
      this.logger.error(`Failed to send message to conversation ${conversationId}:`, error.message);
      throw error;
    }
  }

  /**
   * Assign conversation to an agent
   */
  async assignConversation(params: { conversationId: number; assigneeId: number }) {
    const { conversationId, assigneeId } = params;

    try {
      this.logger.debug(`Assigning conversation ${conversationId} to agent ${assigneeId}`);

      const response = await this.httpClient.post(`/conversations/${conversationId}/assignments`, {
        assignee_id: assigneeId,
      });

      this.logger.log(`Conversation ${conversationId} assigned to agent ${assigneeId}`);
      return response.data;
    } catch (error: any) {
      this.logger.error(`Failed to assign conversation ${conversationId}:`, error.message);
      throw error;
    }
  }

  /**
   * Update conversation status
   */
  async updateConversationStatus(params: {
    conversationId: number;
    status: 'open' | 'resolved' | 'pending' | 'snoozed';
  }) {
    const { conversationId, status } = params;

    try {
      this.logger.debug(`Updating conversation ${conversationId} status to: ${status}`);

      const response = await this.httpClient.post(
        `/conversations/${conversationId}/toggle_status`,
        {
          status,
        },
      );

      this.logger.log(`Conversation ${conversationId} status updated to: ${status}`);
      return response.data;
    } catch (error: any) {
      this.logger.error(`Failed to update conversation ${conversationId} status:`, error.message);
      throw error;
    }
  }

  /**
   * Add label to conversation
   */
  async addLabel(params: { conversationId: number; labels: string[] }) {
    const { conversationId, labels } = params;

    try {
      this.logger.debug(`Adding labels to conversation ${conversationId}: ${labels.join(', ')}`);

      const response = await this.httpClient.post(`/conversations/${conversationId}/labels`, {
        labels,
      });

      this.logger.log(`Labels added to conversation ${conversationId}`);
      return response.data;
    } catch (error: any) {
      this.logger.error(`Failed to add labels to conversation ${conversationId}:`, error.message);
      throw error;
    }
  }
}
