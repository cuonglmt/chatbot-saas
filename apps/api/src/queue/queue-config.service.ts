import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BullModuleOptions } from '@nestjs/bull';
import { JobOptions } from 'bull';

@Injectable()
export class QueueConfigService {
  private readonly logger = new Logger(QueueConfigService.name);

  constructor(private configService: ConfigService) {}

  /**
   * Get Redis configuration for Bull
   */
  getRedisConfig() {
    const config = {
      host: this.configService.get('REDIS_HOST', 'localhost'),
      port: parseInt(this.configService.get('REDIS_PORT', '6379'), 10),
      password: this.configService.get('REDIS_PASSWORD') || undefined,
      db: parseInt(this.configService.get('REDIS_DB', '0'), 10),
      // Don't use maxRetriesPerRequest or enableReadyCheck for Bull
      // See: https://github.com/OptimalBits/bull/issues/1873
    };

    this.logger.log(`Redis config: ${config.host}:${config.port}, db: ${config.db}`);
    return config;
  }

  /**
   * Get Bull module options
   */
  getBullOptions(): BullModuleOptions {
    return {
      redis: this.getRedisConfig(),
      prefix: this.configService.get('BULL_QUEUE_PREFIX', 'chatbot-saas'),
      defaultJobOptions: this.getDefaultJobOptions(),
    };
  }

  /**
   * Get default job options with retry logic
   */
  getDefaultJobOptions(): JobOptions {
    return {
      attempts: parseInt(this.configService.get('BULL_DEFAULT_JOB_OPTIONS_ATTEMPTS', '3'), 10),
      backoff: {
        type: this.configService.get('BULL_DEFAULT_JOB_OPTIONS_BACKOFF_TYPE', 'exponential') as any,
        delay: parseInt(
          this.configService.get('BULL_DEFAULT_JOB_OPTIONS_BACKOFF_DELAY', '2000'),
          10,
        ),
      },
      removeOnComplete: {
        // Match removeOnFail (500) so the health failure-rate (failed/(completed+failed)) is
        // representative — a small completed cap (100) vs 500 retained failures inflated the ratio.
        count: parseInt(this.configService.get('BULL_REMOVE_ON_COMPLETE_COUNT', '500'), 10),
      },
      removeOnFail: {
        count: parseInt(this.configService.get('BULL_REMOVE_ON_FAIL_COUNT', '500'), 10),
      },
      // Max wall-clock per job. Raised 30s→60s: orchestrator.process() can chain slow LLM
      // fallback calls (provider timeouts kimi=180s/zai=90s) and a 30s cap was tripping
      // "Promise timed out after 30000ms" on the worst-case path. Tunable via env.
      timeout: parseInt(this.configService.get('BULL_JOB_TIMEOUT_MS', '60000'), 10),
    };
  }

  /**
   * Get job options with specific priority
   */
  getJobOptionsWithPriority(priority: number): JobOptions {
    return {
      ...this.getDefaultJobOptions(),
      priority,
    };
  }

  /**
   * Check if Bull Board monitoring is enabled
   */
  isBullBoardEnabled(): boolean {
    return this.configService.get('BULL_BOARD_ENABLED', 'true') === 'true';
  }

  /**
   * Get Bull Board configuration
   */
  getBullBoardConfig() {
    return {
      path: this.configService.get('BULL_BOARD_PATH', '/admin/queues'),
      username: this.configService.get('BULL_BOARD_USERNAME', 'admin'),
      password: this.configService.get('BULL_BOARD_PASSWORD', 'change-me'),
    };
  }
}
