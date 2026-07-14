import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';

export interface SyncExecutionDto {
  id: string;
  organizationId: string;
  startedAt: Date;
  completedAt: Date | null;
  status: 'running' | 'completed' | 'failed';
  conversationsSync: number;
  messagesSync: number;
  errors: string[];
  durationMs: number | null;
}

@Injectable()
export class SyncHistoryService {
  private readonly logger = new Logger(SyncHistoryService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Create new sync execution record
   */
  async createSyncExecution(organizationId: string): Promise<string> {
    const execution = await this.prisma.syncExecution.create({
      data: {
        organizationId,
        status: 'running',
        startedAt: new Date(),
        conversationsSync: 0,
        messagesSync: 0,
        errors: [],
      },
    });

    this.logger.log(`Sync execution created: ${execution.id}`);
    return execution.id;
  }

  /**
   * Update sync execution with progress
   */
  async updateSyncProgress(
    executionId: string,
    progress: {
      conversationsSync?: number;
      messagesSync?: number;
    },
  ): Promise<void> {
    await this.prisma.syncExecution.update({
      where: { id: executionId },
      data: progress,
    });
  }

  /**
   * Mark sync as completed
   */
  async completeSyncExecution(
    executionId: string,
    result: {
      conversationsSync: number;
      messagesSync: number;
    },
  ): Promise<void> {
    const execution = await this.prisma.syncExecution.findUnique({
      where: { id: executionId },
    });

    if (!execution) {
      throw new Error(`Sync execution not found: ${executionId}`);
    }

    const durationMs = Date.now() - execution.startedAt.getTime();

    await this.prisma.syncExecution.update({
      where: { id: executionId },
      data: {
        status: 'completed',
        completedAt: new Date(),
        conversationsSync: result.conversationsSync,
        messagesSync: result.messagesSync,
        durationMs,
      },
    });

    this.logger.log(`Sync execution completed: ${executionId} (${durationMs}ms)`);
  }

  /**
   * Mark sync as failed
   */
  async failSyncExecution(executionId: string, errors: string[]): Promise<void> {
    const execution = await this.prisma.syncExecution.findUnique({
      where: { id: executionId },
    });

    if (!execution) {
      throw new Error(`Sync execution not found: ${executionId}`);
    }

    const durationMs = Date.now() - execution.startedAt.getTime();

    await this.prisma.syncExecution.update({
      where: { id: executionId },
      data: {
        status: 'failed',
        completedAt: new Date(),
        errors,
        durationMs,
      },
    });

    this.logger.error(`Sync execution failed: ${executionId}`, errors);
  }

  /**
   * Get recent sync history
   */
  async getRecentSyncHistory(organizationId: string, limit = 10): Promise<SyncExecutionDto[]> {
    const results = await this.prisma.syncExecution.findMany({
      where: { organizationId },
      orderBy: { startedAt: 'desc' },
      take: limit,
    });

    return results as SyncExecutionDto[];
  }

  /**
   * Get last successful sync
   */
  async getLastSuccessfulSync(organizationId: string): Promise<SyncExecutionDto | null> {
    const result = await this.prisma.syncExecution.findFirst({
      where: {
        organizationId,
        status: 'completed',
      },
      orderBy: { completedAt: 'desc' },
    });

    return result as SyncExecutionDto | null;
  }

  /**
   * Get sync statistics
   */
  async getSyncStatistics(organizationId: string) {
    const [total, completed, failed, running] = await Promise.all([
      this.prisma.syncExecution.count({ where: { organizationId } }),
      this.prisma.syncExecution.count({ where: { organizationId, status: 'completed' } }),
      this.prisma.syncExecution.count({ where: { organizationId, status: 'failed' } }),
      this.prisma.syncExecution.count({ where: { organizationId, status: 'running' } }),
    ]);

    const avgDuration = await this.prisma.syncExecution.aggregate({
      where: { organizationId, status: 'completed', durationMs: { not: null } },
      _avg: { durationMs: true },
    });

    return {
      total,
      completed,
      failed,
      running,
      successRate: total > 0 ? ((completed / total) * 100).toFixed(2) + '%' : '0%',
      avgDurationMs: avgDuration._avg.durationMs || 0,
    };
  }
}
