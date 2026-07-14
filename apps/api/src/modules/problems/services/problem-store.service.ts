import { Injectable, Logger } from '@nestjs/common';
import { Problem } from '@prisma/client';
import { PrismaService } from '@/common/services/prisma.service';
import {
  FindSimilarOptions,
  ProblemCandidate,
} from '../interfaces/problem-match.interface';

export interface CreateProblemInput {
  organizationId: string;
  customerId?: string | null;
  conversationId?: string | null;
  title: string;
  description: string;
  system?: string;
  category?: string;
  subCategory?: string | null;
  priority?: string;
  referenceCodes: string[];
  metadata?: Record<string, any>;
}

/**
 * Persistence + pgvector similarity search for the Problem store.
 *
 * Embeddings are written via raw SQL (`::vector` cast) because Prisma does not
 * support writing `Unsupported("vector")` columns through the typed client.
 * Search mirrors the cosine-distance pattern in VectorSearchService.
 */
@Injectable()
export class ProblemStoreService {
  private readonly logger = new Logger(ProblemStoreService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Cosine-similarity candidate search, scoped by customer (preferred) or
   * conversation, within a recency window. Returns [] when neither scope is
   * available (never dedup org-wide across different customers).
   */
  async findSimilar(
    organizationId: string,
    embedding: number[],
    opts: FindSimilarOptions,
  ): Promise<ProblemCandidate[]> {
    if (!opts.customerId && !opts.conversationId) {
      return [];
    }

    const since = new Date(Date.now() - opts.sinceDays * 24 * 60 * 60 * 1000);
    const params: any[] = [];
    const p = (v: any) => `$${params.push(v)}`;

    const embP = p(JSON.stringify(embedding));
    const orgP = p(organizationId);
    const sinceP = p(since.toISOString());
    const scopeSql = opts.customerId
      ? `AND customer_id = ${p(opts.customerId)}::uuid`
      : `AND conversation_id = ${p(opts.conversationId)}::uuid`;
    const distP = p(1 - opts.minSimilarity);
    const limP = p(opts.topK);

    const sql = `
      SELECT
        id,
        title,
        status,
        ticket_id AS "ticketId",
        reference_codes AS "referenceCodes",
        conversation_id AS "conversationId",
        1 - (embedding <=> ${embP}::vector) AS similarity
      FROM problems
      WHERE organization_id = ${orgP}::uuid
        AND embedding IS NOT NULL
        AND last_seen_at >= ${sinceP}::timestamptz
        ${scopeSql}
        AND (embedding <=> ${embP}::vector) < ${distP}
      ORDER BY embedding <=> ${embP}::vector
      LIMIT ${limP}
    `;

    const rows = await this.prisma.$queryRawUnsafe<any[]>(sql, ...params);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      ticketId: r.ticketId ?? null,
      referenceCodes: r.referenceCodes ?? [],
      conversationId: r.conversationId ?? null,
      similarity: Number(r.similarity),
    }));
  }

  /** Persist a new problem and write its embedding via raw SQL. */
  async create(input: CreateProblemInput, embedding: number[]): Promise<Problem> {
    return this.prisma.$transaction(async (tx) => {
      const problem = await tx.problem.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerId ?? null,
          conversationId: input.conversationId ?? null,
          title: input.title,
          description: input.description,
          system: input.system ?? 'default',
          category: input.category ?? 'support',
          subCategory: input.subCategory ?? null,
          priority: input.priority ?? 'medium',
          referenceCodes: input.referenceCodes,
          metadata: input.metadata ?? {},
        },
      });
      await tx.$executeRawUnsafe(
        'UPDATE problems SET embedding = $1::vector WHERE id = $2::uuid',
        JSON.stringify(embedding),
        problem.id,
      );
      return problem;
    });
  }

  /** Record that a known problem was raised again. */
  async recordOccurrence(id: string): Promise<void> {
    await this.prisma.problem.update({
      where: { id },
      data: { lastSeenAt: new Date(), occurrenceCount: { increment: 1 } },
    });
  }

  /** Reopen a resolved/closed problem. */
  async markReopened(id: string): Promise<void> {
    await this.prisma.problem.update({
      where: { id },
      data: { status: 'reopened', reopenCount: { increment: 1 }, lastSeenAt: new Date() },
    });
  }

  async linkTicket(id: string, ticketId: string): Promise<void> {
    await this.prisma.problem.update({ where: { id }, data: { ticketId } });
  }

  async setStatus(id: string, status: string): Promise<void> {
    await this.prisma.problem.update({ where: { id }, data: { status } });
  }
}
