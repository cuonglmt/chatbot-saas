import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { ChatwootSyncAllService } from '../integrations/chatwoot/chatwoot-sync-all.service';

@Injectable()
export class ChatwootSyncSchedulerService {
  private readonly logger = new Logger(ChatwootSyncSchedulerService.name);
  private enabled: boolean;
  private isRunning = false;
  private lastRunAt: Date | null = null;
  private lastRunResult: { synced: number; errors: number } | null = null;

  constructor(
    private readonly syncAllService: ChatwootSyncAllService,
    private readonly config: ConfigService,
  ) {
    this.enabled = this.config.get('CHATWOOT_SYNC_CRON_ENABLED', 'true') === 'true';
    this.logger.log(`Chatwoot sync cron: ${this.enabled ? 'enabled' : 'disabled'}`);
  }

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'chatwoot-sync' })
  async handleCron() {
    if (!this.enabled || this.isRunning) return;
    this.isRunning = true;

    try {
      const result = await this.syncAllService.syncAllInboxes({ status: 'all' });
      this.lastRunAt = new Date();
      this.lastRunResult = {
        synced: result.totalSynced ?? 0,
        errors: result.totalErrors ?? 0,
      };
      if (result.totalSynced > 0 || result.totalErrors > 0) {
        this.logger.log(
          `Chatwoot sync: ${result.totalSynced} synced, ${result.totalErrors} errors across ${result.totalInboxes} inboxes`,
        );
      }
    } catch (error: any) {
      this.logger.error(`Chatwoot sync cron failed: ${error.message}`);
    } finally {
      this.isRunning = false;
    }
  }

  getStatus() {
    return {
      enabled: this.enabled,
      lastRunAt: this.lastRunAt,
      lastRunResult: this.lastRunResult,
      nextRunAt: this.enabled ? new Date(Date.now() + 10 * 60 * 1000) : null,
    };
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.logger.log(`Chatwoot sync cron ${enabled ? 'enabled' : 'disabled'}`);
  }
}
