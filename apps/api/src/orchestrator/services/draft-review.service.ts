import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';

export type DraftGrade = 'dung' | 'sua_nhe' | 'sai';
const GRADES: DraftGrade[] = ['dung', 'sua_nhe', 'sai'];

/** Confidence bands mirror CONFIDENCE_SCORE (no_match 0.1 / low 0.4 / medium 0.7 / high 0.9). */
export function bandOf(confidence: number): string {
  if (confidence >= 0.9) return '>=0.9';
  if (confidence >= 0.7) return '0.7-0.9';
  if (confidence >= 0.4) return '0.4-0.7';
  return '<0.4';
}

const BAND_ORDER = ['>=0.9', '0.7-0.9', '0.4-0.7', '<0.4'];

/**
 * Shadow-eval of AI drafts. Every orchestrator run with a non-empty draft is a
 * gradable item; agents mark it đúng / sửa nhẹ / sai on the dashboard. The
 * aggregate (% đúng per confidence band per week) is the evidence gate for
 * enabling AI_AUTO_REPLY_INBOXES on an inbox.
 */
@Injectable()
export class DraftReviewService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ungraded drafts (persisted traces with a reply, no review yet), newest first. */
  async listUngraded(organizationId: string, opts: { limit?: number; days?: number } = {}) {
    const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
    const since = new Date(Date.now() - (opts.days ?? 7) * 24 * 3600 * 1000);

    const traces = await this.prisma.orchestratorTraceRecord.findMany({
      where: {
        organizationId,
        mode: 'live',
        ts: { gte: since },
        aggregatedReply: { not: '' },
        deliveryAction: { not: null },
      },
      orderBy: { ts: 'desc' },
      take: limit * 2, // headroom: some are already reviewed
      select: {
        id: true,
        ts: true,
        chatwootConversationId: true,
        inboxId: true,
        customerName: true,
        deliveryAction: true,
        deliveryReason: true,
        confidence: true,
        inputMessages: true,
        aggregatedReply: true,
      },
    });
    if (!traces.length) return { drafts: [], total: 0 };

    const reviewed = await this.prisma.aiDraftReview.findMany({
      where: { organizationId, traceId: { in: traces.map((t) => t.id) } },
      select: { traceId: true },
    });
    const reviewedIds = new Set(reviewed.map((r) => r.traceId));

    const drafts = traces
      .filter((t) => !reviewedIds.has(t.id))
      .slice(0, limit)
      .map((t) => ({
        traceId: t.id,
        ts: t.ts,
        chatwootConversationId: t.chatwootConversationId,
        inboxId: t.inboxId,
        customerName: t.customerName,
        deliveryAction: t.deliveryAction,
        deliveryReason: t.deliveryReason,
        confidence: t.confidence ?? 0,
        // Customer side of the batch only — what the grader compares the draft against.
        customerMessages: ((t.inputMessages as any[]) ?? [])
          .filter((m) => (m?.senderType ?? 'contact') === 'contact')
          .map((m) => m?.content ?? '')
          .filter(Boolean),
        draft: t.aggregatedReply,
      }));
    return { drafts, total: drafts.length };
  }

  /** Upsert a grade for one trace (re-grading overwrites). */
  async review(
    organizationId: string,
    traceId: string,
    input: { grade: string; note?: string },
    reviewedBy?: string | null,
  ) {
    if (!GRADES.includes(input.grade as DraftGrade)) {
      throw new BadRequestException(`grade must be one of ${GRADES.join(', ')}`);
    }
    const trace = await this.prisma.orchestratorTraceRecord.findFirst({
      where: { id: traceId, organizationId },
      select: {
        id: true,
        chatwootConversationId: true,
        inboxId: true,
        confidence: true,
        deliveryAction: true,
      },
    });
    if (!trace) throw new NotFoundException('trace not found');

    const snapshot = {
      chatwootConversationId: trace.chatwootConversationId,
      inboxId: trace.inboxId,
      confidence: trace.confidence ?? 0,
      deliveryAction: trace.deliveryAction ?? 'escalated',
      grade: input.grade,
      note: input.note?.slice(0, 2000) ?? null,
      reviewedBy: reviewedBy ?? null,
    };
    return this.prisma.aiDraftReview.upsert({
      where: { traceId },
      update: snapshot,
      create: { organizationId, traceId, ...snapshot },
    });
  }

  /** Grade counts per period per confidence band. bucket: 'day' | 'week'. */
  async stats(organizationId: string, opts: { days?: number; bucket?: 'day' | 'week' } = {}) {
    const days = Math.max(1, Math.min(opts.days ?? 30, 180));
    const bucket = opts.bucket === 'week' ? 'week' : 'day';
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);

    const reviews = await this.prisma.aiDraftReview.findMany({
      where: { organizationId, createdAt: { gte: since } },
      select: { createdAt: true, confidence: true, grade: true },
    });

    const periods = new Map<string, Map<string, { dung: number; suaNhe: number; sai: number }>>();
    const totals = { dung: 0, suaNhe: 0, sai: 0 };
    for (const r of reviews) {
      const period = this.periodKey(r.createdAt, bucket);
      const band = bandOf(r.confidence);
      if (!periods.has(period)) periods.set(period, new Map());
      const bands = periods.get(period)!;
      if (!bands.has(band)) bands.set(band, { dung: 0, suaNhe: 0, sai: 0 });
      const cell = bands.get(band)!;
      if (r.grade === 'dung') (cell.dung++, totals.dung++);
      else if (r.grade === 'sua_nhe') (cell.suaNhe++, totals.suaNhe++);
      else (cell.sai++, totals.sai++);
    }

    return {
      bucket,
      periods: [...periods.entries()]
        .sort((a, b) => (a[0] < b[0] ? 1 : -1))
        .map(([period, bands]) => ({
          period,
          bands: BAND_ORDER.filter((b) => bands.has(b)).map((b) => ({
            band: b,
            ...bands.get(b)!,
            total: bands.get(b)!.dung + bands.get(b)!.suaNhe + bands.get(b)!.sai,
          })),
        })),
      totals: { ...totals, total: totals.dung + totals.suaNhe + totals.sai },
    };
  }

  private periodKey(d: Date, bucket: 'day' | 'week'): string {
    if (bucket === 'day') return d.toISOString().slice(0, 10);
    // ISO week start (Monday) as the period label.
    const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dow = day.getUTCDay() || 7;
    day.setUTCDate(day.getUTCDate() - dow + 1);
    return day.toISOString().slice(0, 10);
  }
}
