import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '@/common/services/prisma.service';
import { ConversationAnalyzerService, IssueData } from '@/ai-engine/conversation-analyzer.service';
import { ChatService } from '@/ai-engine/chat.service';
import { ProblemMatchService } from '@/modules/problems/services/problem-match.service';
import { ProblemStoreService } from '@/modules/problems/services/problem-store.service';
import { ChatwootApiService } from '@/integrations/chatwoot/chatwoot-api.service';
import { ChatwootMessageService } from '@/integrations/chatwoot/chatwoot-message.service';
import { TicketAgentService, TicketContext } from './ticket-agent.service';
import { RouterAgentService } from './router-agent.service';
import { OrchestratorTraceService, TraceStep } from './orchestrator-trace.service';
import { ContextAgentService } from './context-agent.service';
import { EmailIntakeAgentService } from './email-intake-agent.service';
import { KnowledgeGapService } from '@/modules/relearning/knowledge-gap.service';
import { aggregateReply, ReplyPart } from '../orchestrator.aggregate';
import { cleanEmailBody } from '../orchestrator.email';
import { parseSystemFromGroupName } from '@/integrations/zalo/zalo-groups.data';
import { ZaloChatwootBridgeService } from '@/integrations/zalo/zalo-chatwoot-bridge.service';
import { ZaloTokenService } from '@/integrations/zalo/zalo-token.service';
import { TicketConfirmationService } from './ticket-confirmation.service';

export interface OrchestratorJob {
  organizationId: string;
  conversationId: string; // ChatwootConversation.id (DB)
  chatwootConversationId: number;
  chatwootInboxId: number;
  messageId: string;
  messageIds?: string[];
  priority: number;
}

const CONFIDENCE_SCORE: Record<string, number> = {
  high: 0.9,
  medium: 0.7,
  low: 0.4,
  no_match: 0.1,
};

/** Trace data assembled in process() and recorded inside deliver(). */
interface DeliverTrace {
  mode: 'live';
  inputMessages: Array<{ senderType: string; content: string }>;
  segmentation: {
    issueCount: number;
    issues: Array<{ summary: string; system: string; category: string; priority: string }>;
  };
  steps: TraceStep[];
  startedAt: number;
}

/**
 * Tier-1 deterministic orchestrator: segment a buffered batch into issues,
 * match each against the Problem store (new/append/reopen), execute the ticket
 * action (Jira gated), generate a RAG reply per issue, aggregate, and send.
 */
@Injectable()
export class OrchestratorService {
  private readonly logger = new Logger(OrchestratorService.name);
  private readonly autoReplyEnabled: boolean;
  private readonly autoReplyInboxes: Set<number>;
  private readonly autoReplyGroups: Set<string>;
  private readonly confidenceThreshold: number;
  private readonly contextMessages: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly analyzer: ConversationAnalyzerService,
    private readonly chat: ChatService,
    private readonly match: ProblemMatchService,
    private readonly store: ProblemStoreService,
    private readonly ticketAgent: TicketAgentService,
    private readonly chatwootApi: ChatwootApiService,
    private readonly messageService: ChatwootMessageService,
    private readonly router: RouterAgentService,
    private readonly trace: OrchestratorTraceService,
    private readonly contextAgent: ContextAgentService,
    private readonly emailIntake: EmailIntakeAgentService,
    private readonly knowledgeGap: KnowledgeGapService,
    // Optional so the plain-constructor unit tests (which pass positional mocks)
    // still build; Nest injects the real services at runtime via ZaloModule.
    private readonly zaloBridge?: ZaloChatwootBridgeService,
    private readonly zaloToken?: ZaloTokenService,
    private readonly ticketConfirm?: TicketConfirmationService,
  ) {
    this.autoReplyEnabled = this.config.get('AI_AUTO_REPLY_ENABLED', 'false') === 'true';
    // Per-inbox auto-reply pilot list (CSV of Chatwoot inbox ids). Empty = purely the
    // global flag; global true still wins everywhere. Lets us flip auto-reply on for
    // ONE inbox once its shadow-eval numbers justify it.
    this.autoReplyInboxes = new Set(
      this.config
        .get<string>('AI_AUTO_REPLY_INBOXES', '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
    );
    if (this.autoReplyInboxes.size) {
      this.logger.log(`Auto-reply enabled per-inbox: [${[...this.autoReplyInboxes].join(', ')}]`);
    }
    // Per-Zalo-group pilot list (CSV of zalo group ids, e.g. the [STM] TEST group).
    // Finer-grained than per-inbox: all Zalo groups share one Chatwoot inbox.
    this.autoReplyGroups = new Set(
      this.config
        .get<string>('AI_AUTO_REPLY_GROUPS', '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    if (this.autoReplyGroups.size) {
      this.logger.log(`Auto-reply enabled per-group: [${[...this.autoReplyGroups].join(', ')}]`);
    }
    this.confidenceThreshold = parseFloat(this.config.get('AI_CONFIDENCE_THRESHOLD', '0.70'));
    // Default 8 (was 15): the window feeds every LLM prompt in the run and the extra
    // history was mostly quota burn on TPD-limited providers. Env-overridable.
    this.contextMessages = parseInt(this.config.get('ORCH_CONTEXT_MESSAGES', '8'), 10);
  }

  async process(job: OrchestratorJob) {
    const { organizationId, conversationId, chatwootConversationId, chatwootInboxId } = job;
    const ids = job.messageIds?.length ? job.messageIds : [job.messageId];
    const startedAt = Date.now();

    const conversation = await this.prisma.chatwootConversation.findUnique({
      where: { id: conversationId },
      include: { contact: { include: { customer: true } } },
    });
    if (!conversation) {
      this.logger.warn(`Conversation ${conversationId} not found; skipping`);
      return { success: false, reason: 'conversation_not_found' };
    }

    const customerName = conversation.contact?.name || 'Khách hàng';
    // Resolve the Zalo group name (id→name from docs/group-zalo.xlsx) for proper ticket
    // attribution to the customer group rather than the individual sender.
    const { groupId: zaloGroupId, groupName } = await this.contextAgent.resolveGroup(
      chatwootConversationId,
    );
    // Deterministic system code from the group-name tag ([STM]/[SWM]/…) — wins over the LLM
    // guess for both Jira routing and RAG scoping. null when unknown → fallback downstream.
    const groupSystem = parseSystemFromGroupName(groupName);
    const ctx: TicketContext = {
      organizationId,
      customerName,
      groupName,
      zaloGroupId,
      system: groupSystem,
      contactChatwootId: conversation.contact?.chatwootContactId,
      customerId: conversation.contact?.customerId ?? null,
      asmId: conversation.contact?.customer?.asmId ?? null,
      chatwootInboxId,
      chatwootConversationId,
      chatwootConversationDbId: conversationId,
      firstMessageAt: conversation.firstMessageAt,
    };

    // Recent window (chronological) used ONLY as chat-history context.
    const recentDesc = await this.prisma.chatwootMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: this.contextMessages,
    });
    const recent = recentDesc.reverse();
    const history = recent.map((m) => ({
      role: (m.senderType === 'contact' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: m.content || '',
    }));

    // Segment ONLY the freshly-flushed batch (not the whole window). A later flush
    // must not re-extract an issue already handled in an earlier batch — that would
    // create duplicate Problems/Jira tickets (the gray-zone dedup is not a guarantee).
    const batch = await this.prisma.chatwootMessage.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: 'asc' },
      include: { attachments: { select: { id: true, fileUrl: true, fileType: true, fileName: true } } },
    });
    const batchHasContact = batch.some((m) => (m.senderType ?? 'contact') === 'contact');

    // Email channel: strip quoted reply history + signatures from each message before analysis,
    // so the analyzer/ticket see only what the customer wrote in THIS reply (not old quoted text).
    const isEmail = this.emailIntake.isEmailInbox(String(chatwootInboxId));
    if (isEmail) {
      for (const m of batch) m.content = cleanEmailBody(m.content);
    }

    // Verbatim customer content + screenshots: re-host images on our domain and OCR/describe
    // them (vision) so the ticket carries the concrete error, not just the abstract summary.
    const sourceContext = await this.contextAgent.build(batch, chatwootConversationId);

    const parts: ReplyPart[] = [];
    const confidences: number[] = [];
    const traceSteps: TraceStep[] = [];
    // DB ids of tickets created in this run — used by deliver() to stamp the AI-branch
    // "received" milestone (timeResponse := timeRaised) when AI auto-replies.
    const createdTicketIds: string[] = [];

    // TICKET-CONFIRMATION RESUME: we previously asked "tạo ticket không?" for an issue RAG
    // couldn't answer. THIS batch is the customer's Có/Không. Yes → create the staff ticket(s)
    // + confirm; No → polite close (no ticket, no needs-agent); unclear → fall through.
    if (batchHasContact && this.ticketConfirm) {
      const pending = await this.ticketConfirm.findAwaiting(conversationId);
      if (pending) {
        const combined = batch.map((m) => (m.content || '').trim()).filter(Boolean).join(' ');
        const answer = await this.ticketConfirm.classifyReply(combined, ctx.organizationId);
        if (answer === 'yes') {
          const keys: string[] = [];
          for (const issue of pending.issues) {
            const created = await this.ticketAgent.createTicket(
              ctx, issue, pending.sourceContext ?? undefined, 'staff',
            );
            if (created.jiraIssueKey) keys.push(created.jiraIssueKey);
            if (created.ticketId) createdTicketIds.push(created.ticketId);
          }
          await this.ticketConfirm.resolve(pending.id, 'confirmed');
          try {
            await this.chatwootApi.addLabel({ conversationId: chatwootConversationId, labels: ['needs-agent'] });
          } catch (e: any) {
            this.logger.error(`addLabel(confirmed) failed: ${e?.message}`);
          }
          const msg = keys.length
            ? `Mình đã tạo phiếu hỗ trợ (${keys.join(', ')}) cho vấn đề của bạn. Nhân viên sẽ kiểm tra và phản hồi sớm nhé! 🙌`
            : 'Mình đã ghi nhận và chuyển nhân viên hỗ trợ kiểm tra giúp bạn nhé!';
          const t = this.buildTrace(batch, pending.issues, traceSteps, startedAt);
          return this.deliver(ctx, msg, [CONFIDENCE_SCORE.high], { bypassThreshold: true }, t, createdTicketIds);
        }
        if (answer === 'no') {
          await this.ticketConfirm.resolve(pending.id, 'declined');
          const t = this.buildTrace(batch, [], traceSteps, startedAt);
          return this.deliver(
            ctx,
            'Dạ vâng ạ! Nếu cần hỗ trợ thêm bạn cứ nhắn cho mình nhé. 😊',
            [CONFIDENCE_SCORE.high],
            { bypassThreshold: true },
            t,
          );
        }
        // unclear → không coi là trả lời Có/Không; xử lý như tin mới bên dưới.
      }
    }

    // EMAIL RESUME: a prior email lacked required info and we asked once. THIS incoming batch is
    // the customer's reply — re-check the stored issue draft against the full thread. Complete →
    // create the ticket(s) now; still missing (max rounds reached) → escalate to a human.
    if (isEmail) {
      const open = await this.emailIntake.findOpen(conversationId);
      if (open) {
        const storedIssues = this.emailIntake.issuesOf(open);
        const resumeTrace = this.buildTrace(batch, storedIssues, traceSteps, startedAt);
        const gate = await this.emailIntake.check(storedIssues, history, organizationId);
        if (gate.complete) {
          await this.emailIntake.close(open.id, 'completed');
          for (const issue of storedIssues) {
            try {
              await this.handleIssue(
                ctx,
                issue,
                history,
                parts,
                confidences,
                traceSteps,
                open.sourceContext ?? sourceContext,
                createdTicketIds,
              );
            } catch (err: any) {
              this.logger.error(`Email-resume issue "${issue.summary}" failed: ${err?.message}`);
            }
          }
          return this.deliver(ctx, aggregateReply(parts), confidences, {}, resumeTrace, createdTicketIds);
        }
        // Still missing after the single allowed clarification round → hand to a human.
        await this.emailIntake.close(open.id, 'escalated');
        const ack = 'Cảm ơn anh/chị đã phản hồi. Bộ phận hỗ trợ sẽ liên hệ lại để tiếp nhận yêu cầu.';
        return this.deliver(ctx, ack, [0], { forceEscalate: true }, resumeTrace);
      }
    }

    let issues: IssueData[] = [];
    if (batchHasContact) {
      const analysis = await this.analyzer.analyzeConversation(
        {
          customerName,
          messages: batch.map((m) => ({
            senderType: m.senderType || 'contact',
            content: m.content || '',
            createdAt: m.createdAt,
          })),
          status: conversation.status,
          priority: conversation.priority,
        },
        organizationId,
      );
      issues = analysis.issues || [];
    }
    this.logger.log(`Orchestrator: conversation ${conversationId} → ${issues.length} issue(s)`);

    // Trace data for the realtime monitor dashboard (recorded inside deliver()).
    const traceMeta = this.buildTrace(batch, issues, traceSteps, startedAt);

    if (issues.length === 0) {
      // No problem detected → general Q&A on the combined batch (already fetched above).
      const combined = batch.map((m) => (m.content || '').trim()).filter(Boolean).join('\n');

      // Tier-2: LLM-router decides (KB / ticket status / escalate / smalltalk).
      if (this.router.isEnabled()) {
        const r = await this.router.route({
          organizationId,
          conversationId,
          customerId: ctx.customerId,
          customerName,
          userMessage: combined || customerName,
          history,
          system: ctx.system ?? undefined,
        });
        if (r.escalated) {
          // r.failed = infra failure (all providers dead / timeout), NOT a knowledge
          // gap — don't pollute the relearning ledger with it.
          return this.deliver(
            ctx,
            r.reply,
            [0],
            { forceEscalate: true, infraFailure: r.failed },
            traceMeta,
          );
        }
        // The router deliberately chose to answer; send it (auto-reply gated)
        // independent of the RAG similarity threshold.
        return this.deliver(
          ctx,
          r.reply,
          [CONFIDENCE_SCORE.medium],
          { bypassThreshold: true },
          traceMeta,
        );
      }

      // No tool-calling LLM → Phase-3 single-reply fallback.
      let fallback = '';
      let conf = 0.1;
      let fallbackDegraded = false;
      try {
        const res = await this.chat.chat(organizationId, {
          message: combined || customerName,
          system: ctx.system ?? undefined,
          conversationId,
          history,
          customerName,
        });
        fallback = res.reply;
        conf = CONFIDENCE_SCORE[res.confidence] ?? 0.1;
        fallbackDegraded = !!res.degraded;
      } catch (err: any) {
        this.logger.error(`Fallback chat failed: ${err?.message}`);
        fallbackDegraded = true;
      }
      confidences.push(conf);
      return this.deliver(
        ctx,
        aggregateReply([], fallback),
        confidences,
        { infraFailure: fallbackDegraded },
        traceMeta,
      );
    }

    // EMAIL FIRST CONTACT: before creating any ticket, verify the email carries every required
    // field. If not, ask the customer once (record an EmailIntake) and stop — the reply resumes
    // above. Auto-send is gated like any reply (AI_AUTO_REPLY_ENABLED off → private note + needs-agent).
    if (isEmail) {
      const gate = await this.emailIntake.check(issues, history, organizationId);
      if (!gate.complete) {
        await this.emailIntake.open(conversationId, organizationId, issues, sourceContext, gate.missing);
        const ask = this.emailIntake.draftClarification(gate.missing, customerName);
        this.logger.log(
          `Email intake: missing [${gate.missing.map((f) => f.key).join(', ')}] → asked customer`,
        );
        return this.deliver(ctx, ask, [CONFIDENCE_SCORE.medium], { bypassThreshold: true }, traceMeta);
      }
    }

    let anyReplyDegraded = false;
    const unresolved: IssueData[] = [];
    for (const issue of issues) {
      try {
        const outcome = await this.handleIssue(
          ctx,
          issue,
          history,
          parts,
          confidences,
          traceSteps,
          sourceContext,
          createdTicketIds,
        );
        anyReplyDegraded = anyReplyDegraded || outcome.degraded;
        if (outcome.unresolved) unresolved.push(issue);
      } catch (err: any) {
        this.logger.error(`Issue "${issue.summary}" failed: ${err?.message}`);
      }
    }

    // RAG couldn't confidently answer ≥1 issue → don't auto-create a ticket. Ask the
    // customer first (Có/Không); the reply is handled by the TICKET-CONFIRMATION RESUME
    // above on the next batch. Only when the LLM actually ran (not an infra outage).
    if (unresolved.length && !anyReplyDegraded && this.ticketConfirm) {
      await this.ticketConfirm.open({
        organizationId,
        conversationId,
        issues: unresolved,
        sourceContext,
      });
      const askMsg =
        aggregateReply(parts) +
        '\n\nBạn có muốn mình tạo phiếu hỗ trợ (ticket) để nhân viên kiểm tra giúp không? (trả lời Có / Không)';
      return this.deliver(
        ctx,
        askMsg,
        [CONFIDENCE_SCORE.medium],
        { bypassThreshold: true },
        traceMeta,
        createdTicketIds,
      );
    }

    return this.deliver(
      ctx,
      aggregateReply(parts),
      confidences,
      { infraFailure: anyReplyDegraded },
      traceMeta,
      createdTicketIds,
    );
  }

  /** Assemble the dashboard trace payload from a batch + segmented issues. */
  private buildTrace(
    batch: any[],
    issues: IssueData[],
    traceSteps: TraceStep[],
    startedAt: number,
  ): DeliverTrace {
    return {
      mode: 'live',
      inputMessages: batch.map((m) => ({
        senderType: m.senderType || 'contact',
        content: m.content || '',
      })),
      segmentation: {
        issueCount: issues.length,
        issues: issues.map((i) => ({
          summary: i.summary,
          system: i.system,
          category: i.category,
          priority: i.priority,
        })),
      },
      steps: traceSteps,
      startedAt,
    };
  }

  /**
   * Handle one issue. RAG runs FIRST, then the ticket decision branches on confidence:
   * - conf >= threshold → RAG answered it → create/append/reopen a ticket marked
   *   handledBy='agent' (SLA still tracked; the AI resolved it) and send the answer.
   * - conf < threshold → RAG couldn't answer → NO ticket here; the reply is the RAG
   *   explanation, and the issue is returned as `unresolved` so process() asks the
   *   customer whether to open a staff ticket.
   * @returns degraded (LLM chain dead) + unresolved (needs the ask-to-create flow).
   */
  private async handleIssue(
    ctx: TicketContext,
    issue: IssueData,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    parts: ReplyPart[],
    confidences: number[],
    traceSteps: TraceStep[],
    sourceContext?: string,
    createdTicketIds?: string[],
  ): Promise<{ degraded: boolean; unresolved: boolean }> {
    const res = await this.chat.chat(ctx.organizationId, {
      message: issue.description ? `${issue.summary}\n${issue.description}` : issue.summary,
      system: ctx.system ?? undefined,
      conversationId: ctx.chatwootConversationDbId,
      history,
      customerName: ctx.customerName,
    });
    const conf = CONFIDENCE_SCORE[res.confidence] ?? 0.1;
    confidences.push(conf);

    // CRAG 'ambiguous': the reply already asked the customer a clarifying question. Deliver it
    // (confidence still gates auto-send) but do NOT create a ticket or open the ask-to-create
    // flow — wait for the customer's clarification. Without this, ambiguous→'medium'=0.7 meets the
    // 0.70 resolve threshold and opens a premature ticket before the customer even answers.
    if (res.awaitingClarification) {
      parts.push({
        summary: issue.summary,
        action: 'ask-confirm' as ReplyPart['action'],
        reply: res.reply,
        jiraIssueKey: null,
      });
      traceSteps.push({
        summary: issue.summary,
        description: issue.description,
        system: issue.system,
        category: issue.category,
        priority: issue.priority,
        referenceCodes: [],
        match: { action: 'ask-confirm', matchedBy: null, similarity: 0, matchedProblemId: null },
        ticket: { jiraIssueKey: null },
        reply: res.reply,
      });
      return { degraded: false, unresolved: false };
    }

    const ragResolved = conf >= this.confidenceThreshold && !res.degraded;

    let jiraIssueKey: string | null = null;
    let action = 'ask-confirm';
    let matchedBy: string | null = null;
    let similarity = 0;
    let matchedProblemId: string | null = null;

    if (ragResolved) {
      // AI answered confidently → create/append/reopen the ticket, marked Agent.
      const decision = await this.match.resolve({
        organizationId: ctx.organizationId,
        customerId: ctx.customerId,
        conversationId: ctx.chatwootConversationDbId,
        title: issue.summary,
        description: issue.description,
        system: issue.system,
        category: issue.category,
        subCategory: issue.issueSubCategory ?? null,
        priority: issue.priority,
      });
      action = decision.action;
      matchedBy = decision.matchedBy ?? null;
      similarity = Number(decision.similarity ?? 0);
      matchedProblemId = decision.problem?.id ?? null;

      if (decision.action === 'new') {
        const created = await this.ticketAgent.createTicket(ctx, issue, sourceContext, 'agent');
        const problem = await this.store.create(
          {
            organizationId: ctx.organizationId,
            customerId: ctx.customerId,
            conversationId: ctx.chatwootConversationDbId,
            title: issue.summary,
            description: issue.description,
            system: issue.system,
            category: issue.category,
            subCategory: issue.issueSubCategory ?? null,
            priority: issue.priority,
            referenceCodes: decision.referenceCodes,
            metadata: { source: 'orchestrator' },
          },
          decision.embedding,
        );
        if (created.ticketId) {
          await this.store.linkTicket(problem.id, created.ticketId);
          createdTicketIds?.push(created.ticketId);
        }
        jiraIssueKey = created.jiraIssueKey;
      } else if (decision.action === 'append' && decision.problem) {
        await this.store.recordOccurrence(decision.problem.id);
        if (decision.problem.ticketId) {
          await this.ticketAgent.commentTicket(decision.problem.ticketId, `Khách nhắc lại: ${issue.summary}`);
        }
      } else if (decision.action === 'reopen' && decision.problem) {
        await this.store.markReopened(decision.problem.id);
        if (decision.problem.ticketId) {
          await this.ticketAgent.reopenTicket(
            ctx.organizationId,
            decision.problem.ticketId,
            `Khách báo lại vấn đề: ${issue.summary}`,
          );
        }
      }
    }

    parts.push({ summary: issue.summary, action: action as ReplyPart['action'], reply: res.reply, jiraIssueKey });
    traceSteps.push({
      summary: issue.summary,
      description: issue.description,
      system: issue.system,
      category: issue.category,
      priority: issue.priority,
      referenceCodes: [],
      match: { action, matchedBy, similarity, matchedProblemId },
      ticket: { jiraIssueKey },
      reply: res.reply,
    });

    // Not resolved and the LLM actually ran → this issue needs the ask-to-create flow.
    return { degraded: !!res.degraded, unresolved: !ragResolved && !res.degraded };
  }

  /**
   * Send the aggregated reply (gated) or escalate to a human.
   * - forceEscalate: always escalate (router asked for a human).
   * - bypassThreshold: send when auto-reply is on regardless of the RAG
   *   similarity threshold — used for deliberate router answers, whose worth is
   *   the router's decision, not a KB similarity score (decouples them from
   *   AI_CONFIDENCE_THRESHOLD).
   */
  private async deliver(
    ctx: TicketContext,
    content: string,
    confidences: number[],
    opts: { forceEscalate?: boolean; bypassThreshold?: boolean; infraFailure?: boolean } = {},
    trace?: DeliverTrace,
    createdTicketIds: string[] = [],
  ) {
    const minConfidence = confidences.length ? Math.min(...confidences) : 0;
    const meetsBar = opts.bypassThreshold || minConfidence >= this.confidenceThreshold;
    const autoReply = this.isAutoReplyEnabled(ctx.chatwootInboxId, ctx.zaloGroupId);
    // Why this run escalated (surfaced on the trace; 'llm_failure' also gates the
    // knowledge-gap ledger below — infra outages are not knowledge gaps).
    const escalateReason = opts.infraFailure
      ? 'llm_failure'
      : opts.forceEscalate
        ? 'human_requested'
        : !meetsBar
          ? 'low_confidence'
          : undefined;

    // Chatwoot delivery is best-effort: tickets/problems are already persisted,
    // so a send/label failure must NOT throw (it would fail+retry the whole job
    // and duplicate side effects). Log and continue.
    if (!opts.forceEscalate && autoReply && meetsBar && content) {
      try {
        await this.chatwootApi.sendMessage({
          conversationId: ctx.chatwootConversationId,
          content,
          messageType: 'outgoing',
          private: false,
        });
        await this.messageService.createMessage(ctx.chatwootConversationDbId, {
          id: randomUUID(),
          content,
          message_type: 'outgoing',
          sender_type: 'bot',
          created_at: Math.floor(Date.now() / 1000),
        } as any);
      } catch (err: any) {
        this.logger.error(`Chatwoot send failed (non-fatal): ${err?.message}`);
      }
      // Zalo group conversations: the Chatwoot record above is for the dashboard;
      // the actual customer-facing delivery is INTO the Zalo group via the OA
      // group-message API. Best-effort, never blocks the job.
      await this.deliverToZaloGroup(ctx, content);
      await this.updateMetrics(ctx.chatwootConversationDbId, minConfidence);
      // "Thời gian nhận ticket" — AI branch: AI answered the customer, so each ticket
      // created in this run is received at its raise time. (Human branch is stamped by
      // the Jira webhook on assign.) Best-effort, never blocks delivery.
      for (const ticketId of createdTicketIds) {
        await this.ticketAgent.markAiReceived(ticketId);
      }
      this.recordTrace(ctx, content, minConfidence, 'replied', trace, undefined, autoReply);
      return { success: true, action: 'replied', confidence: minConfidence };
    }

    // Auto-reply off or low confidence → leave for a human agent.
    // Surface the AI draft as a Chatwoot PRIVATE note so the human agent can
    // review/edit/send it by hand — visible only to agents, never to the
    // customer. Best-effort: a failure here must not fail the job.
    if (content) {
      try {
        await this.chatwootApi.sendMessage({
          conversationId: ctx.chatwootConversationId,
          content: `🤖 Đề xuất phản hồi (AI) — chưa gửi cho khách, agent kiểm tra rồi gửi tay:\n\n${content}`,
          messageType: 'outgoing',
          private: true,
        });
      } catch (err: any) {
        this.logger.error(`Chatwoot private note failed (non-fatal): ${err?.message}`);
      }
    }
    try {
      await this.chatwootApi.addLabel({
        conversationId: ctx.chatwootConversationId,
        labels: ['needs-agent'],
      });
    } catch (err: any) {
      this.logger.error(`Chatwoot addLabel failed (non-fatal): ${err?.message}`);
    }
    // Relearning: record a RAG miss ONLY when this is a genuine knowledge gap — the answer
    // was low-confidence (!meetsBar) or a human was explicitly required (forceEscalate). In
    // the default AI_AUTO_REPLY_ENABLED=false mode every conversation lands here even when
    // the bot HAD a high-confidence answer and merely withheld it; recording those would
    // flood the gap ledger with non-gaps. Infra failures (LLM chain dead) are excluded for
    // the same reason — they used to fill the ledger with top_score=0 artifacts. Snapshots
    // group/reporter now (Redis TTL 15m).
    if ((opts.forceEscalate || !meetsBar) && !opts.infraFailure) {
      await this.knowledgeGap.recordMiss({
        organizationId: ctx.organizationId,
        chatwootConversationId: ctx.chatwootConversationId,
        chatwootConversationDbId: ctx.chatwootConversationDbId,
        system: ctx.system ?? null,
        detectedBy: 'orchestrator',
        topScore: minConfidence,
      });
    }
    // Never leave an auto-reply group in silence: even when we escalate (can't
    // find the info, low confidence, or a human is needed), tell the customer IN
    // the group what's happening rather than only posting a private note. The
    // no-match reply already explains "chưa tìm thấy trong tài liệu"; if there's
    // no usable content (e.g. infra failure) fall back to a courteous ack.
    if (autoReply && ctx.zaloGroupId) {
      const groupMsg =
        content && content.trim().length > 3
          ? content
          : 'Mình chưa hỗ trợ được yêu cầu này ngay, đã chuyển nhân viên hỗ trợ kiểm tra và phản hồi bạn sớm nhé!';
      await this.deliverToZaloGroup(ctx, groupMsg);
    }
    await this.updateMetrics(ctx.chatwootConversationDbId, minConfidence, true);
    this.recordTrace(ctx, content, minConfidence, 'escalated', trace, escalateReason, autoReply);
    return { success: true, action: 'escalated', confidence: minConfidence };
  }

  /**
   * Markdown → Zalo plain text. Zalo OA text messages render no markdown, so
   * raw **, ##, >, --- show up literally. Strip the syntax while keeping the
   * wording, line breaks, list dashes and emoji. Bold/heading text is UPPERCASED
   * so the emphasis the model intended survives in plain text.
   */
  private mdToZalo(md: string): string {
    return (md || '')
      .replace(/```[\s\S]*?```/g, (b) => b.replace(/```\w*\n?/g, '')) // fenced code → bare
      .replace(/`([^`]+)`/g, '$1') // inline code
      .replace(/^#{1,6}\s*(.+?)\s*$/gm, (_, t) => t.toUpperCase()) // headings → UPPER
      .replace(/\*\*(.+?)\*\*/g, (_, t) => t.toUpperCase()) // bold → UPPER
      .replace(/__(.+?)__/g, (_, t) => t.toUpperCase())
      .replace(/(?<!\*)\*(?!\*)([^*\n]+?)\*(?!\*)/g, '$1') // italic → plain
      .replace(/^\s*>\s?/gm, '') // blockquote marker
      .replace(/^\s*[-*_]{3,}\s*$/gm, '') // horizontal rule
      .replace(/^\s*[-*]\s+/gm, '- ') // normalize bullets
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links → text
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /** Push the reply into the Zalo group via the OA group-message API. Best-effort. */
  private async deliverToZaloGroup(ctx: TicketContext, content: string): Promise<void> {
    if (!ctx.zaloGroupId || !this.zaloBridge || !this.zaloToken) return;
    try {
      const oaId = this.zaloBridge.getConfigByInboxId(ctx.chatwootInboxId)?.oaId || 'auto';
      const token = await this.zaloToken.getAccessToken(oaId);
      const res = await this.zaloBridge.sendZaloGroupMessage(token, ctx.zaloGroupId, this.mdToZalo(content));
      if (res.error === 0) {
        this.logger.log(`Sent AI reply to Zalo group ${ctx.zaloGroupId}`);
      }
    } catch (err: any) {
      this.logger.error(`Zalo group send failed (non-fatal): ${err?.message}`);
    }
  }

  /** Effective auto-reply: global flag OR per-inbox pilot list OR per-Zalo-group pilot list. */
  private isAutoReplyEnabled(
    inboxId: number | null | undefined,
    zaloGroupId?: string | null,
  ): boolean {
    return (
      this.autoReplyEnabled ||
      (inboxId != null && this.autoReplyInboxes.has(inboxId)) ||
      (!!zaloGroupId && this.autoReplyGroups.has(zaloGroupId))
    );
  }

  /** Record a completed run into the in-memory monitor buffer (never throws). */
  private recordTrace(
    ctx: TicketContext,
    content: string,
    confidence: number,
    action: string,
    trace?: DeliverTrace,
    reason?: string,
    autoReply?: boolean,
  ) {
    if (!trace) return;
    try {
      this.trace.record({
        id: randomUUID(),
        ts: Date.now(),
        mode: trace.mode,
        organizationId: ctx.organizationId,
        conversation: {
          dbId: ctx.chatwootConversationDbId,
          chatwootConversationId: ctx.chatwootConversationId,
          inboxId: ctx.chatwootInboxId,
          customerName: ctx.customerName,
          customerId: ctx.customerId ?? null,
        },
        inputMessages: trace.inputMessages,
        segmentation: trace.segmentation,
        steps: trace.steps,
        aggregatedReply: content,
        delivery: { action, autoReply: autoReply ?? this.autoReplyEnabled, confidence, reason },
        durationMs: Date.now() - trace.startedAt,
      });
    } catch {
      /* tracing must never break delivery */
    }
  }

  // Context assembly (verbatim, screenshots/OCR, group thread, ASM replies) lives in
  // ContextAgentService — the orchestrator just consumes its output.

  private async updateMetrics(conversationId: string, confidence: number, takeover = false) {
    const conv = await this.prisma.chatwootConversation.findUnique({ where: { id: conversationId } });
    if (!conv) return;
    const newCount = conv.aiHandledCount + 1;
    const newAvg = ((conv.aiConfidenceAvg || 0) * conv.aiHandledCount + confidence) / newCount;
    await this.prisma.chatwootConversation.update({
      where: { id: conversationId },
      data: {
        aiHandledCount: newCount,
        aiConfidenceAvg: newAvg,
        ...(takeover ? { humanTakeoverCount: { increment: 1 } } : {}),
        updatedAt: new Date(),
      },
    });
  }
}
