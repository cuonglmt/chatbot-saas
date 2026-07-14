import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';
import { SyncLockService } from '@/integrations/chatwoot/services/sync-lock.service';
import { SyncHistoryService } from '@/integrations/chatwoot/services/sync-history.service';
import { QueueHealthService } from '@/monitoring/queue-health.service';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class DashboardMetricsService {
  constructor(
    private prisma: PrismaService,
    private syncLockService: SyncLockService,
    private syncHistoryService: SyncHistoryService,
    private queueHealthService: QueueHealthService,
    private configService: ConfigService,
  ) {}

  /**
   * Get comprehensive dashboard metrics
   */
  async getDashboardMetrics(organizationId?: string) {
    const orgId = organizationId || this.configService.get('DEFAULT_ORG_ID') || '';

    if (!orgId) {
      throw new Error('Organization ID is required');
    }

    const [conversationStats, messageStats, syncStats, queueHealth, inboxBreakdown] =
      await Promise.all([
        this.getConversationStats(orgId),
        this.getMessageStats(orgId),
        this.syncHistoryService.getSyncStatistics(orgId),
        this.queueHealthService.getQueueHealth('ai-response'),
        this.getInboxBreakdown(orgId),
      ]);

    return {
      conversations: conversationStats,
      messages: messageStats,
      sync: syncStats,
      queue: queueHealth,
      inboxes: inboxBreakdown,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Get conversation statistics
   */
  private async getConversationStats(organizationId: string) {
    const [total, open, resolved, today] = await Promise.all([
      this.prisma.chatwootConversation.count({
        where: { organizationId },
      }),
      this.prisma.chatwootConversation.count({
        where: { organizationId, status: 'open' },
      }),
      this.prisma.chatwootConversation.count({
        where: { organizationId, status: 'resolved' },
      }),
      this.prisma.chatwootConversation.count({
        where: {
          organizationId,
          createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
        },
      }),
    ]);

    return {
      total,
      open,
      resolved,
      today,
      resolvedRate: total > 0 ? ((resolved / total) * 100).toFixed(2) + '%' : '0%',
    };
  }

  /**
   * Get message statistics
   */
  private async getMessageStats(organizationId: string) {
    const todayStart = new Date(new Date().setHours(0, 0, 0, 0));

    // Single optimized query using raw SQL with JOINs
    const result = await this.prisma.$queryRaw<
      Array<{
        total: bigint;
        incoming: bigint;
        outgoing: bigint;
        today: bigint;
        aiGenerated: bigint;
      }>
    >`
      SELECT
        COUNT(m.id)::bigint as total,
        COUNT(m.id) FILTER (WHERE m.message_type = 'incoming')::bigint as incoming,
        COUNT(m.id) FILTER (WHERE m.message_type = 'outgoing')::bigint as outgoing,
        COUNT(m.id) FILTER (WHERE m.created_at >= ${todayStart})::bigint as today,
        COUNT(m.id) FILTER (WHERE m.ai_generated = true)::bigint as "aiGenerated"
      FROM chatwoot_messages m
      INNER JOIN chatwoot_conversations c ON m.conversation_id = c.id
      WHERE c.organization_id = ${organizationId}::uuid
    `;

    const stats = result[0];
    const total = Number(stats.total);
    const aiGenerated = Number(stats.aiGenerated);

    return {
      total,
      incoming: Number(stats.incoming),
      outgoing: Number(stats.outgoing),
      today: Number(stats.today),
      aiGenerated,
      aiRate: total > 0 ? ((aiGenerated / total) * 100).toFixed(2) + '%' : '0%',
    };
  }

  /**
   * Get inbox breakdown with conversation/message counts
   */
  private async getInboxBreakdown(organizationId: string) {
    // Single optimized query using raw SQL to avoid N+1 problem
    const inboxStats = await this.prisma.$queryRaw<
      Array<{
        inboxId: number;
        conversationCount: bigint;
        messageCount: bigint;
      }>
    >`
      SELECT
        c.chatwoot_inbox_id as "inboxId",
        COUNT(DISTINCT c.id)::bigint as "conversationCount",
        COUNT(m.id)::bigint as "messageCount"
      FROM chatwoot_conversations c
      LEFT JOIN chatwoot_messages m ON m.conversation_id = c.id
      WHERE c.organization_id = ${organizationId}::uuid
      GROUP BY c.chatwoot_inbox_id
      ORDER BY COUNT(DISTINCT c.id) DESC
    `;

    // Convert bigint to number for JSON serialization
    return inboxStats.map((stat) => ({
      inboxId: stat.inboxId,
      conversationCount: Number(stat.conversationCount),
      messageCount: Number(stat.messageCount),
    }));
  }

  /**
   * Get real-time sync status
   */
  async getSyncStatus() {
    const orgId = this.configService.get('DEFAULT_ORG_ID') || '';

    if (!orgId) {
      throw new Error('Organization ID is required');
    }

    const [isRunning, currentJobId, lastSync, stats] = await Promise.all([
      this.syncLockService.isSyncRunning(),
      this.syncLockService.getCurrentLockHolder(),
      this.syncHistoryService.getLastSuccessfulSync(orgId),
      this.syncHistoryService.getSyncStatistics(orgId),
    ]);

    // Calculate next scheduled sync (hourly schedule)
    const now = new Date();
    const nextSync = new Date(now);
    nextSync.setHours(now.getHours() + 1, 0, 0, 0);

    return {
      isRunning,
      currentJobId,
      lastSuccessfulSync: lastSync,
      nextScheduledSync: nextSync.toISOString(),
      statistics: stats,
      status: isRunning ? 'running' : lastSync ? 'idle' : 'never_run',
    };
  }

  /**
   * Get system health overview
   */
  async getSystemHealth() {
    const [queueHealth, databaseStatus] = await Promise.all([
      this.queueHealthService.getQueueHealth('ai-response'),
      this.checkDatabaseHealth(),
    ]);

    return {
      queue: queueHealth,
      database: databaseStatus,
      timestamp: new Date().toISOString(),
      overallStatus:
        queueHealth.status === 'healthy' && databaseStatus.healthy
          ? 'healthy'
          : queueHealth.status === 'degraded' || !databaseStatus.healthy
            ? 'degraded'
            : 'unhealthy',
    };
  }

  /**
   * Check database health
   */
  private async checkDatabaseHealth() {
    try {
      const start = Date.now();
      await this.prisma.$queryRaw`SELECT 1`;
      const responseTime = Date.now() - start;

      return {
        healthy: true,
        responseTime,
        status: responseTime < 100 ? 'fast' : responseTime < 500 ? 'normal' : 'slow',
      };
    } catch (error: any) {
      return {
        healthy: false,
        error: error?.message || 'Unknown error',
        status: 'error',
      };
    }
  }
}
