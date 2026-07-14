import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';

/**
 * Chatwoot API Query Service
 * Handles read/query operations: listing conversations, messages, and inboxes.
 */
@Injectable()
export class ChatwootApiQueryService {
  private readonly logger = new Logger(ChatwootApiQueryService.name);
  private readonly httpClient: AxiosInstance;

  constructor(private configService: ConfigService) {
    const baseUrl = this.configService.get('CHATWOOT_API_BASE_URL', 'https://app.chatwoot.com');
    const apiToken = this.configService.get('CHATWOOT_API_TOKEN', '');
    const accountId = this.configService.get('CHATWOOT_ACCOUNT_ID', '1');

    this.httpClient = axios.create({
      baseURL: `${baseUrl}/api/v1/accounts/${accountId}`,
      headers: {
        api_access_token: apiToken,
        'Content-Type': 'application/json',
      },
      timeout: 60000,
    });
  }

  /**
   * List conversations from Chatwoot
   */
  async listConversations(params: {
    inboxId?: number;
    status?: 'open' | 'resolved' | 'pending' | 'snoozed' | 'all';
    assigneeType?: 'me' | 'unassigned' | 'all';
    page?: number;
    limit?: number;
  }) {
    const { inboxId, status = 'all', assigneeType = 'all', page = 1, limit = 25 } = params;

    try {
      this.logger.debug(
        `Fetching conversations: inbox=${inboxId}, status=${status}, page=${page}, limit=${limit}`,
      );

      if (status === 'all') {
        return this.fetchAllStatusConversations({ inboxId, assigneeType, page, limit });
      }

      const queryParams = this.buildConversationQueryParams({
        status,
        inboxId,
        assigneeType,
        page,
      });

      const response = await this.httpClient.get(`/conversations?${queryParams.toString()}`);
      const conversations = response.data.data.payload || [];
      this.logger.log(`Fetched ${conversations.length} conversations`);

      return conversations.slice(0, limit);
    } catch (error: any) {
      this.logger.error('Failed to fetch conversations:', error.message);
      throw error;
    }
  }

  /**
   * List messages in a conversation
   */
  async listMessages(conversationId: number) {
    try {
      this.logger.debug(`Fetching messages for conversation ${conversationId}`);

      const response = await this.httpClient.get(`/conversations/${conversationId}/messages`);

      const messages = response.data.payload || response.data || [];
      this.logger.log(`Fetched ${messages.length} messages for conversation ${conversationId}`);

      return messages;
    } catch (error: any) {
      this.logger.error(
        `Failed to fetch messages for conversation ${conversationId}:`,
        error.message,
      );
      throw error;
    }
  }

  /**
   * List all inboxes in the account
   */
  async listInboxes() {
    try {
      this.logger.debug('Fetching all inboxes');

      const response = await this.httpClient.get('/inboxes');

      const inboxes = response.data.payload || response.data || [];
      this.logger.log(`Fetched ${inboxes.length} inboxes`);

      return inboxes;
    } catch (error: any) {
      this.logger.error('Failed to fetch inboxes:', error.message);
      throw error;
    }
  }

  private async fetchAllStatusConversations(params: {
    inboxId?: number;
    assigneeType: string;
    page: number;
    limit: number;
  }) {
    const { inboxId, assigneeType, page, limit } = params;
    const allConversations = [];
    const statuses: Array<'open' | 'resolved' | 'pending' | 'snoozed'> = [
      'open',
      'resolved',
      'pending',
      'snoozed',
    ];

    for (const s of statuses) {
      const queryParams = this.buildConversationQueryParams({
        status: s,
        inboxId,
        assigneeType,
        page,
      });

      try {
        const response = await this.httpClient.get(`/conversations?${queryParams.toString()}`);
        const conversations = response.data.data.payload || [];
        allConversations.push(...conversations);
      } catch (error: any) {
        this.logger.warn(`Failed to fetch ${s} conversations:`, error.message);
      }
    }

    this.logger.log(`Fetched ${allConversations.length} conversations from all statuses`);
    return allConversations.slice(0, limit);
  }

  private buildConversationQueryParams(params: {
    status: string;
    inboxId?: number;
    assigneeType: string;
    page: number;
  }): URLSearchParams {
    const { status, inboxId, assigneeType, page } = params;
    return new URLSearchParams({
      page: page.toString(),
      status,
      ...(inboxId && { inbox_id: inboxId.toString() }),
      ...(assigneeType !== 'all' && { assignee_type: assigneeType }),
    });
  }
}
