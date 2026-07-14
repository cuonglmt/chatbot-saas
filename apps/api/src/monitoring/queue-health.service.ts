import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { AlertService } from './alert.service';

export interface QueueHealth {
  queue: string;
  status: 'healthy' | 'degraded' | 'unhealthy';
  metrics: {
    waiting: number;
    active: number;
    completed: number;
    failed: number;
    delayed: number;
    failureRate: number;
    avgWaitTime?: number;
  };
  issues: string[];
  timestamp: Date;
}

@Injectable()
export class QueueHealthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QueueHealthService.name);

  // Thresholds
  private readonly MAX_WAITING_JOBS = 1000;
  // Failure rate is computed over Bull's RETAINED completed+failed jobs (see removeOnComplete/
  // removeOnFail in queue-config). It is a coarse proxy, not a true lifetime rate, so keep the
  // bar realistic (10%) and require a minimum sample before alarming — a 1% bar tripped on a
  // single old timeout and spammed the log every 60s.
  private readonly MAX_FAILURE_RATE = 0.1; // 10%
  private readonly MIN_FAILURE_SAMPLE = 50; // don't judge failure rate below this many finished jobs
  private readonly MAX_WAIT_TIME_SECONDS = 10;

  constructor(
    @InjectQueue('ai-response') private aiResponseQueue: Queue,
    private alertService: AlertService,
  ) {}

  private healthInterval: ReturnType<typeof setInterval> | null = null;

  async onModuleInit() {
    // Check queue health every 60 seconds
    this.healthInterval = setInterval(() => {
      this.checkQueueHealth();
    }, 60000);

    // Check immediately on startup
    await this.checkQueueHealth();
  }

  /**
   * Check health of all queues
   */
  async checkQueueHealth(): Promise<void> {
    try {
      const health = await this.getQueueHealth('ai-response');

      if (health.status === 'unhealthy') {
        this.logger.error(`Queue ${health.queue} is unhealthy: ${health.issues.join(', ')}`);

        // Send alert for critical issues
        if (health.metrics.failureRate > this.MAX_FAILURE_RATE) {
          await this.alertService.queueFailureAlert(
            health.queue,
            health.metrics.failureRate * 100,
            health.metrics,
          );
        }
      } else if (health.status === 'degraded') {
        this.logger.warn(`Queue ${health.queue} is degraded: ${health.issues.join(', ')}`);

        // Send alert for degraded state
        await this.alertService.queueHealthAlert(
          health.queue,
          health.issues.join(', '),
          health.metrics,
        );
      }
    } catch (error) {
      this.logger.error('Failed to check queue health:', error);
    }
  }

  /**
   * Get health status for a queue
   */
  async getQueueHealth(queueName: string): Promise<QueueHealth> {
    const queue = this.aiResponseQueue;
    const counts = await queue.getJobCounts();
    const issues: string[] = [];

    // Calculate failure rate
    const total = counts.completed + counts.failed;
    const failureRate = total > 0 ? counts.failed / total : 0;
    // Only meaningful with enough finished jobs (avoids alarming on a couple of old failures
    // while few completed jobs are retained).
    const failureRateSignificant = total >= this.MIN_FAILURE_SAMPLE;

    // Check for issues
    if (counts.waiting > this.MAX_WAITING_JOBS) {
      issues.push(`High queue depth: ${counts.waiting} jobs waiting`);
    }

    if (failureRateSignificant && failureRate > this.MAX_FAILURE_RATE) {
      issues.push(`High failure rate: ${(failureRate * 100).toFixed(1)}%`);
    }

    if (counts.failed > 100) {
      issues.push(`Many failed jobs: ${counts.failed}`);
    }

    // Determine status
    let status: 'healthy' | 'degraded' | 'unhealthy';
    if (issues.length === 0) {
      status = 'healthy';
    } else if (
      (failureRateSignificant && failureRate > this.MAX_FAILURE_RATE) ||
      counts.waiting > this.MAX_WAITING_JOBS * 2
    ) {
      status = 'unhealthy';
    } else {
      status = 'degraded';
    }

    return {
      queue: queueName,
      status,
      metrics: {
        waiting: counts.waiting,
        active: counts.active,
        completed: counts.completed,
        failed: counts.failed,
        delayed: counts.delayed,
        failureRate,
      },
      issues,
      timestamp: new Date(),
    };
  }

  /**
   * Get health status for all queues
   */
  async getAllQueuesHealth(): Promise<QueueHealth[]> {
    return [await this.getQueueHealth('ai-response')];
  }

  onModuleDestroy() {
    if (this.healthInterval) {
      clearInterval(this.healthInterval);
      this.healthInterval = null;
    }
    this.logger.log('Queue health checks stopped');
  }
}
