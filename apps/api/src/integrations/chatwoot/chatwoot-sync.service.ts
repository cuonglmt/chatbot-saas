import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatwootApiQueryService } from './chatwoot-api-query.service';
import { ChatwootContactService } from './chatwoot-contact.service';
import { ChatwootConversationService } from './chatwoot-conversation.service';
import { ChatwootMessageService } from './chatwoot-message.service';

/**
 * Service to pull/sync conversations from Chatwoot to local database.
 * Handles single-inbox sync and per-conversation processing.
 * For multi-inbox orchestration, see ChatwootSyncAllService.
 */
@Injectable()
export class ChatwootSyncService {
  private readonly logger = new Logger(ChatwootSyncService.name);
  private readonly inboxOrgMapping: Record<string, string>;

  constructor(
    private configService: ConfigService,
    private apiQueryService: ChatwootApiQueryService,
    private contactService: ChatwootContactService,
    private conversationService: ChatwootConversationService,
    private messageService: ChatwootMessageService,
  ) {
    const mappingStr = this.configService.get('CHATWOOT_INBOX_ORG_MAPPING', '{}');
    this.inboxOrgMapping = JSON.parse(mappingStr);
    this.logger.log(`Initialized with ${Object.keys(this.inboxOrgMapping).length} inbox mappings`);
  }

  /** Returns the inbox-to-organization mapping config. */
  getInboxOrgMapping(): Record<string, string> {
    return this.inboxOrgMapping;
  }

  /**
   * Sync conversations from Chatwoot for a specific inbox.
   * Organization is resolved from the inbox-org mapping.
   */
  async syncConversations(
    inboxId: number,
    options: {
      limit?: number;
      status?: 'open' | 'resolved' | 'pending' | 'all';
      assigneeType?: 'me' | 'unassigned' | 'all';
    } = {},
  ) {
    const organizationId = this.inboxOrgMapping[inboxId.toString()];
    if (!organizationId) {
      throw new Error(`No organization mapping found for inbox ${inboxId}`);
    }

    return this.syncConversationsForOrg(inboxId, organizationId, options);
  }

  /**
   * Sync conversations for a specific inbox with an explicit organization ID.
   * Used by ChatwootSyncAllService for unmapped inboxes that need a default org.
   */
  async syncConversationsForOrg(
    inboxId: number,
    organizationId: string,
    options: {
      limit?: number;
      status?: 'open' | 'resolved' | 'pending' | 'all';
      assigneeType?: 'me' | 'unassigned' | 'all';
    } = {},
  ) {
    const { limit = 25, status = 'all', assigneeType = 'all' } = options;

    this.logger.log(
      `Starting sync for inbox ${inboxId} (org: ${organizationId}), limit: ${limit}, status: ${status}`,
    );

    try {
      const conversations = await this.apiQueryService.listConversations({
        inboxId,
        status,
        assigneeType,
        page: 1,
        limit,
      });

      this.logger.log(`Fetched ${conversations.length} conversations from Chatwoot`);

      let syncedCount = 0;
      let errorCount = 0;

      for (const conv of conversations) {
        try {
          await this.syncSingleConversation(organizationId, conv);
          syncedCount++;
        } catch (error) {
          this.logger.error(`Failed to sync conversation ${conv.id}:`, error);
          errorCount++;
        }
      }

      this.logger.log(
        `Sync completed: ${syncedCount} synced, ${errorCount} errors out of ${conversations.length} total`,
      );

      return {
        success: true,
        total: conversations.length,
        synced: syncedCount,
        errors: errorCount,
      };
    } catch (error) {
      this.logger.error(`Failed to sync conversations for inbox ${inboxId}:`, error);
      throw error;
    }
  }

  private async syncSingleConversation(organizationId: string, conversationData: any) {
    this.logger.debug(`Syncing conversation ${conversationData.id}`);
    this.logger.debug(`Conversation data keys: ${Object.keys(conversationData).join(', ')}`);

    const contact = conversationData.meta?.sender;
    if (!contact) {
      throw new Error(`No contact found in conversation ${conversationData.id}`);
    }

    const storedContact = await this.contactService.findOrCreate(
      organizationId,
      {
        id: contact.id,
        name: contact.name || 'Unknown',
        email: contact.email,
        phone_number: contact.phone_number,
        identifier: contact.identifier,
        avatar_url: contact.thumbnail,
        custom_attributes: contact.custom_attributes,
      } as any,
      conversationData.inbox_id.toString(),
    );

    const storedConversation = await this.conversationService.findOrCreate(
      organizationId,
      storedContact.id,
      {
        id: conversationData.id,
        inbox_id: conversationData.inbox_id,
        account_id: conversationData.account_id,
        status: conversationData.status,
        assignee_id: conversationData.meta?.assignee?.id,
        team_id: conversationData.meta?.team?.id,
        priority: conversationData.priority,
        contact: contact,
        custom_attributes: conversationData.additional_attributes,
      } as any,
    );

    const messages = await this.apiQueryService.listMessages(conversationData.id);

    this.logger.debug(
      `Fetched ${messages.length} messages for conversation ${conversationData.id}`,
    );

    let messagesSynced = 0;
    for (const msg of messages) {
      try {
        await this.messageService.createMessage(storedConversation.id, msg);
        messagesSynced++;
      } catch (error: any) {
        if (error.code === 'P2002') {
          this.logger.debug(`Message ${msg.id} already exists, skipping`);
        } else {
          throw error;
        }
      }
    }

    this.logger.debug(
      `Synced ${messagesSynced}/${messages.length} messages for conversation ${conversationData.id}`,
    );

    return {
      contactId: storedContact.id,
      conversationId: storedConversation.id,
      messagesSynced,
    };
  }
}
