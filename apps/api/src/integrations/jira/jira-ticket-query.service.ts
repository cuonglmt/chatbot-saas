import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraApiService } from './jira-api.service';
import { JiraTicket } from '@prisma/client';
import { ListJiraTicketsDto } from './dto/list-jira-tickets.dto';
import { normalizeStatus } from './jira-status.util';

export interface PaginatedJiraTickets {
  data: JiraTicket[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

@Injectable()
export class JiraTicketQueryService {
  private readonly logger = new Logger(JiraTicketQueryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraApi: JiraApiService,
  ) {}

  async list(
    organizationId: string,
    filters: ListJiraTicketsDto = {},
  ): Promise<PaginatedJiraTickets> {
    const {
      page = 1,
      limit = 20,
      status,
      conversationId,
      customerName,
      sortBy = 'timeRaised',
      sortOrder = 'desc',
      module,
      priority,
      issueCategory,
      asmId,
      customerId,
      slaRisk,
      search,
    } = filters;

    const skip = (page - 1) * limit;

    const where: any = { organizationId };

    if (status) where.status = normalizeStatus(status);
    if (conversationId) where.conversationId = conversationId;
    if (customerName) where.customerName = { contains: customerName, mode: 'insensitive' };
    if (module) where.module = module;
    if (priority) where.priority = priority;
    if (issueCategory) where.issueCategory = issueCategory;
    if (asmId) where.asmId = asmId;
    if (customerId) where.customerId = customerId;
    if (slaRisk) where.slaRisk = slaRisk;
    if (search) {
      where.OR = [
        { jiraIssueKey: { contains: search, mode: 'insensitive' } },
        { summary: { contains: search, mode: 'insensitive' } },
        { customerName: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [tickets, total] = await Promise.all([
      this.prisma.jiraTicket.findMany({
        where,
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: limit,
        include: {
          conversation: { select: { id: true, status: true } },
          assignee: { select: { id: true, fullName: true, email: true } },
          customer: { select: { id: true, name: true, tier: true, isVip: true } },
          asm: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.jiraTicket.count({ where }),
    ]);

    this.logger.debug(`Listed ${tickets.length} of ${total} tickets for org ${organizationId}`);

    return {
      data: tickets,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(organizationId: string, ticketId: string): Promise<JiraTicket> {
    const ticket = await this.prisma.jiraTicket.findFirst({
      where: { id: ticketId, organizationId },
      include: {
        conversation: true,
        assignee: { select: { id: true, fullName: true, email: true } },
        customer: { select: { id: true, name: true, tier: true, isVip: true } },
        asm: { select: { id: true, fullName: true } },
      },
    });

    if (!ticket) {
      throw new NotFoundException(`Jira ticket ${ticketId} not found`);
    }

    return ticket;
  }

  async checkDuplicate(organizationId: string, conversationId: string): Promise<JiraTicket | null> {
    return this.prisma.jiraTicket.findFirst({
      where: {
        organizationId,
        conversationId,
        isDuplicate: false,
      },
    });
  }

  async syncFromJira(organizationId: string, ticketId: string): Promise<JiraTicket> {
    this.logger.debug(`Syncing ticket ${ticketId} from Jira`);

    try {
      const ticket = await this.findOne(organizationId, ticketId);

      const jiraIssue = await this.jiraApi.getIssue(ticket.jiraIssueKey);

      const updated = await this.prisma.jiraTicket.update({
        where: { id: ticketId, organizationId },
        data: {
          status: normalizeStatus(jiraIssue.fields.status.name),
          picIdJira: jiraIssue.fields.assignee?.accountId || ticket.picIdJira,
        },
      });

      this.logger.log(`Ticket synced from Jira: ${ticket.jiraIssueKey}`);

      return updated;
    } catch (error) {
      this.logger.error(`Failed to sync ticket ${ticketId}:`, error);
      throw error;
    }
  }

  async getStats(organizationId: string) {
    const threeDaysAgo = new Date(Date.now() - 3 * 86400000);
    const [
      total,
      open,
      inProgress,
      completed,
      waitingCustomer,
      escalatedCount,
      slaRisk,
      breached,
      pendingTooLong,
    ] = await Promise.all([
      this.prisma.jiraTicket.count({ where: { organizationId } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: 'to_do' } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: 'in_progress' } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: { in: ['done', 'closed'] } } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: 'on_hold' } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: 'escalated' } }),
      this.prisma.jiraTicket.count({
        where: { organizationId, slaRisk: { in: ['at_risk', 'breached'] } },
      }),
      this.prisma.jiraTicket.count({ where: { organizationId, slaRisk: 'breached' } }),
      this.prisma.jiraTicket.count({
        where: { organizationId, status: 'to_do', pendingAt: { lte: threeDaysAgo } },
      }),
    ]);

    return {
      total,
      open,
      inProgress,
      completed,
      waitingCustomer,
      escalated: escalatedCount,
      slaRisk,
      breached,
      pendingTooLong,
    };
  }
}
