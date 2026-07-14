import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';
import { ChatwootConversationDto } from './dto/chatwoot-webhook-event.dto';

@Injectable()
export class ChatwootConversationService {
  private readonly logger = new Logger(ChatwootConversationService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Find or create Chatwoot conversation
   * Uses chatwootConversationId as unique identifier
   */
  async findOrCreate(
    organizationId: string,
    contactId: string,
    conversationDto: ChatwootConversationDto,
  ) {
    this.logger.debug(
      `Conversation DTO: id=${conversationDto?.id}, inbox_id=${conversationDto?.inbox_id}`,
    );
    const chatwootConversationId = conversationDto.id.toString();

    try {
      // Use upsert to prevent race conditions on concurrent webhooks
      const conversation = await this.prisma.chatwootConversation.upsert({
        where: { chatwootConversationId },
        update: {
          status: conversationDto.status,
          assigneeId: conversationDto.assignee_id?.toString(),
          teamId: conversationDto.team_id?.toString(),
          priority: conversationDto.priority,
          lastMessageAt: new Date(),
          customAttributes: conversationDto.custom_attributes
            ? (conversationDto.custom_attributes as any)
            : undefined,
          updatedAt: new Date(),
        },
        create: {
          organizationId,
          contactId,
          chatwootConversationId,
          chatwootInboxId: conversationDto.inbox_id.toString(),
          chatwootAccountId: conversationDto.account_id.toString(),
          status: conversationDto.status,
          assigneeId: conversationDto.assignee_id?.toString(),
          teamId: conversationDto.team_id?.toString(),
          priority: conversationDto.priority,
          firstMessageAt: new Date(),
          lastMessageAt: new Date(),
          customAttributes: conversationDto.custom_attributes || {},
        },
      });

      this.logger.debug(
        `Upserted conversation ${conversation.id} (Chatwoot ID: ${chatwootConversationId})`,
      );
      return conversation;
    } catch (error) {
      this.logger.error(`Failed to find/create conversation ${chatwootConversationId}:`, error);
      throw error;
    }
  }

  /**
   * Update conversation status
   */
  async updateStatus(conversationId: string, status: string, resolvedAt?: Date) {
    try {
      return await this.prisma.chatwootConversation.update({
        where: { id: conversationId },
        data: {
          status,
          resolvedAt: status === 'resolved' ? resolvedAt || new Date() : null,
          updatedAt: new Date(),
        },
      });
    } catch (error) {
      this.logger.error(`Failed to update conversation status ${conversationId}:`, error);
      throw error;
    }
  }

  /**
   * Get conversation by Chatwoot conversation ID
   */
  async findByChatwootId(chatwootConversationId: string) {
    return this.prisma.chatwootConversation.findUnique({
      where: { chatwootConversationId },
    });
  }

  /**
   * Get recent conversations for organization
   */
  async getRecentConversations(organizationId: string, limit = 20) {
    return this.prisma.chatwootConversation.findMany({
      where: { organizationId },
      orderBy: { lastMessageAt: 'desc' },
      take: limit,
      include: {
        contact: true,
      },
    });
  }
}
