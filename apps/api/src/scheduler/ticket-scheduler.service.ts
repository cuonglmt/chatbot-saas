import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/services/prisma.service';
import { JiraTicketService, CreateJiraTicketDto } from '../integrations/jira/jira-ticket.service';
import { ConversationAnalyzerService, IssueData } from '../ai-engine/conversation-analyzer.service';
import { ChatwootInboxSystemService } from '../integrations/chatwoot/chatwoot-inbox-system.service';
import { ZaloGroupContextService } from '../integrations/zalo/zalo-group-context.service';

export interface SchedulerStatus {
  enabled: boolean;
  lastRunAt: Date | null;
  lastRunResult: {
    processed: number;
    created: number;
    skipped: number;
    failed: number;
    duplicates: number;
  } | null;
  nextRunAt: Date | null;
  cronExpression: string;
}

@Injectable()
export class TicketSchedulerService {
  private readonly logger = new Logger(TicketSchedulerService.name);
  private enabled: boolean;
  private lastRunAt: Date | null = null;
  private lastRunResult: SchedulerStatus['lastRunResult'] = null;
  private readonly cronExpression: string;
  private readonly defaultPicId: string;
  private readonly systemProjectMap: Record<string, string>;
  private readonly systemTeamPicMap: Record<string, string>;
  private readonly systemPicMap: Record<string, string>;
  private readonly defaultCategoryId: string;
  private readonly defaultTicketTypeId: string;
  private readonly appUrl: string;
  // Inboxes handled by the real-time orchestrator — the scheduler skips these to
  // avoid creating a duplicate ticket for the same conversation.
  private readonly aiEnabledInboxes: string[];
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraTicketService: JiraTicketService,
    private readonly conversationAnalyzer: ConversationAnalyzerService,
    private readonly config: ConfigService,
    private readonly inboxSystem: ChatwootInboxSystemService,
    private readonly groupContext: ZaloGroupContextService,
  ) {
    this.enabled = this.config.get('SCHEDULER_ENABLED', 'true') === 'true';
    this.cronExpression = CronExpression.EVERY_5_MINUTES;
    this.defaultPicId = this.config.get('JIRA_DEFAULT_PIC_ID', '');
    const safeJson = (key: string, fallback: string) => {
      try {
        return JSON.parse(this.config.get(key, fallback));
      } catch {
        this.logger.warn(`Invalid JSON in ${key}, using fallback`);
        return JSON.parse(fallback);
      }
    };
    this.systemProjectMap = safeJson('JIRA_SYSTEM_PROJECT_MAP', '{"default":"AM"}');
    this.systemTeamPicMap = safeJson('JIRA_SYSTEM_TEAM_PIC_MAP', '{"default":"13097"}');
    this.systemPicMap = safeJson('JIRA_SYSTEM_PIC_MAP', '{}');
    this.defaultCategoryId = this.config.get('JIRA_DEFAULT_CATEGORY_ID', '');
    this.defaultTicketTypeId = this.config.get('JIRA_DEFAULT_TICKET_TYPE_ID', '');
    this.appUrl = this.config.get('APP_URL', 'http://localhost:5173');
    this.aiEnabledInboxes = this.config
      .get<string>('AI_ENABLED_INBOXES', '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (this.aiEnabledInboxes.length) {
      this.logger.log(
        `Scheduler will SKIP ${this.aiEnabledInboxes.length} orchestrator-owned inbox(es)`,
      );
    }
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'ticket-scheduler' })
  async handleCron() {
    if (!this.enabled || this.isRunning) return;
    this.isRunning = true;
    this.logger.log('Ticket scheduler running...');

    try {
      const result = await this.processRecentConversations();
      this.lastRunAt = new Date();
      this.lastRunResult = result;
      if (result.created > 0 || result.failed > 0) {
        this.logger.log(
          `Scheduler: ${result.created} created, ${result.skipped} skipped, ${result.duplicates} deduped, ${result.failed} failed`,
        );
      }
    } catch (error) {
      this.logger.error('Scheduler failed:', error);
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * n8n-style: Only process conversations with messages in last N minutes
   * Step 1: Get recent messages (like n8n "Lấy tin nhắn 1h")
   * Step 2: Group by conversation (like n8n "Gộp cuộc trò chuyện")
   * Step 3: LLM extract MULTIPLE issues (like n8n "Tạo issue")
   * Step 4: Dedup vs recent Jira tickets (like n8n "Check double")
   * Step 5: Create Jira tickets with correct project + team PIC
   */
  async processRecentConversations() {
    const result = { processed: 0, created: 0, skipped: 0, failed: 0, duplicates: 0 };

    // Step 1+2: Find unprocessed conversations with customer messages
    const conversations = await this.prisma.chatwootConversation.findMany({
      where: {
        status: { in: ['open', 'pending'] },
        ticketCreated: false,
        messages: { some: { senderType: 'contact' } },
        // Skip inboxes the real-time orchestrator owns (prevents double ticket creation).
        ...(this.aiEnabledInboxes.length
          ? { chatwootInboxId: { notIn: this.aiEnabledInboxes } }
          : {}),
      },
      include: {
        contact: true,
        messages: { orderBy: { createdAt: 'desc' }, take: 10 },
        organization: { select: { id: true } },
      },
      take: 20,
      orderBy: { lastMessageAt: 'desc' },
    });

    if (conversations.length === 0) return result;
    this.logger.debug(`Found ${conversations.length} recent conversations`);

    // Step 4 prep: Get recent Jira tickets for dedup (like n8n "Lấy ticket 2 ngày")
    const recentTickets = await this.getRecentTickets();

    for (const conv of conversations) {
      result.processed++;
      const customerName = conv.contact?.name || conv.contact?.phoneNumber || 'Unknown';
      const customerMessages = conv.messages.filter((m) => m.senderType === 'contact');

      if (customerMessages.length === 0) {
        result.skipped++;
        continue;
      }

      try {
        // Step 3: LLM extract multiple issues
        const analysis = await this.conversationAnalyzer.analyzeConversation(
          {
            customerName,
            messages: conv.messages.map((m) => ({
              senderType: m.senderType || 'contact',
              content: m.content || '',
              createdAt: m.createdAt,
            })),
            status: conv.status,
            priority: conv.priority,
          },
          conv.organizationId,
        );

        if (analysis.issues.length === 0) {
          await this.markProcessed(conv.id);
          result.skipped++;
          continue;
        }

        this.logger.debug(
          `Conv ${conv.chatwootConversationId}: ${analysis.issues.length} issue(s) found`,
        );

        // Look up customer/ASM from contact
        const contactRecord = conv.contact?.chatwootContactId
          ? await this.prisma.chatwootContact.findFirst({
              where: {
                organizationId: conv.organizationId,
                chatwootContactId: conv.contact.chatwootContactId,
              },
              select: { customerId: true, customer: { select: { asmId: true } } },
            })
          : null;
        const customerId = contactRecord?.customerId || null;
        const asmId = contactRecord?.customer?.asmId || null;

        // Resolve PIC/ASM routing by Zalo group, same as the orchestrator path — otherwise
        // scheduler-created tickets always land on JIRA_DEFAULT_PIC_ID and skew per-ASM SLA.
        const routing = await this.resolveRouting(conv, conv.organizationId);

        // Step 4+5: For each issue, dedup then create
        let createdAny = false;
        let hadJiraFailure = false;
        for (const issue of analysis.issues) {
          // Dedup check (like n8n "Check double")
          if (this.isDuplicate(issue, customerName, recentTickets)) {
            result.duplicates++;
            continue;
          }

          // Race condition guard
          const fresh = await this.prisma.chatwootConversation.findUnique({
            where: { id: conv.id },
          });
          if (fresh?.ticketCreated) break;

          // Build and create ticket
          const dto = this.buildTicketDto(conv, issue, customerName, customerId, asmId, routing);
          try {
            const ticket = await this.jiraTicketService.create(
              conv.organizationId,
              dto,
              'system-scheduler',
            );
            createdAny = true;
            result.created++;
            // Add to dedup list for this batch
            recentTickets.push({ summary: `[${customerName}] ${issue.summary}`, customerName });
            this.logger.log(
              `Ticket ${ticket.jiraIssueKey}: "${issue.summary}" [${issue.system}→${dto.projectKey}]`,
            );
          } catch (err: any) {
            result.failed++;
            hadJiraFailure = true;
            this.logger.error(`Failed ticket: ${err.message}`);
          }
        }

        // Mark processed unless an issue that SHOULD have become a ticket failed Jira creation.
        // (issues.length === 0 already `continue`d above.) A conversation whose issues were all
        // deduped — createdAny=false, no failures — must still be marked, otherwise it is
        // re-fetched + re-analyzed by the LLM every run forever and eventually spawns a real
        // duplicate once the original ticket ages past the dedup window.
        if (!hadJiraFailure) {
          await this.markProcessed(conv.id);
        }
        // else: at least one issue failed Jira creation → leave ticketCreated=false for retry
      } catch (err: any) {
        result.failed++;
        this.logger.error(`Conv ${conv.chatwootConversationId} failed: ${err.message}`);
      }
    }

    return result;
  }

  /**
   * Get recent open/in-progress tickets for dedup
   * Only dedup against OPEN tickets, not closed ones
   * Closed ticket = issue resolved, if customer raises again it's a NEW issue
   */
  private async getRecentTickets(): Promise<Array<{ summary: string; customerName: string }>> {
    const dedupDays = parseInt(this.config.get('SCHEDULER_DEDUP_DAYS', '3'));
    const since = new Date(Date.now() - dedupDays * 24 * 60 * 60 * 1000);
    return this.prisma.jiraTicket.findMany({
      where: {
        createdAt: { gte: since },
        status: { notIn: ['done', 'closed'] }, // Only dedup against OPEN tickets
      },
      select: { summary: true, customerName: true },
    });
  }

  /**
   * Smart dedup (inspired by n8n "Check double"):
   * 1. Extract reference codes (DI/DO/ST/PO + numbers) - exact match = definite duplicate
   * 2. Same customer + same core issue = duplicate (only within recent window)
   * 3. Generic summaries are NOT used for dedup
   */
  private isDuplicate(
    issue: IssueData,
    customerName: string,
    recentTickets: Array<{ summary: string; customerName: string }>,
  ): boolean {
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, '')
        .trim();

    // Extract reference codes from issue
    const refPattern = /(?:DI|DO|ST|THP|PO)[:\s]*\d+|\b\d{6,}\b/gi;
    const issueRefs = new Set((issue.summary + ' ' + issue.description).match(refPattern) || []);
    const issueCustNorm = norm(customerName);

    // Skip dedup for generic summaries
    const genericPatterns = ['hỏi cách', 'kiểm tra', 'yêu cầu', 'hướng dẫn', 'hỗ trợ'];
    const isGeneric =
      genericPatterns.some((p) => norm(issue.summary).includes(p)) && issueRefs.size === 0;
    if (isGeneric) return false;

    for (const ticket of recentTickets) {
      // Must be same customer
      const ticketCustNorm = norm(ticket.customerName);
      if (!ticketCustNorm.includes(issueCustNorm) && !issueCustNorm.includes(ticketCustNorm))
        continue;

      // Priority 1: Reference code match (definite duplicate)
      const ticketRefs = new Set(ticket.summary.match(refPattern) || []);
      const refOverlap = [...issueRefs].some((r) => ticketRefs.has(r));
      if (refOverlap) return true;

      // Priority 2: Same core issue (anchor-based, not just keyword)
      // Only match if both have specific anchors (module name, feature, error type)
      const issueNorm = norm(issue.summary);
      const ticketNorm = norm(ticket.summary);

      // Extract anchors: specific nouns/features (not verbs/adjectives)
      const anchors = (text: string) => {
        const words = text.split(/\s+/).filter((w) => w.length > 3);
        // Keep only likely anchors (nouns, not common verbs)
        const commonVerbs = new Set([
          'không',
          'được',
          'trên',
          'trong',
          'theo',
          'phải',
          'giúp',
          'check',
          'kiểm',
        ]);
        return words.filter((w) => !commonVerbs.has(w));
      };

      const issueAnchors = anchors(issueNorm);
      const ticketAnchors = new Set(anchors(ticketNorm));
      const anchorOverlap = issueAnchors.filter((a) => ticketAnchors.has(a));

      // Need at least 2 matching anchors to consider duplicate
      if (anchorOverlap.length >= 2) return true;
    }

    return false;
  }

  /**
   * Safely parse an LLM-produced date string. The analyzer emits free-text values that may be
   * unparseable (=> Invalid Date, which would throw at Jira create and retry forever) or lack a
   * timezone offset. Returns undefined for missing/invalid input so callers fall back cleanly.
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

  /** Map AI category to internal issueCategory */
  private mapIssueCategory(aiCategory: string): string {
    const map: Record<string, string> = {
      bug: 'Bug',
      feature_request: 'Yêu cầu',
      support: 'Hướng dẫn',
      configuration: 'Khác',
    };
    return map[aiCategory] || 'Khác';
  }

  /** Look up the active GroupRouting row for a conversation's Zalo group (null if none). */
  private async resolveRouting(
    conv: any,
    orgId: string,
  ): Promise<{ jiraPicId: string | null; asmUserId: string | null } | null> {
    try {
      const zaloGroupId = await this.groupContext.groupForConversation(conv.chatwootConversationId);
      if (!zaloGroupId) return null;
      const row = await this.prisma.groupRouting.findUnique({ where: { zaloGroupId } });
      if (!row || !row.isActive || row.organizationId !== orgId) return null;
      return { jiraPicId: row.jiraPicId, asmUserId: row.asmUserId };
    } catch (err: any) {
      this.logger.warn(`resolveRouting failed: ${err?.message}`);
      return null;
    }
  }

  /** Build Jira DTO with system-aware project + team PIC (like n8n routing) */
  private buildTicketDto(
    conv: any,
    issue: IssueData,
    customerName: string,
    customerId: string | null = null,
    asmId: string | null = null,
    routing?: { jiraPicId: string | null; asmUserId: string | null } | null,
  ): CreateJiraTicketDto {
    const aiSystem = issue.system || 'default';
    const inboxSystem = this.inboxSystem.resolve(conv.chatwootInboxId) || 'default';
    const system = aiSystem !== 'default' ? aiSystem : inboxSystem;

    const projectKey = this.systemProjectMap[system] || this.systemProjectMap['default'] || 'AM';
    const teamPicId = this.systemTeamPicMap[system] || this.systemTeamPicMap['default'];
    const needsCustomFields = projectKey === 'AM';

    // PIC precedence mirrors the orchestrator: GroupRouting → per-system env → default.
    const picId = routing?.jiraPicId || this.systemPicMap[system] || this.defaultPicId;
    // ASM: explicit routing wins over the customer's default ASM.
    const resolvedAsmId = routing?.asmUserId || asmId || undefined;

    const summary = `[${customerName}] ${issue.summary}`.substring(0, 255);
    const convLink = `${this.appUrl}/conversations/${conv.id}`;
    const description = `${issue.description}\n\nConversation: ${convLink}`;

    const priorityMap: Record<string, string> = { high: 'High', medium: 'Medium' };

    return {
      customerName,
      customerIdJira: conv.contact?.chatwootContactId || 'unknown',
      conversationId: conv.id,
      summary,
      description,
      priority: priorityMap[issue.priority] || 'Medium',
      issueType: 'Task',
      picIdJira: picId,
      projectKey,
      labels: ['chatbot', 'Test', issue.category, system.toLowerCase()].filter(Boolean),
      // Prefer the deterministic first-message time over the LLM's extracted time_raise (which
      // can hallucinate); fall back to the LLM value, then the conversation's createdAt.
      timeRaised: conv.firstMessageAt ?? this.parseIssueDate(issue.time_raise) ?? conv.createdAt,
      timeResponse: this.parseIssueDate(issue.time_response),
      teamPicId: needsCustomFields ? teamPicId : undefined,
      categoryId: needsCustomFields ? this.defaultCategoryId : undefined,
      ticketTypeId: needsCustomFields ? this.defaultTicketTypeId : undefined,
      startDate: new Date().toISOString().split('T')[0],
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      customerId: customerId || undefined,
      asmId: resolvedAsmId,
      module: system,
      issueCategory: this.mapIssueCategory(issue.category),
      issueSubCategory: issue.issueSubCategory || undefined,
      metadata: {
        chatwootConversationId: conv.chatwootConversationId,
        chatwootConversationDbId: conv.id,
        chatwootInboxId: conv.chatwootInboxId,
        conversationUrl: convLink,
        autoCreated: true,
        // The PIC the scheduler assigned at creation — lets the Jira webhook tell a genuine
        // human takeover (reassign away from this) from noise when stamping "Thời gian nhận ticket".
        originalPicId: picId,
        system,
        projectKey,
        category: issue.category,
        schedulerVersion: '4.0',
      },
    };
  }

  private async markProcessed(convId: string) {
    await this.prisma.chatwootConversation.update({
      where: { id: convId },
      data: { ticketCreated: true, ticketCreatedAt: new Date() },
    });
  }

  async triggerManually() {
    if (this.isRunning) return { error: 'Scheduler already running' };
    this.isRunning = true;
    this.logger.log('Manual trigger');
    try {
      const result = await this.processRecentConversations();
      this.lastRunAt = new Date();
      this.lastRunResult = result;
      return result;
    } finally {
      this.isRunning = false;
    }
  }

  getStatus(): SchedulerStatus {
    return {
      enabled: this.enabled,
      lastRunAt: this.lastRunAt,
      lastRunResult: this.lastRunResult,
      nextRunAt: this.enabled ? new Date(Date.now() + 5 * 60 * 1000) : null,
      cronExpression: this.cronExpression,
    };
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.logger.log(`Scheduler ${enabled ? 'enabled' : 'disabled'}`);
  }
}
