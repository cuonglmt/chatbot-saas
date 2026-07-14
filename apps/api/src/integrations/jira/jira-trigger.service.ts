import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraTicketService } from './jira-ticket.service';
import { JiraTriggerConfigService } from './jira-trigger-config.service';
import { CreateJiraTicketDto } from './dto/create-jira-ticket.dto';
import { TriggerConfig } from './interfaces/jira-trigger.interface';

@Injectable()
export class JiraTriggerService {
  private readonly logger = new Logger(JiraTriggerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraTicketService: JiraTicketService,
    private readonly triggerConfig: JiraTriggerConfigService,
  ) {}

  async createFromConversation(
    organizationId: string,
    conversationId: string,
    triggeredBy: string,
    options?: { force?: boolean },
  ): Promise<any> {
    this.logger.debug(`Creating Jira ticket from conversation ${conversationId}`);

    try {
      const conversation = await this.prisma.conversation.findFirst({
        where: { id: conversationId, organizationId },
        include: {
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 10,
          },
        },
      });

      if (!conversation) {
        throw new BadRequestException(`Conversation ${conversationId} not found`);
      }

      const existingTicket = await this.jiraTicketService.checkDuplicate(
        organizationId,
        conversationId,
      );

      if (existingTicket && !options?.force) {
        this.logger.warn(`Ticket already exists for conversation ${conversationId}`);
        return {
          success: false,
          message: 'Ticket already exists',
          ticket: existingTicket,
        };
      }

      const config = await this.triggerConfig.getTriggerConfig(organizationId);

      if (!config.enabled && !options?.force) {
        throw new BadRequestException('Jira auto-trigger is disabled for this organization');
      }

      if (!options?.force) {
        const shouldTrigger = await this.triggerConfig.shouldCreateTicket(
          organizationId,
          conversation,
          config,
        );

        if (!shouldTrigger) {
          this.logger.debug(`Trigger conditions not met for conversation ${conversationId}`);
          return {
            success: false,
            message: 'Trigger conditions not met',
          };
        }
      }

      const ticketDto = this.buildTicketFromConversation(conversation, config);
      const ticket = await this.jiraTicketService.create(organizationId, ticketDto, triggeredBy);

      this.logger.log(
        `Jira ticket auto-created: ${ticket.jiraIssueKey} for conversation ${conversationId}`,
      );

      return {
        success: true,
        ticket,
      };
    } catch (error) {
      this.logger.error(`Failed to create ticket from conversation ${conversationId}:`, error);
      throw error;
    }
  }

  private buildTicketFromConversation(
    conversation: any,
    config: TriggerConfig,
  ): CreateJiraTicketDto {
    const { messages } = conversation;

    const customerName = conversation.customerName || 'Unknown Customer';
    const summary = `[Chatbot] ${customerName} - ${conversation.status || 'inquiry'}`;

    const messageHistory =
      messages
        ?.slice(0, 5)
        .reverse()
        .map((m: any) => `[${m.senderType || 'user'}] ${m.content}`)
        .join('\n') || 'No messages';

    const description = `
Conversation ID: ${conversation.id}
Customer: ${customerName}
Status: ${conversation.status}
Created: ${new Date(conversation.createdAt).toLocaleString()}

Recent Messages:
${messageHistory}

---
Auto-created by chatbot trigger system
    `.trim();

    return {
      conversationId: conversation.id,
      customerName,
      customerIdJira: conversation.customerId || 'unknown',
      summary,
      description,
      priority: config.ticketDefaults.priority,
      issueType: config.ticketDefaults.issueType,
      picIdJira: config.ticketDefaults.picIdJira,
      labels: [...(config.ticketDefaults.labels || []), 'auto-created', 'chatbot'],
      metadata: {
        triggeredAt: new Date().toISOString(),
        conversationStatus: conversation.status,
        aiConfidence: conversation.aiConfidence,
      },
    } as CreateJiraTicketDto;
  }

  async batchCreateTickets(
    organizationId: string,
    triggeredBy: string,
    options?: { dryRun?: boolean; limit?: number },
  ): Promise<any[]> {
    this.logger.log(`Batch ticket creation for org ${organizationId}`);

    const config = await this.triggerConfig.getTriggerConfig(organizationId);

    if (!config.enabled) {
      throw new BadRequestException('Jira auto-trigger is disabled');
    }

    const conversations = await this.prisma.conversation.findMany({
      where: {
        organizationId,
        status: { in: ['open', 'escalated', 'pending'] },
        jiraTickets: { none: {} },
      },
      include: {
        messages: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
      take: options?.limit || 50,
    });

    this.logger.debug(`Found ${conversations.length} candidate conversations`);

    const results = [];

    for (const conversation of conversations) {
      const shouldTrigger = await this.triggerConfig.shouldCreateTicket(
        organizationId,
        conversation,
        config,
      );

      if (!shouldTrigger) continue;

      if (options?.dryRun) {
        results.push({
          conversationId: conversation.id,
          action: 'would_create',
          reason: 'Trigger conditions met',
        });
      } else {
        try {
          const result = await this.createFromConversation(
            organizationId,
            conversation.id,
            triggeredBy,
          );
          results.push({
            conversationId: conversation.id,
            action: 'created',
            ticket: result.ticket,
          });
        } catch (error: any) {
          results.push({
            conversationId: conversation.id,
            action: 'failed',
            error: error?.message || 'Unknown error',
          });
        }
      }
    }

    this.logger.log(`Batch creation complete: ${results.length} tickets processed`);

    return results;
  }
}
