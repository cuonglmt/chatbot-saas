import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AnalyticsQueryDto } from './dto';

@Injectable()
export class AnalyticsAiService {
  constructor(private prisma: PrismaService) {}

  private getSince(days: number): Date {
    return new Date(Date.now() - days * 86400000);
  }

  async getProviderStats(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);
    const rows = await this.prisma.aiRequestLog.groupBy({
      by: ['provider'],
      where: { organizationId: orgId, createdAt: { gte: since } },
      _count: { id: true },
      _avg: { latencyMs: true },
    });

    const result = [];
    for (const row of rows) {
      const successCount = await this.prisma.aiRequestLog.count({
        where: {
          organizationId: orgId,
          provider: row.provider,
          success: true,
          createdAt: { gte: since },
        },
      });
      result.push({
        provider: row.provider,
        calls: row._count.id,
        avgLatencyMs: Math.round(row._avg.latencyMs ?? 0),
        successRate: row._count.id > 0 ? Math.round((successCount / row._count.id) * 1000) / 10 : 0,
      });
    }
    return result;
  }

  async getConfidenceDistribution(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);
    const buckets = await this.prisma.$queryRaw<Array<{ range: string; count: bigint }>>`
      SELECT
        CASE
          WHEN ai_confidence_avg < 0.2 THEN '0-20'
          WHEN ai_confidence_avg < 0.4 THEN '20-40'
          WHEN ai_confidence_avg < 0.6 THEN '40-60'
          WHEN ai_confidence_avg < 0.8 THEN '60-80'
          ELSE '80-100'
        END AS range,
        COUNT(*) AS count
      FROM chatwoot_conversations
      WHERE organization_id = ${orgId}::uuid
        AND ai_confidence_avg IS NOT NULL
        AND created_at >= ${since}
      GROUP BY range
      ORDER BY range
    `;
    return buckets.map((b) => ({ range: b.range, count: Number(b.count) }));
  }

  async getTakeoverTrend(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 7);
    const rows = await this.prisma.$queryRaw<
      Array<{ date: string; ai_handled: bigint; human_takeover: bigint }>
    >`
      SELECT
        TO_CHAR(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS date,
        SUM(CASE WHEN ai_handled_count > 0 THEN 1 ELSE 0 END) AS ai_handled,
        SUM(CASE WHEN human_takeover_count > 0 THEN 1 ELSE 0 END) AS human_takeover
      FROM chatwoot_conversations
      WHERE organization_id = ${orgId}::uuid
        AND created_at >= ${since}
      GROUP BY date
      ORDER BY date
    `;
    return rows.map((r) => ({
      date: r.date,
      aiHandled: Number(r.ai_handled),
      humanTakeover: Number(r.human_takeover),
    }));
  }

  async getKbUsage(orgId: string, query: AnalyticsQueryDto) {
    const since = this.getSince(query.days ?? 30);
    const [totalQueries, withResults] = await Promise.all([
      this.prisma.kbQueryLog.count({
        where: { organizationId: orgId, createdAt: { gte: since } },
      }),
      this.prisma.kbQueryLog.count({
        where: {
          organizationId: orgId,
          resultsCount: { gt: 0 },
          createdAt: { gte: since },
        },
      }),
    ]);

    const topArticles = await this.prisma.$queryRaw<
      Array<{ kb_id: string; title: string; queries: bigint; avg_score: number }>
    >`
      SELECT q.kb_id, COALESCE(k.title, 'Unknown') AS title,
             COUNT(*) AS queries, AVG(q.top_score)::float AS avg_score
      FROM kb_query_log q
      LEFT JOIN knowledge_base k ON k.id = q.kb_id
      WHERE q.organization_id = ${orgId}::uuid
        AND q.created_at >= ${since}
        AND q.kb_id IS NOT NULL
      GROUP BY q.kb_id, k.title
      ORDER BY queries DESC
      LIMIT 10
    `;

    return {
      totalQueries,
      hitRate: totalQueries > 0 ? Math.round((withResults / totalQueries) * 1000) / 10 : 0,
      topArticles: topArticles.map((a) => ({
        kbId: a.kb_id,
        title: a.title,
        queries: Number(a.queries),
        avgScore: Math.round((a.avg_score ?? 0) * 100) / 100,
      })),
    };
  }
}
