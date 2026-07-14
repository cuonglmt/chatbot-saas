import { Injectable, Logger, ConflictException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { JiraApiService } from './jira-api.service';
import { normalizeStatus, resolveTransition } from './jira-status.util';
import { JiraTicket } from '@prisma/client';
import { JiraTicketQueryService, PaginatedJiraTickets } from './jira-ticket-query.service';
import { TicketNotifierService } from './ticket-notifier.service';
import { SlaRiskService } from '../../modules/sla-risk/sla-risk.service';
import { CreateJiraTicketDto } from './dto/create-jira-ticket.dto';
import { UpdateJiraTicketDto } from './dto/update-jira-ticket.dto';
import { ListJiraTicketsDto } from './dto/list-jira-tickets.dto';

export { CreateJiraTicketDto, UpdateJiraTicketDto, ListJiraTicketsDto, PaginatedJiraTickets };

@Injectable()
export class JiraTicketService {
  private readonly logger = new Logger(JiraTicketService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraApi: JiraApiService,
    private readonly auditLog: AuditLogService,
    private readonly queryService: JiraTicketQueryService,
    private readonly notifier: TicketNotifierService,
    private readonly slaRisk: SlaRiskService,
  ) {}

  async create(
    organizationId: string,
    dto: CreateJiraTicketDto,
    userId: string,
  ): Promise<JiraTicket> {
    this.logger.debug(`Creating Jira ticket for org ${organizationId}: ${dto.summary}`);

    try {
      if (dto.conversationId) {
        const existing = await this.queryService.checkDuplicate(organizationId, dto.conversationId);
        if (existing) {
          throw new ConflictException(
            `Ticket already exists for conversation ${dto.conversationId}: ${existing.jiraIssueKey}`,
          );
        }
      }

      const jiraIssue = await this.jiraApi.createIssue({
        projectKey: dto.projectKey,
        summary: dto.summary,
        description: dto.description || '',
        issueType: dto.issueType,
        priority: dto.priority,
        assigneeId: dto.picIdJira,
        labels: dto.labels || ['chatbot'],
        timeRaised: dto.timeRaised || new Date(),
        timeResponse: dto.timeResponse,
        timeCompleted: dto.timeCompleted,
        teamPicId: dto.teamPicId,
        categoryId: dto.categoryId,
        ticketTypeId: dto.ticketTypeId,
        startDate: dto.startDate,
        dueDate: dto.dueDate,
      });

      // FRT deadline — chốt once at creation from the org policy (in/after-hours response
      // target, possibly "end of next business day"). Best-effort: a policy failure must
      // not block ticket creation; the breach-updater computes a fallback deadline later.
      const timeRaised = dto.timeRaised || new Date();
      let frtDeadline: Date | null = null;
      try {
        const policy = await this.slaRisk.loadPolicy(organizationId);
        frtDeadline = this.slaRisk.computeFrtDeadline(
          { timeRaised, priority: dto.priority },
          policy,
        );
      } catch (err: any) {
        this.logger.warn(`FRT deadline compute failed: ${err?.message}`);
      }
      // Tickets created already-responded (AI auto-reply sets timeResponse=timeRaised) get
      // their FRT outcome immediately. No deadline (policy failure) → leave null; the
      // breach-updater's self-healing scorer stamps it on the next run instead of guessing.
      const frtMet =
        dto.timeResponse && frtDeadline
          ? dto.timeResponse.getTime() <= frtDeadline.getTime()
          : null;

      const ticket = await this.prisma.jiraTicket.create({
        data: {
          organizationId,
          conversationId: dto.conversationId || null,
          jiraIssueKey: jiraIssue.key,
          jiraIssueId: jiraIssue.id,
          customerName: dto.customerName,
          customerIdJira: dto.customerIdJira,
          summary: dto.summary,
          description: dto.description || null,
          priority: dto.priority,
          issueType: dto.issueType || 'Task',
          // AM workflow starts new issues at "To Do"; keep the DB in the canonical vocab.
          status: 'to_do',
          picIdJira: dto.picIdJira,
          assigneeId: dto.assigneeId || null,
          customerId: dto.customerId || null,
          asmId: dto.asmId || null,
          module: dto.module || null,
          issueCategory: dto.issueCategory || null,
          issueSubCategory: dto.issueSubCategory || null,
          timeRaised,
          timeResponse: dto.timeResponse || null,
          timeCompleted: dto.timeCompleted || null,
          frtDeadline,
          frtMet,
          frtRisk: dto.timeResponse ? 'responded' : null,
          // Pending-aging clock starts at creation and is cleared on first response (AI reply or
          // human takeover). Already-responded tickets never enter the pending-too-long bucket.
          pendingAt: dto.timeResponse ? null : timeRaised,
          metadata: dto.metadata || {},
        },
      });

      const isSystemUser = !userId || userId.startsWith('system');
      if (!isSystemUser) {
        await this.auditLog.log({
          userId,
          organizationId,
          action: 'JIRA_TICKET_CREATED',
          entityType: 'jira_ticket',
          entityId: ticket.id,
          changes: { jiraIssueKey: jiraIssue.key, summary: dto.summary },
        });
      }

      this.logger.log(`Jira ticket created: ${jiraIssue.key} (DB ID: ${ticket.id})`);

      // Slack notification (best-effort; never blocks/fails creation).
      await this.notifier.notifyCreated({
        ticketId: ticket.id,
        jiraIssueKey: ticket.jiraIssueKey,
        summary: ticket.summary,
        customerName: ticket.customerName,
        priority: ticket.priority,
        module: ticket.module,
        issueCategory: ticket.issueCategory,
        description: ticket.description,
      });

      return ticket;
    } catch (error) {
      this.logger.error(`Failed to create Jira ticket:`, error);
      throw error;
    }
  }

  async list(
    organizationId: string,
    filters: ListJiraTicketsDto = {},
  ): Promise<PaginatedJiraTickets> {
    return this.queryService.list(organizationId, filters);
  }

  async findOne(organizationId: string, ticketId: string): Promise<JiraTicket> {
    return this.queryService.findOne(organizationId, ticketId);
  }

  async update(
    organizationId: string,
    ticketId: string,
    dto: UpdateJiraTicketDto,
    userId: string,
  ): Promise<JiraTicket> {
    this.logger.debug(`Updating Jira ticket ${ticketId}`);

    try {
      const existing = await this.findOne(organizationId, ticketId);

      // Resolve the status change up-front (read-only) so we fail BEFORE writing
      // anything. Otherwise a bad status would leave the Jira fields updated but the
      // DB status silently drifting out of sync (the old bug: web showed the new
      // status while Jira never moved).
      const targetStatus = dto.status ? normalizeStatus(dto.status) : undefined;
      let targetTransition: { id: string } | null = null;
      if (
        targetStatus &&
        targetStatus !== normalizeStatus(existing.status) &&
        targetStatus !== 'escalated' // internal-only status, has no Jira transition
      ) {
        const transitions = await this.jiraApi.getTransitions(existing.jiraIssueKey);
        targetTransition = resolveTransition(transitions, targetStatus);
        if (!targetTransition) {
          throw new BadRequestException(
            `Không chuyển được ${existing.jiraIssueKey} sang trạng thái "${dto.status}": ` +
              `Jira workflow không có transition tới trạng thái này ` +
              `(các transition khả dụng: ${transitions.map((t) => t.to.name).join(', ')}).`,
          );
        }
      }

      if (dto.summary || dto.description || dto.priority || dto.picIdJira) {
        await this.jiraApi.updateIssue(existing.jiraIssueKey, {
          summary: dto.summary,
          description: dto.description,
          priority: dto.priority,
          assigneeId: dto.picIdJira,
        });
      }

      if (targetTransition) {
        await this.jiraApi.transitionIssue(existing.jiraIssueKey, targetTransition.id);
      }

      const updated = await this.prisma.jiraTicket.update({
        where: { id: ticketId, organizationId },
        data: {
          ...(dto.summary && { summary: dto.summary }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.priority && { priority: dto.priority }),
          ...(targetStatus && { status: targetStatus }),
          ...(dto.assigneeId !== undefined && { assigneeId: dto.assigneeId }),
          ...(dto.picIdJira && { picIdJira: dto.picIdJira }),
          ...(dto.timeResponse && {
            timeResponse:
              typeof dto.timeResponse === 'string' ? new Date(dto.timeResponse) : dto.timeResponse,
          }),
          ...(dto.timeCompleted && {
            timeCompleted:
              typeof dto.timeCompleted === 'string'
                ? new Date(dto.timeCompleted)
                : dto.timeCompleted,
          }),
          ...(dto.metadata && { metadata: dto.metadata }),
          ...(dto.customerId !== undefined && { customerId: dto.customerId }),
          ...(dto.asmId !== undefined && { asmId: dto.asmId }),
          ...(dto.module !== undefined && { module: dto.module }),
          ...(dto.issueCategory !== undefined && { issueCategory: dto.issueCategory }),
          ...(dto.issueSubCategory !== undefined && { issueSubCategory: dto.issueSubCategory }),
        },
      });

      await this.auditLog.log({
        userId,
        organizationId,
        action: 'JIRA_TICKET_UPDATED',
        entityType: 'jira_ticket',
        entityId: ticketId,
        changes: dto,
      });

      this.logger.log(`Jira ticket updated: ${existing.jiraIssueKey}`);
      return updated;
    } catch (error) {
      this.logger.error(`Failed to update Jira ticket ${ticketId}:`, error);
      throw error;
    }
  }

  async delete(organizationId: string, ticketId: string, userId: string): Promise<void> {
    this.logger.debug(`Deleting Jira ticket ${ticketId}`);

    try {
      const ticket = await this.findOne(organizationId, ticketId);

      await this.prisma.jiraTicket.delete({
        where: { id: ticketId, organizationId },
      });

      await this.auditLog.log({
        userId,
        organizationId,
        action: 'JIRA_TICKET_DELETED',
        entityType: 'jira_ticket',
        entityId: ticketId,
        changes: { jiraIssueKey: ticket.jiraIssueKey },
      });

      this.logger.log(`Jira ticket deleted: ${ticket.jiraIssueKey}`);
    } catch (error) {
      this.logger.error(`Failed to delete Jira ticket ${ticketId}:`, error);
      throw error;
    }
  }

  async checkDuplicate(organizationId: string, conversationId: string): Promise<JiraTicket | null> {
    return this.queryService.checkDuplicate(organizationId, conversationId);
  }

  async syncFromJira(organizationId: string, ticketId: string): Promise<JiraTicket> {
    return this.queryService.syncFromJira(organizationId, ticketId);
  }

  async getStats(organizationId: string) {
    return this.queryService.getStats(organizationId);
  }
}
