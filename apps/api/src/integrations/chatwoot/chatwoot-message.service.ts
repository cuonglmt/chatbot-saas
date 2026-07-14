import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';
import { ChatwootMessageDto, ChatwootAttachmentDto } from './dto/chatwoot-webhook-event.dto';

@Injectable()
export class ChatwootMessageService {
  private readonly logger = new Logger(ChatwootMessageService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Map Chatwoot message_type integer to string
   * 0 = incoming, 1 = outgoing, 2 = activity, 3 = template
   */
  private mapMessageType(messageType: number | string): string {
    if (typeof messageType === 'string') return messageType;

    const typeMap: Record<number, string> = {
      0: 'incoming',
      1: 'outgoing',
      2: 'activity',
      3: 'template',
    };

    return typeMap[messageType] || 'incoming';
  }

  /**
   * Create message with idempotency check
   * Returns existing message if already created (handles duplicate webhooks)
   */
  async createMessage(conversationId: string, messageDto: ChatwootMessageDto) {
    const chatwootMessageId = messageDto.id.toString();

    try {
      // Check for duplicate (idempotency)
      const existing = await this.prisma.chatwootMessage.findUnique({
        where: { chatwootMessageId },
      });

      if (existing) {
        this.logger.debug(`Message ${chatwootMessageId} already exists (idempotent)`);
        return existing;
      }

      // Create message
      // Map message_type (can be integer from Chatwoot API)
      const messageType = this.mapMessageType(messageDto.message_type as any);

      // sender_type can be null in API response, fallback to sender.type
      const senderType = messageDto.sender_type || (messageDto as any).sender?.type || 'contact';

      const message = await this.prisma.chatwootMessage.create({
        data: {
          conversationId,
          chatwootMessageId,
          content: messageDto.content || '',
          messageType,
          contentType: messageDto.content_type,
          senderType,
          senderId: messageDto.sender_id?.toString(),
          senderName: messageDto.sender_name,
          private: messageDto.private || false,
          createdAt: new Date(messageDto.created_at * 1000), // Unix to Date
        },
      });

      this.logger.log(`Created message ${message.id} (Chatwoot ID: ${chatwootMessageId})`);

      // Handle attachments
      if (messageDto.attachments && messageDto.attachments.length > 0) {
        await this.createAttachments(message.id, messageDto.attachments);
        this.logger.debug(
          `Created ${messageDto.attachments.length} attachments for message ${message.id}`,
        );
      }

      return message;
    } catch (error) {
      this.logger.error(`Failed to create message ${chatwootMessageId}:`, error);
      throw error;
    }
  }

  /**
   * Create attachments for a message
   */
  private async createAttachments(messageId: string, attachments: ChatwootAttachmentDto[]) {
    const attachmentData = attachments.map((att) => ({
      messageId,
      fileName: att.file_name || att.data_url?.split('/').pop() || 'unknown',
      fileType: this.getFileType(att.file_type),
      mimeType: att.file_type || 'application/octet-stream',
      fileSize: att.file_size || 0,
      fileUrl: att.data_url,
      thumbnailUrl: att.thumb_url,
    }));

    try {
      await this.prisma.attachment.createMany({
        data: attachmentData,
        skipDuplicates: true, // Skip if already exists
      });
    } catch (error) {
      this.logger.error(`Failed to create attachments for message ${messageId}:`, error);
      throw error;
    }
  }

  /**
   * Determine file type from MIME type
   */
  private getFileType(mimeType?: string): string {
    if (!mimeType) return 'file';
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('audio/')) return 'audio';
    return 'file';
  }

  /**
   * Get recent messages for a conversation
   */
  async getConversationMessages(conversationId: string, limit = 50) {
    return this.prisma.chatwootMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        attachments: true,
      },
    });
  }

  /**
   * Get message by Chatwoot message ID
   */
  async findByChatwootId(chatwootMessageId: string) {
    return this.prisma.chatwootMessage.findUnique({
      where: { chatwootMessageId },
      include: {
        attachments: true,
      },
    });
  }
}
