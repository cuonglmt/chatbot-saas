import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/common/services/prisma.service';
import { JiraTicketService, CreateJiraTicketDto } from '@/integrations/jira/jira-ticket.service';
import { JiraApiService } from '@/integrations/jira/jira-api.service';
import { ChatwootInboxSystemService } from '@/integrations/chatwoot/chatwoot-inbox-system.service';
import { IssueData } from '@/ai-engine/conversation-analyzer.service';
import { SystemCode } from '@/integrations/zalo/zalo-groups.data';

/** Conversation context the TicketAgent needs to build a ticket DTO. */
export interface TicketContext {
  organizationId: string;
  customerName: string;
  /** Zalo group name (customer group) resolved from group_id; used for ticket attribution. */
  groupName?: string | null;
  /** Zalo group id — keys the GroupRouting table to pick the correct PIC/ASM. */
  zaloGroupId?: string | null;
  /** System code (STM/SWM/COS) parsed from the group name's leading tag; wins over LLM guess. */
  system?: SystemCode | null;
  contactChatwootId?: string | null;
  customerId?: string | null;
  asmId?: string | null;
  chatwootInboxId: number;
  chatwootConversationId: number;
  chatwootConversationDbId: string;
  firstMessageAt?: Date | null;
}

export interface CreatedTicket {
  ticketId: string | null;
  jiraIssueKey: string | null;
}

/**
 * Executes the Jira side of a Problem action (create / reopen / comment).
 * Gated on Jira being configured (JIRA_DOMAIN) — when it isn't, every method
 * is a safe no-op so the orchestrator can still populate the Problem store.
 * DTO construction mirrors ticket-scheduler.service.ts:buildTicketDto, but with
 * conversationId=null to sidestep the @@unique([org,conversationId]) + the
 * Conversation FK (chatwoot ref lives in metadata instead).
 */
@Injectable()
export class TicketAgentService {
  private readonly logger = new Logger(TicketAgentService.name);

  private readonly jiraConfigured: boolean;
  private readonly defaultPicId: string;
  private readonly systemProjectMap: Record<string, string>;
  private readonly systemTeamPicMap: Record<string, string>;
  private readonly systemPicMap: Record<string, string>;
  private readonly defaultCategoryId: string;
  private readonly defaultTicketTypeId: string;
  private readonly appUrl: string;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly jiraTicketService: JiraTicketService,
    private readonly jiraApi: JiraApiService,
    private readonly inboxSystem: ChatwootInboxSystemService,
  ) {
    this.jiraConfigured = !!this.config.get('JIRA_DOMAIN', '');
    this.defaultPicId = this.config.get('JIRA_DEFAULT_PIC_ID', '');
    const safeJson = (key: string, fallback: string) => {
      try {
        return JSON.parse(this.config.get(key, fallback));
      } catch {
        return JSON.parse(fallback);
      }
    };
    this.systemProjectMap = safeJson('JIRA_SYSTEM_PROJECT_MAP', '{"default":"AM"}');
    this.systemTeamPicMap = safeJson('JIRA_SYSTEM_TEAM_PIC_MAP', '{"default":"13097"}');
    // Per-system PIC fallback (used when a group has no explicit GroupRouting row). Empty by
    // default → falls through to JIRA_DEFAULT_PIC_ID. Keyed by system code (STM/SWM/COS).
    this.systemPicMap = safeJson('JIRA_SYSTEM_PIC_MAP', '{}');
    this.defaultCategoryId = this.config.get('JIRA_DEFAULT_CATEGORY_ID', '');
    this.defaultTicketTypeId = this.config.get('JIRA_DEFAULT_TICKET_TYPE_ID', '');
    this.appUrl = this.config.get('APP_URL', 'http://localhost:5173');
    this.logger.log(`TicketAgent: jira ${this.jiraConfigured ? 'configured' : 'NOT configured (no-op)'}`);
  }

  isJiraConfigured(): boolean {
    return this.jiraConfigured;
  }

  /** Create a new Jira ticket for an issue. No-op (returns nulls) when Jira is off.
   * `sourceContext` = the customer's verbatim messages (+ attachment links) so the ticket
   * carries the concrete error detail, not just the analyzer's abstract summary. */
  async createTicket(
    ctx: TicketContext,
    issue: IssueData,
    sourceContext?: string,
    handledBy?: 'agent' | 'staff',
  ): Promise<CreatedTicket> {
    if (!this.jiraConfigured) {
      this.logger.log(`[jira-off] would create ticket for "${issue.summary}"`);
      return { ticketId: null, jiraIssueKey: null };
    }
    try {
      const routing = await this.resolveRouting(ctx);
      const dto = this.buildDto(ctx, issue, sourceContext, routing);
      // Agent/Staff marker: a Jira label for at-a-glance visibility on the board.
      if (handledBy) {
        dto.labels = [...(dto.labels ?? []), handledBy === 'agent' ? 'ai-resolved' : 'need-staff'];
      }
      const ticket = await this.jiraTicketService.create(ctx.organizationId, dto, 'system-orchestrator');
      // …and the DB column for filtering / SLA analytics.
      if (handledBy && ticket?.id) {
        await this.prisma.jiraTicket
          .update({ where: { id: ticket.id }, data: { handledBy } })
          .catch((e: any) => this.logger.debug(`set handledBy failed: ${e?.message}`));
      }
      return { ticketId: ticket.id, jiraIssueKey: ticket.jiraIssueKey };
    } catch (err: any) {
      this.logger.error(`Jira create failed for "${issue.summary}": ${err?.message}`);
      return { ticketId: null, jiraIssueKey: null };
    }
  }

  /** Reopen a closed/resolved ticket and add a note. No-op when Jira is off or no ticket. */
  async reopenTicket(organizationId: string, ticketDbId: string, note: string): Promise<void> {
    if (!this.jiraConfigured) {
      this.logger.log(`[jira-off] would reopen ticket ${ticketDbId}`);
      return;
    }
    try {
      const ticket = await this.prisma.jiraTicket.findUnique({ where: { id: ticketDbId } });
      if (!ticket) return;
      await this.jiraTicketService.update(organizationId, ticketDbId, { status: 'to_do' }, 'system-orchestrator');
      await this.jiraApi.addComment(ticket.jiraIssueKey, note);
    } catch (err: any) {
      this.logger.error(`Jira reopen failed for ${ticketDbId}: ${err?.message}`);
    }
  }

  /**
   * "Thời gian nhận ticket" — AI branch. When the orchestrator auto-replies to the customer,
   * the ticket is received the moment the reply is delivered — timeResponse := now (this method
   * is called right after send). Using the real reply instant (not timeRaised) makes FRT reflect
   * the actual first-response latency instead of a hardcoded 0. Stamps once (skips if already
   * set, e.g. a later human assign), clears the pending-aging clock, and mirrors to Jira. Never throws.
   */
  async markAiReceived(ticketDbId: string): Promise<void> {
    if (!this.jiraConfigured) return;
    try {
      const ticket = await this.prisma.jiraTicket.findUnique({ where: { id: ticketDbId } });
      if (!ticket || ticket.timeResponse) return;
      const timeResponse = new Date();
      await this.prisma.jiraTicket.update({
        where: { id: ticketDbId },
        data: {
          timeResponse,
          pendingAt: null,
          metadata: { ...(ticket.metadata as any), aiReplied: true },
        },
      });
      await this.jiraApi.updateTimeFields(ticket.jiraIssueKey, { timeResponse });
    } catch (err: any) {
      this.logger.warn(`markAiReceived failed for ${ticketDbId}: ${err?.message}`);
    }
  }

  /** Append a comment to an existing ticket. No-op when Jira is off or no ticket. */
  async commentTicket(ticketDbId: string, comment: string): Promise<void> {
    if (!this.jiraConfigured) {
      this.logger.log(`[jira-off] would comment on ticket ${ticketDbId}`);
      return;
    }
    try {
      const ticket = await this.prisma.jiraTicket.findUnique({ where: { id: ticketDbId } });
      if (!ticket) return;
      await this.jiraApi.addComment(ticket.jiraIssueKey, comment);
    } catch (err: any) {
      this.logger.error(`Jira comment failed for ${ticketDbId}: ${err?.message}`);
    }
  }

  /** Look up the active GroupRouting row for this conversation's Zalo group (null if none). */
  private async resolveRouting(
    ctx: TicketContext,
  ): Promise<{ jiraPicId: string | null; asmUserId: string | null } | null> {
    if (!ctx.zaloGroupId) return null;
    try {
      const row = await this.prisma.groupRouting.findUnique({
        where: { zaloGroupId: ctx.zaloGroupId },
      });
      if (!row || !row.isActive || row.organizationId !== ctx.organizationId) return null;
      return { jiraPicId: row.jiraPicId, asmUserId: row.asmUserId };
    } catch (err: any) {
      this.logger.warn(`resolveRouting failed for group ${ctx.zaloGroupId}: ${err?.message}`);
      return null;
    }
  }

  private buildDto(
    ctx: TicketContext,
    issue: IssueData,
    sourceContext?: string,
    routing?: { jiraPicId: string | null; asmUserId: string | null } | null,
  ): CreateJiraTicketDto {
    // System precedence: Zalo group-name tag (deterministic) > LLM guess > inbox map > default.
    const groupSystem = ctx.system || null;
    const aiSystem = issue.system && issue.system !== 'default' ? issue.system : null;
    const inboxSystem = this.inboxSystem.resolve(String(ctx.chatwootInboxId)) || null;
    const system = groupSystem || aiSystem || inboxSystem || 'default';

    const projectKey = this.systemProjectMap[system] || this.systemProjectMap['default'] || 'AM';
    const teamPicId = this.systemTeamPicMap[system] || this.systemTeamPicMap['default'];
    const needsCustomFields = projectKey === 'AM';

    // PIC resolution: explicit GroupRouting (by Zalo group) → per-system env fallback →
    // JIRA_DEFAULT_PIC_ID. Stored in metadata.originalPicId so the Jira webhook can tell a
    // genuine human takeover (reassign away from this) from noise and stamp "Thời gian nhận
    // ticket" only then.
    const picId = routing?.jiraPicId || this.systemPicMap[system] || this.defaultPicId;
    // ASM: explicit routing wins over the customer's default ASM.
    const asmId = routing?.asmUserId || ctx.asmId || undefined;

    // Attribute the ticket to the Zalo group (customer) when known; else the individual sender.
    const summary = (
      ctx.groupName ? `${ctx.groupName} — ${issue.summary}` : `[${ctx.customerName}] ${issue.summary}`
    ).substring(0, 255);
    const convLink = `${this.appUrl}/conversations/${ctx.chatwootConversationDbId}`;
    const header = ctx.groupName
      ? `Nhóm Zalo: ${ctx.groupName}\nNgười báo: ${ctx.customerName}\n\n`
      : '';
    const description = `${header}${issue.description}${sourceContext ? `\n\n${sourceContext}` : ''}\n\nConversation: ${convLink}`;
    const priorityMap: Record<string, string> = { high: 'High', medium: 'Medium' };

    return {
      customerName: ctx.customerName,
      customerIdJira: ctx.contactChatwootId || 'unknown',
      conversationId: undefined, // null link — avoids unique([org,conversationId]) + Conversation FK
      summary,
      description,
      priority: priorityMap[issue.priority] || 'Medium',
      issueType: 'Task',
      picIdJira: picId,
      projectKey,
      labels: ['chatbot', 'orchestrator', issue.category, system.toLowerCase()].filter(Boolean),
      // Prefer the real message-arrival instant (firstMessageAt) over the LLM's free-text
      // date, which often lacks a timezone → parsed in server-local (ICT) then shifted +7h
      // by formatJiraDateTime, making "Raise" wrong by hours. LLM date is only a last resort.
      timeRaised: ctx.firstMessageAt ?? this.parseIssueDate(issue.time_raise) ?? new Date(),
      timeResponse: this.parseIssueDate(issue.time_response),
      teamPicId: needsCustomFields ? teamPicId : undefined,
      categoryId: needsCustomFields ? this.defaultCategoryId : undefined,
      ticketTypeId: needsCustomFields ? this.defaultTicketTypeId : undefined,
      startDate: new Date().toISOString().split('T')[0],
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      customerId: ctx.customerId || undefined,
      asmId,
      module: system,
      issueCategory: this.mapIssueCategory(issue.category),
      issueSubCategory: issue.issueSubCategory || undefined,
      metadata: {
        chatwootConversationId: ctx.chatwootConversationId,
        chatwootConversationDbId: ctx.chatwootConversationDbId,
        chatwootInboxId: ctx.chatwootInboxId,
        conversationUrl: convLink,
        autoCreated: true,
        originalPicId: picId,
        system,
        projectKey,
        category: issue.category,
        source: 'orchestrator',
        ...(ctx.groupName ? { zaloGroupName: ctx.groupName } : {}),
      },
    };
  }

  /**
   * Safely parse an LLM-produced date string (free-text, may be unparseable or lack a timezone
   * offset). Returns undefined for missing/invalid input so timeRaised falls back to
   * firstMessageAt/now and timeResponse stays unset instead of storing an Invalid Date.
   */
  private parseIssueDate(raw?: string | null): Date | undefined {
    if (!raw) return undefined;
    const d = new Date(raw);
    if (isNaN(d.getTime())) {
      this.logger.warn(`Unparseable issue date "${raw}", ignoring`);
      return undefined;
    }
    return d;
  }

  private mapIssueCategory(aiCategory: string): string {
    const map: Record<string, string> = {
      bug: 'Bug',
      feature_request: 'Yêu cầu',
      support: 'Hướng dẫn',
      configuration: 'Khác',
    };
    return map[aiCategory] || 'Khác';
  }
}
