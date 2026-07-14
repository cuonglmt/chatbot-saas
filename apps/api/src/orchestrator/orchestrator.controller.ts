import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '@/modules/auth/guards/roles.guard';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { CurrentOrganization } from '@/common/decorators/tenant.decorator';
import { DraftReviewService } from './services/draft-review.service';
import { ConversationAnalyzerService, IssueData } from '@/ai-engine/conversation-analyzer.service';
import { ChatService } from '@/ai-engine/chat.service';
import { ProblemMatchService } from '@/modules/problems/services/problem-match.service';
import { extractReferenceCodes } from '@/modules/problems/reference-code.util';
import { aggregateReply, ReplyPart } from './orchestrator.aggregate';
import { OrchestratorTraceService, TraceStep } from './services/orchestrator-trace.service';
import { randomUUID } from 'crypto';

interface FlowTestMessage {
  senderType?: 'contact' | 'agent';
  content: string;
}

interface FlowTestBody {
  messages: FlowTestMessage[];
  customerName?: string;
  customerId?: string; // optional — to demo dedup/reopen against seeded problems
  demo?: boolean; // true → heuristic segmentation + canned replies (no LLM needed)
}

/**
 * Read-only "flow test" endpoint powering the orchestrator dashboard. Runs
 * Segmentation → ProblemMatch (real, read-only) → Response and returns a
 * per-agent trace. NO side effects: it never creates tickets, writes to the
 * Problem store, or sends to Chatwoot. `demo: true` stubs the LLM-dependent
 * agents so the flow is visible without any LLM configured.
 */
@Controller('orchestrator')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent')
export class OrchestratorController {
  constructor(
    private readonly analyzer: ConversationAnalyzerService,
    private readonly match: ProblemMatchService,
    private readonly chat: ChatService,
    private readonly traces: OrchestratorTraceService,
    private readonly draftReview: DraftReviewService,
  ) {}

  /**
   * Realtime monitor feed: recent orchestrator + flow-test runs (newest first),
   * each with source messages → segmentation → per-issue match/ticket → delivery.
   * `?source=db` reads the persisted history (survives restarts) instead of the
   * live ring buffer; `?before=<ISO>` pages backwards through it.
   */
  @Get('traces')
  async getTraces(
    @CurrentOrganization() orgId: string,
    @Query('limit') limit?: string,
    @Query('source') source?: string,
    @Query('before') before?: string,
  ) {
    const n = limit ? parseInt(limit, 10) : 50;
    if (source === 'db') {
      const beforeDate = before ? new Date(before) : undefined;
      const traces = await this.traces.listFromDb(orgId, {
        limit: Number.isFinite(n) ? n : 50,
        before: beforeDate && !isNaN(beforeDate.getTime()) ? beforeDate : undefined,
      });
      return { stats: this.traces.stats(), traces };
    }
    return {
      stats: this.traces.stats(),
      traces: this.traces.list(Number.isFinite(n) ? n : 50),
    };
  }

  /** Daily aggregates from the persisted traces: runs / replied / escalated / llm_failure…. */
  @Get('traces/stats')
  async getTraceStats(@CurrentOrganization() orgId: string, @Query('days') days?: string) {
    const d = days ? parseInt(days, 10) : 14;
    return {
      days: await this.traces.statsDaily(orgId, Number.isFinite(d) && d > 0 ? Math.min(d, 90) : 14),
    };
  }

  // ---- Shadow-eval of AI drafts (grading is the agents' job — not admin-gated) ----

  /** Ungraded AI drafts from the persisted traces, newest first. */
  @Get('drafts')
  listDrafts(
    @CurrentOrganization() orgId: string,
    @Query('limit') limit?: string,
    @Query('days') days?: string,
  ) {
    return this.draftReview.listUngraded(orgId, {
      limit: limit ? parseInt(limit, 10) : undefined,
      days: days ? parseInt(days, 10) : undefined,
    });
  }

  /** Aggregate grades per period × confidence band — the auto-reply evidence gate. */
  @Get('drafts/stats')
  draftStats(
    @CurrentOrganization() orgId: string,
    @Query('days') days?: string,
    @Query('bucket') bucket?: string,
  ) {
    return this.draftReview.stats(orgId, {
      days: days ? parseInt(days, 10) : undefined,
      bucket: bucket === 'week' ? 'week' : 'day',
    });
  }

  /** Grade one draft: đúng / sửa nhẹ / sai (upsert — re-grading overwrites). */
  @Post('drafts/:traceId/review')
  reviewDraft(
    @CurrentOrganization() orgId: string,
    @CurrentUser('id') userId: string | undefined,
    @Param('traceId') traceId: string,
    @Body() body: { grade: string; note?: string },
  ) {
    return this.draftReview.review(orgId, traceId, body || ({} as any), userId ?? null);
  }

  @Post('flow-test')
  async flowTest(@CurrentOrganization() orgId: string, @Body() body: FlowTestBody) {
    const startedAt = Date.now();
    const messages = (body.messages || []).filter(
      (m) => typeof m?.content === 'string' && m.content.trim(),
    );
    const customerName = body.customerName || 'Khách hàng (test)';
    const customerId = body.customerId || null;
    const demo = body.demo ?? !this.analyzer.isEnabled(); // auto-demo when no LLM
    const history = messages.map((m) => ({
      role: (m.senderType === 'agent' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: m.content,
    }));

    // [1] SEGMENTATION
    const issues = demo
      ? this.demoSegment(messages)
      : (await this.analyzer.analyzeConversation(
          {
            customerName,
            messages: messages.map((m) => ({
              senderType: m.senderType || 'contact',
              content: m.content,
              createdAt: new Date(),
            })),
            status: 'open',
          },
          orgId,
        )).issues || [];

    const steps: any[] = [];
    const parts: ReplyPart[] = [];

    if (issues.length === 0) {
      // 0-issue path: a single general reply (demo → canned).
      const combined = messages.map((m) => m.content).join('\n');
      const reply = demo
        ? `Phản hồi mẫu (demo): mình đã nhận tin nhắn của bạn.`
        : await this.liveReply(orgId, combined || customerName, customerName, history);
      this.recordFlowTestTrace(orgId, customerName, customerId, messages, [], [], reply, startedAt);
      return {
        mode: demo ? 'demo' : 'live',
        segmentation: { issueCount: 0, issues: [] },
        steps: [],
        aggregatedReply: reply,
        note: 'Không phát hiện vấn đề nào → nhánh trả lời chung (tier-2 router ở production).',
      };
    }

    // [2] + [3] per issue: ProblemMatch (real, read-only) + Response
    let matchNote: string | undefined;
    for (const issue of issues) {
      let decision: any;
      try {
        decision = await this.match.resolve({
          organizationId: orgId,
          customerId,
          conversationId: null,
          title: issue.summary,
          description: issue.description,
          system: issue.system,
          category: issue.category,
          subCategory: issue.issueSubCategory ?? null,
          priority: issue.priority,
        });
      } catch (err: any) {
        // No embedding provider configured (common in demo) → synthesize "new".
        matchNote = 'ProblemMatch chạy ở chế độ rút gọn (chưa có embedding provider) → coi như vấn đề mới.';
        decision = {
          action: 'new',
          matchedBy: null,
          similarity: 0,
          problem: null,
          referenceCodes: extractReferenceCodes(`${issue.summary}\n${issue.description}`),
        };
      }

      const reply = demo
        ? `Phản hồi mẫu (demo) cho: "${issue.summary}"`
        : await this.liveReply(
            orgId,
            issue.description ? `${issue.summary}\n${issue.description}` : issue.summary,
            customerName,
            history,
          );

      steps.push({
        summary: issue.summary,
        system: issue.system,
        priority: issue.priority,
        category: issue.category,
        referenceCodes: decision.referenceCodes,
        match: {
          action: decision.action, // new | append | reopen
          matchedBy: decision.matchedBy,
          similarity: Number(decision.similarity?.toFixed?.(3) ?? decision.similarity ?? 0),
          matchedProblemId: decision.problem?.id ?? null,
        },
        response: { reply },
      });
      parts.push({ summary: issue.summary, action: decision.action, reply, jiraIssueKey: null });
    }

    const aggregated = aggregateReply(parts);
    this.recordFlowTestTrace(orgId, customerName, customerId, messages, issues, steps, aggregated, startedAt);
    return {
      mode: demo ? 'demo' : 'live',
      segmentation: { issueCount: issues.length, issues: issues.map((i) => ({ summary: i.summary, system: i.system, priority: i.priority, category: i.category })) },
      steps,
      aggregatedReply: aggregated,
      note:
        'Read-only: KHÔNG tạo ticket / ghi Problem store / gửi Chatwoot. Production sẽ thực thi các bước đó.' +
        (matchNote ? ` ${matchNote}` : ''),
    };
  }

  /** Push a flow-test run into the same monitor buffer the live orchestrator uses. */
  private recordFlowTestTrace(
    orgId: string,
    customerName: string,
    customerId: string | null,
    messages: FlowTestMessage[],
    issues: IssueData[],
    steps: any[],
    aggregatedReply: string,
    startedAt: number,
  ) {
    try {
      const traceSteps: TraceStep[] = (steps || []).map((s) => ({
        summary: s.summary,
        system: s.system,
        category: s.category,
        priority: s.priority,
        referenceCodes: s.referenceCodes || [],
        match: {
          action: s.match?.action,
          matchedBy: s.match?.matchedBy ?? null,
          similarity: Number(s.match?.similarity ?? 0),
          matchedProblemId: s.match?.matchedProblemId ?? null,
        },
        ticket: { jiraIssueKey: null },
        reply: s.response?.reply ?? '',
      }));
      this.traces.record({
        id: randomUUID(),
        ts: Date.now(),
        mode: 'flow-test',
        organizationId: orgId,
        conversation: {
          dbId: null,
          chatwootConversationId: null,
          inboxId: null,
          customerName,
          customerId,
        },
        inputMessages: messages.map((m) => ({
          senderType: m.senderType || 'contact',
          content: m.content,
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
        aggregatedReply,
        delivery: null,
        durationMs: Date.now() - startedAt,
      });
    } catch {
      /* tracing must never break flow-test */
    }
  }

  /** Call ChatService for a reply, degrading gracefully (no 500) if the LLM /
   * embedding provider is unavailable — keeps the flow-test a safe preview. */
  private async liveReply(
    orgId: string,
    message: string,
    customerName: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
  ): Promise<string> {
    try {
      const r = await this.chat.chat(orgId, { message, customerName, history });
      return r.reply;
    } catch (err: any) {
      return `(Chưa tạo được phản hồi RAG: ${err?.message || 'LLM/embedding chưa cấu hình'})`;
    }
  }

  /** Heuristic segmentation for demo mode: one issue per customer message. */
  private demoSegment(messages: FlowTestMessage[]): IssueData[] {
    return messages
      .filter((m) => (m.senderType || 'contact') === 'contact')
      .map((m) => {
        const text = m.content.trim();
        const refs = extractReferenceCodes(text);
        const summary = text.length > 70 ? text.slice(0, 67) + '…' : text;
        return {
          summary,
          description: text,
          priority: /gấp|khẩn|lỗi|error|fail/i.test(text) ? 'high' : 'medium',
          category: refs.length ? 'bug' : 'support',
          system: 'default',
          customerIssue: summary,
          issueSubCategory: undefined,
        } as IssueData;
      });
  }
}
