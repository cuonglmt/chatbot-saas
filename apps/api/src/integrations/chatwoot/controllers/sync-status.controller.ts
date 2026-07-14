import { Controller, Get, UseGuards } from '@nestjs/common';
import { SyncLockService } from '../services/sync-lock.service';
import { SyncHistoryService } from '../services/sync-history.service';
import { JwtAuthGuard } from '../../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../modules/auth/guards/roles.guard';
import { Roles } from '../../../modules/auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../../common/decorators/tenant.decorator';

@Controller('sync')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class SyncStatusController {
  constructor(
    private lockService: SyncLockService,
    private historyService: SyncHistoryService,
  ) {}

  /**
   * Get current sync status
   * GET /api/v1/sync/status
   */
  @Get('status')
  async getSyncStatus() {
    const isRunning = await this.lockService.isSyncRunning();
    const currentLock = await this.lockService.getCurrentLockHolder();

    return {
      isRunning,
      currentJobId: currentLock,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Get sync history
   * GET /api/v1/sync/history
   */
  @Get('history')
  async getSyncHistory(@CurrentOrganization() orgId: string) {
    const history = await this.historyService.getRecentSyncHistory(orgId, 20);
    const lastSuccess = await this.historyService.getLastSuccessfulSync(orgId);

    return {
      history,
      lastSuccessfulSync: lastSuccess,
    };
  }

  /**
   * Get sync statistics
   * GET /api/v1/sync/stats
   */
  @Get('stats')
  async getSyncStats(@CurrentOrganization() orgId: string) {
    const stats = await this.historyService.getSyncStatistics(orgId);

    return {
      organizationId: orgId,
      statistics: stats,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Get next scheduled sync time
   * GET /api/v1/sync/next
   */
  @Get('next')
  async getNextScheduledSync() {
    // Calculate next hourly sync (assuming hourly schedule)
    const now = new Date();
    const nextHour = new Date(now);
    nextHour.setHours(now.getHours() + 1, 0, 0, 0);

    return {
      nextSync: nextHour.toISOString(),
      schedule: 'hourly',
      cronExpression: '0 */1 * * *',
    };
  }
}
