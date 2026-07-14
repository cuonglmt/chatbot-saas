import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class SyncLockService implements OnModuleDestroy {
  private readonly logger = new Logger(SyncLockService.name);
  private readonly redis: Redis;
  private readonly lockKey = 'chatwoot:sync:lock';
  private readonly lockTtl = 1800; // 30 minutes

  constructor(private configService: ConfigService) {
    this.redis = new Redis({
      host: this.configService.get('REDIS_HOST', 'localhost'),
      port: this.configService.get('REDIS_PORT', 6379),
      password: this.configService.get('REDIS_PASSWORD'),
    });
  }

  /**
   * Acquire distributed lock for sync job
   * Returns true if lock acquired, false otherwise
   */
  async acquireLock(jobId: string): Promise<boolean> {
    try {
      // SET NX (only if not exists) + EX (expiry)
      const result = await this.redis.set(this.lockKey, jobId, 'EX', this.lockTtl, 'NX');

      if (result === 'OK') {
        this.logger.log(`Lock acquired for job: ${jobId}`);
        return true;
      } else {
        const currentLock = await this.redis.get(this.lockKey);
        this.logger.warn(`Lock already held by: ${currentLock}`);
        return false;
      }
    } catch (error) {
      this.logger.error('Failed to acquire lock', error);
      return false;
    }
  }

  /**
   * Release lock after sync completion
   */
  async releaseLock(jobId: string): Promise<boolean> {
    try {
      // Only delete if we own the lock (Lua script for atomicity)
      const luaScript = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        else
          return 0
        end
      `;

      const result = await this.redis.eval(luaScript, 1, this.lockKey, jobId);

      if (result === 1) {
        this.logger.log(`Lock released for job: ${jobId}`);
        return true;
      } else {
        this.logger.warn(`Lock not owned by job: ${jobId}`);
        return false;
      }
    } catch (error) {
      this.logger.error('Failed to release lock', error);
      return false;
    }
  }

  /**
   * Check if sync is currently running
   */
  async isSyncRunning(): Promise<boolean> {
    const lock = await this.redis.get(this.lockKey);
    return lock !== null;
  }

  /**
   * Get current lock holder (job ID)
   */
  async getCurrentLockHolder(): Promise<string | null> {
    return this.redis.get(this.lockKey);
  }

  /**
   * Force unlock (emergency use only)
   */
  async forceUnlock(): Promise<void> {
    await this.redis.del(this.lockKey);
    this.logger.warn('Force unlock executed');
  }

  /**
   * Cleanup Redis connection on module destroy
   */
  async onModuleDestroy() {
    await this.redis.quit();
    this.logger.log('Redis connection closed');
  }
}
