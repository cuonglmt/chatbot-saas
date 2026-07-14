import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../common/services/prisma.service';

/**
 * One issue's journey through the pipeline (Problem-Match → Ticket → Response).
 */
export interface TraceStep {
  summary: string;
  description?: string;
  system: string;
  category: string;
  priority: string;
  referenceCodes: string[];
  match: {
    action: string; // new | append | reopen
    matchedBy: string | null; // refcode | vector | null
    similarity: number;
    matchedProblemId: string | null;
  };
  ticket: { jiraIssueKey: string | null };
  reply: string;
}

/**
 * A full orchestrator run, captured for the realtime monitor dashboard.
 * Source messages → segmentation → per-issue steps → delivery, with timings.
 */
export interface OrchestratorTrace {
  id: string;
  ts: number; // epoch ms
  mode: 'live' | 'flow-test';
  organizationId: string;
  conversation: {
    dbId: string | null;
    chatwootConversationId: number | null;
    inboxId: number | null;
    customerName: string;
    customerId: string | null;
  };
  inputMessages: Array<{ senderType: string; content: string }>;
  segmentation: {
    issueCount: number;
    issues: Array<{ summary: string; system: string; category: string; priority: string }>;
  };
  steps: TraceStep[];
  aggregatedReply: string;
  delivery: {
    action: string;
    autoReply: boolean;
    confidence: number;
    /** Why the run escalated: 'llm_failure' | 'human_requested' | 'low_confidence'. */
    reason?: string;
  } | null;
  durationMs: number;
  error?: string;
}

/** One day's aggregate counters from the persisted traces. */
export interface TraceDayStats {
  day: string; // YYYY-MM-DD
  runs: number;
  replied: number;
  escalated: number;
  llmFailure: number;
  humanRequested: number;
  lowConfidence: number;
}

/**
 * Recent orchestrator runs for the monitor dashboard: an in-memory ring buffer
 * (newest first, capped) serves the live feed, and every run is ALSO persisted
 * best-effort to `orchestrator_traces` so history and daily stats survive
 * restarts. Persistence must never block or fail the delivery path.
 */
@Injectable()
export class OrchestratorTraceService {
  private readonly logger = new Logger(OrchestratorTraceService.name);
  private readonly max = 200;
  private readonly buffer: OrchestratorTrace[] = [];
  private readonly retentionDays: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.retentionDays = parseInt(this.config.get('ORCH_TRACE_RETENTION_DAYS', '60'), 10) || 60;
  }

  record(trace: OrchestratorTrace): void {
    this.buffer.unshift(trace);
    if (this.buffer.length > this.max) this.buffer.length = this.max;
    // Fire-and-forget: a DB hiccup must never break delivery.
    void this.persist(trace).catch((e) =>
      this.logger.debug(`Trace persist failed (non-fatal): ${e?.message}`),
    );
  }

  private async persist(t: OrchestratorTrace): Promise<void> {
    await this.prisma.orchestratorTraceRecord.create({
      data: {
        id: t.id,
        organizationId: t.organizationId,
        ts: new Date(t.ts),
        mode: t.mode,
        conversationDbId: t.conversation.dbId,
        chatwootConversationId: t.conversation.chatwootConversationId,
        inboxId: t.conversation.inboxId,
        customerName: t.conversation.customerName,
        deliveryAction: t.delivery?.action ?? null,
        deliveryReason: t.delivery?.reason ?? null,
        autoReply: t.delivery?.autoReply ?? null,
        confidence: t.delivery?.confidence ?? null,
        inputMessages: t.inputMessages as any,
        segmentation: t.segmentation as any,
        steps: t.steps as any,
        aggregatedReply: (t.aggregatedReply || '').slice(0, 8000),
        durationMs: t.durationMs,
        error: t.error ?? null,
      },
    });
  }

  list(limit = 50): OrchestratorTrace[] {
    const n = Math.max(1, Math.min(limit, this.max));
    return this.buffer.slice(0, n);
  }

  /** Persisted history (org-scoped), mapped back to the live-trace shape. */
  async listFromDb(
    organizationId: string,
    opts: { limit?: number; before?: Date } = {},
  ): Promise<OrchestratorTrace[]> {
    const rows = await this.prisma.orchestratorTraceRecord.findMany({
      where: { organizationId, ...(opts.before && { ts: { lt: opts.before } }) },
      orderBy: { ts: 'desc' },
      take: Math.max(1, Math.min(opts.limit ?? 50, 200)),
    });
    return rows.map((r) => ({
      id: r.id,
      ts: r.ts.getTime(),
      mode: r.mode as OrchestratorTrace['mode'],
      organizationId: r.organizationId,
      conversation: {
        dbId: r.conversationDbId,
        chatwootConversationId: r.chatwootConversationId,
        inboxId: r.inboxId,
        customerName: r.customerName,
        customerId: null,
      },
      inputMessages: (r.inputMessages as any) ?? [],
      segmentation: (r.segmentation as any) ?? { issueCount: 0, issues: [] },
      steps: (r.steps as any) ?? [],
      aggregatedReply: r.aggregatedReply,
      delivery:
        r.deliveryAction != null
          ? {
              action: r.deliveryAction,
              autoReply: r.autoReply ?? false,
              confidence: r.confidence ?? 0,
              reason: r.deliveryReason ?? undefined,
            }
          : null,
      durationMs: r.durationMs,
      error: r.error ?? undefined,
    }));
  }

  /** Daily aggregates over the persisted traces (live runs only, not flow-tests). */
  async statsDaily(organizationId: string, days = 14): Promise<TraceDayStats[]> {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const rows = await this.prisma.$queryRaw<any[]>`
      SELECT to_char(date_trunc('day', ts), 'YYYY-MM-DD') AS day,
             count(*)::int                                                        AS runs,
             count(*) FILTER (WHERE delivery_action = 'replied')::int             AS replied,
             count(*) FILTER (WHERE delivery_action = 'escalated')::int           AS escalated,
             count(*) FILTER (WHERE delivery_reason = 'llm_failure')::int         AS llm_failure,
             count(*) FILTER (WHERE delivery_reason = 'human_requested')::int     AS human_requested,
             count(*) FILTER (WHERE delivery_reason = 'low_confidence')::int      AS low_confidence
      FROM orchestrator_traces
      WHERE organization_id = ${organizationId}::uuid AND ts >= ${since} AND mode = 'live'
      GROUP BY 1
      ORDER BY 1 DESC`;
    return rows.map((r) => ({
      day: r.day,
      runs: r.runs,
      replied: r.replied,
      escalated: r.escalated,
      llmFailure: r.llm_failure,
      humanRequested: r.human_requested,
      lowConfidence: r.low_confidence,
    }));
  }

  /** Nightly retention sweep — bounded table, no on-write pruning in the hot path. */
  @Cron('0 3 * * *', { name: 'orchestrator-trace-retention' })
  async pruneOldTraces(): Promise<void> {
    const cutoff = new Date(Date.now() - this.retentionDays * 24 * 3600 * 1000);
    try {
      const { count } = await this.prisma.orchestratorTraceRecord.deleteMany({
        where: { ts: { lt: cutoff } },
      });
      if (count > 0) this.logger.log(`Pruned ${count} orchestrator trace(s) older than ${this.retentionDays}d`);
    } catch (e: any) {
      this.logger.warn(`Trace retention sweep failed: ${e?.message}`);
    }
  }

  stats() {
    const runs = this.buffer.length;
    const tickets = this.buffer.reduce(
      (acc, t) => acc + t.steps.filter((s) => s.ticket.jiraIssueKey).length,
      0,
    );
    const escalated = this.buffer.filter((t) => t.delivery?.action === 'escalated').length;
    const replied = this.buffer.filter((t) => t.delivery?.action === 'replied').length;
    return { runs, tickets, escalated, replied };
  }
}
