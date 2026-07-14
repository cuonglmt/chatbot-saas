import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';
import { ChatwootContactDto } from './dto/chatwoot-webhook-event.dto';

@Injectable()
export class ChatwootContactService {
  private readonly logger = new Logger(ChatwootContactService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Find or create Chatwoot contact
   * Uses external_id (Zalo sender_id) as unique identifier
   */
  async findOrCreate(organizationId: string, contactDto: ChatwootContactDto, inboxId: string) {
    const externalId = contactDto.identifier || contactDto.id.toString();
    const chatwootContactId = contactDto.id.toString();

    try {
      // Use upsert to prevent race conditions on concurrent webhooks
      const contact = await this.prisma.chatwootContact.upsert({
        where: {
          organizationId_externalId: {
            organizationId,
            externalId,
          },
        },
        update: {
          chatwootContactId,
          name: contactDto.name || undefined,
          email: contactDto.email || undefined,
          phoneNumber: contactDto.phone_number || undefined,
          avatarUrl: contactDto.avatar_url || undefined,
          customAttributes: contactDto.custom_attributes
            ? (contactDto.custom_attributes as any)
            : undefined,
          updatedAt: new Date(),
        },
        create: {
          organizationId,
          chatwootContactId,
          chatwootInboxId: inboxId,
          externalId,
          name: contactDto.name,
          email: contactDto.email,
          phoneNumber: contactDto.phone_number,
          avatarUrl: contactDto.avatar_url,
          customAttributes: contactDto.custom_attributes || {},
        },
      });

      this.logger.debug(`Upserted contact ${contact.id} for external_id: ${externalId}`);
      return contact;
    } catch (error) {
      this.logger.error(`Failed to find/create contact for ${externalId}:`, error);
      throw error;
    }
  }

  /**
   * Get contact by external_id
   */
  async findByExternalId(organizationId: string, externalId: string) {
    return this.prisma.chatwootContact.findUnique({
      where: {
        organizationId_externalId: {
          organizationId,
          externalId,
        },
      },
    });
  }
}
