import { Controller, Get, Post, UseGuards, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { DashboardMetricsService } from '../services/dashboard-metrics.service';
import { SyncHistoryService } from '@/integrations/chatwoot/services/sync-history.service';
import { ChatwootSyncAllService } from '@/integrations/chatwoot/chatwoot-sync-all.service';
import { ConfigService } from '@nestjs/config';
import { SyncLockService } from '@/integrations/chatwoot/services/sync-lock.service';
import { SyncHistoryQueryDto } from '../dto/sync-history-query.dto';
import { ChartsQueryDto } from '../dto/charts-query.dto';
import { randomUUID } from 'crypto';

/**
 * Admin Dashboard API Controller
 * Protected by API key authentication
 */
@Controller('admin/dashboard')
@UseGuards(AdminAuthGuard)
export class DashboardController {
  constructor(
    private dashboardMetrics: DashboardMetricsService,
    private syncHistory: SyncHistoryService,
    private syncAllService: ChatwootSyncAllService,
    private syncLockService: SyncLockService,
    private configService: ConfigService,
  ) {}

  /**
   * Get comprehensive dashboard metrics
   * GET /api/v1/admin/dashboard/metrics
   */
  @Get('metrics')
  async getMetrics() {
    return this.dashboardMetrics.getDashboardMetrics();
  }

  /**
   * Get current sync status
   * GET /api/v1/admin/dashboard/sync/status
   */
  @Get('sync/status')
  async getSyncStatus() {
    return this.dashboardMetrics.getSyncStatus();
  }

  /**
   * Get sync history with pagination
   * GET /api/v1/admin/dashboard/sync/history?limit=50
   */
  @Get('sync/history')
  async getSyncHistory(@Query() query: SyncHistoryQueryDto) {
    const orgId = this.configService.get('DEFAULT_ORG_ID');
    const history = await this.syncHistory.getRecentSyncHistory(orgId, query.limit || 50);
    const stats = await this.syncHistory.getSyncStatistics(orgId);

    return {
      history,
      statistics: stats,
      totalRecords: stats.total,
    };
  }

  /**
   * Trigger manual sync
   * POST /api/v1/admin/dashboard/sync/trigger
   */
  @Post('sync/trigger')
  @HttpCode(HttpStatus.ACCEPTED)
  async triggerSync() {
    const jobId = randomUUID();
    const orgId = this.configService.get('DEFAULT_ORG_ID');

    // Check if already running
    const isRunning = await this.syncLockService.isSyncRunning();
    if (isRunning) {
      return {
        success: false,
        message: 'Sync job already running',
        status: 'rejected',
      };
    }

    // Acquire lock
    const lockAcquired = await this.syncLockService.acquireLock(jobId);
    if (!lockAcquired) {
      return {
        success: false,
        message: 'Failed to acquire sync lock',
        status: 'rejected',
      };
    }

    // Create sync execution record
    const executionId = await this.syncHistory.createSyncExecution(orgId);

    // Trigger sync asynchronously
    this.runSyncAsync(jobId, orgId, executionId);

    return {
      success: true,
      message: 'Sync triggered successfully',
      jobId,
      executionId,
      status: 'accepted',
    };
  }

  /**
   * Run sync asynchronously
   */
  private async runSyncAsync(jobId: string, orgId: string, executionId: string) {
    try {
      const result = await this.syncAllService.syncAllInboxes();

      // Calculate totals
      const totalConversations = result.inboxes.reduce(
        (sum, inbox) => sum + (inbox.synced || 0),
        0,
      );
      const totalMessages = result.totalSynced || 0;

      // Mark as completed
      await this.syncHistory.completeSyncExecution(executionId, {
        conversationsSync: totalConversations,
        messagesSync: totalMessages,
      });
    } catch (error: any) {
      await this.syncHistory.failSyncExecution(executionId, [
        error?.message || 'Unknown error',
        error?.stack || '',
      ]);
    } finally {
      await this.syncLockService.releaseLock(jobId);
    }
  }

  /**
   * Force unlock sync (emergency use)
   * POST /api/v1/admin/dashboard/sync/unlock
   */
  @Post('sync/unlock')
  @HttpCode(HttpStatus.OK)
  async forceUnlock() {
    await this.syncLockService.forceUnlock();

    return {
      success: true,
      message: 'Sync lock forcefully released',
    };
  }

  /**
   * Get system health overview
   * GET /api/v1/admin/dashboard/health
   */
  @Get('health')
  async getHealth() {
    return this.dashboardMetrics.getSystemHealth();
  }

  /**
   * Get chart data for historical trends
   * GET /api/v1/admin/dashboard/charts?limit=30
   */
  @Get('charts')
  async getCharts(@Query() query: ChartsQueryDto) {
    const orgId = this.configService.get('DEFAULT_ORG_ID');

    // Get recent sync executions for charts
    const history = await this.syncHistory.getRecentSyncHistory(orgId, query.limit || 30);

    // Prepare chart data
    const durationData = history
      .filter((h) => h.status === 'completed' && h.durationMs)
      .map((h) => ({
        timestamp: h.startedAt,
        duration: Math.round((h.durationMs || 0) / 1000), // Convert to seconds
      }))
      .reverse();

    const successFailureData = {
      completed: history.filter((h) => h.status === 'completed').length,
      failed: history.filter((h) => h.status === 'failed').length,
      running: history.filter((h) => h.status === 'running').length,
    };

    const messageSyncData = history
      .filter((h) => h.status === 'completed')
      .map((h) => ({
        timestamp: h.startedAt,
        messages: h.messagesSync,
        conversations: h.conversationsSync,
      }))
      .reverse();

    return {
      syncDuration: durationData,
      successFailure: successFailureData,
      messageSync: messageSyncData,
    };
  }
}
