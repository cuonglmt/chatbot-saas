import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import * as promClient from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsService.name);
  private readonly register: promClient.Registry;

  // Counter metrics
  private readonly jobsProcessedCounter: promClient.Counter;
  private readonly jobsFailedCounter: promClient.Counter;

  // Gauge metrics
  private readonly jobsWaitingGauge: promClient.Gauge;
  private readonly jobsActiveGauge: promClient.Gauge;
  private readonly jobsDelayedGauge: promClient.Gauge;
  private readonly jobsFailedGauge: promClient.Gauge;
  private readonly jobsCompletedGauge: promClient.Gauge;

  // Histogram metrics
  private readonly jobDurationHistogram: promClient.Histogram;
  private readonly jobWaitTimeHistogram: promClient.Histogram;

  private metricsInterval: ReturnType<typeof setInterval> | null = null;

  constructor(@InjectQueue('ai-response') private aiResponseQueue: Queue) {
    // Create registry
    this.register = new promClient.Registry();

    // Set default labels
    this.register.setDefaultLabels({
      app: 'chatbot-saas-api',
      environment: process.env.NODE_ENV || 'development',
    });

    // Collect default metrics (CPU, memory, etc)
    promClient.collectDefaultMetrics({ register: this.register });

    // Initialize custom metrics
    this.jobsProcessedCounter = new promClient.Counter({
      name: 'bull_queue_jobs_processed_total',
      help: 'Total number of processed jobs',
      labelNames: ['queue', 'status'],
      registers: [this.register],
    });

    this.jobsFailedCounter = new promClient.Counter({
      name: 'bull_queue_jobs_failed_total',
      help: 'Total number of failed jobs',
      labelNames: ['queue', 'reason'],
      registers: [this.register],
    });

    this.jobsWaitingGauge = new promClient.Gauge({
      name: 'bull_queue_jobs_waiting',
      help: 'Number of jobs waiting in queue',
      labelNames: ['queue'],
      registers: [this.register],
    });

    this.jobsActiveGauge = new promClient.Gauge({
      name: 'bull_queue_jobs_active',
      help: 'Number of jobs currently being processed',
      labelNames: ['queue'],
      registers: [this.register],
    });

    this.jobsDelayedGauge = new promClient.Gauge({
      name: 'bull_queue_jobs_delayed',
      help: 'Number of jobs delayed',
      labelNames: ['queue'],
      registers: [this.register],
    });

    this.jobsFailedGauge = new promClient.Gauge({
      name: 'bull_queue_jobs_failed',
      help: 'Number of failed jobs',
      labelNames: ['queue'],
      registers: [this.register],
    });

    this.jobsCompletedGauge = new promClient.Gauge({
      name: 'bull_queue_jobs_completed',
      help: 'Number of completed jobs',
      labelNames: ['queue'],
      registers: [this.register],
    });

    this.jobDurationHistogram = new promClient.Histogram({
      name: 'bull_queue_job_duration_seconds',
      help: 'Job processing duration in seconds',
      labelNames: ['queue'],
      buckets: [0.1, 0.5, 1, 2, 5, 10, 30, 60],
      registers: [this.register],
    });

    this.jobWaitTimeHistogram = new promClient.Histogram({
      name: 'bull_queue_job_wait_time_seconds',
      help: 'Job wait time in queue in seconds',
      labelNames: ['queue'],
      buckets: [0.1, 0.5, 1, 2, 5, 10, 30, 60],
      registers: [this.register],
    });
  }

  async onModuleInit() {
    // Skip metrics collection in test environment
    if (process.env.NODE_ENV === 'test' || process.env.METRICS_ENABLED === 'false') {
      this.logger.log('Metrics collection disabled in test environment');
      return;
    }

    // Start collecting metrics every 15 seconds
    this.metricsInterval = setInterval(() => {
      this.collectQueueMetrics();
    }, 15000);

    // Collect immediately on startup
    await this.collectQueueMetrics();
  }

  /**
   * Collect metrics from Bull queues
   */
  private async collectQueueMetrics() {
    const queueName = 'ai-response';

    try {
      const counts = await this.aiResponseQueue.getJobCounts();

      this.jobsWaitingGauge.set({ queue: queueName }, counts.waiting || 0);
      this.jobsActiveGauge.set({ queue: queueName }, counts.active || 0);
      this.jobsDelayedGauge.set({ queue: queueName }, counts.delayed || 0);
      this.jobsFailedGauge.set({ queue: queueName }, counts.failed || 0);
      this.jobsCompletedGauge.set({ queue: queueName }, counts.completed || 0);
    } catch (error) {
      this.logger.error('Failed to collect queue metrics:', error);
    }
  }

  /**
   * Record job completion
   */
  recordJobCompleted(queueName: string, durationSeconds: number) {
    this.jobsProcessedCounter.inc({ queue: queueName, status: 'completed' });
    this.jobDurationHistogram.observe({ queue: queueName }, durationSeconds);
  }

  /**
   * Record job failure
   */
  recordJobFailed(queueName: string, reason: string) {
    this.jobsFailedCounter.inc({ queue: queueName, reason });
    this.jobsProcessedCounter.inc({ queue: queueName, status: 'failed' });
  }

  /**
   * Record job wait time
   */
  recordJobWaitTime(queueName: string, waitTimeSeconds: number) {
    this.jobWaitTimeHistogram.observe({ queue: queueName }, waitTimeSeconds);
  }

  /**
   * Get metrics in Prometheus format
   */
  async getMetrics(): Promise<string> {
    return this.register.metrics();
  }

  /**
   * Get metrics as JSON (for debugging)
   */
  onModuleDestroy() {
    if (this.metricsInterval) {
      clearInterval(this.metricsInterval);
      this.metricsInterval = null;
    }
    this.logger.log('Metrics collection stopped');
  }

  async getMetricsJSON(): Promise<any> {
    return this.register.getMetricsAsJSON();
  }
}
