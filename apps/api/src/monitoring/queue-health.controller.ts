import { Controller, Get, UseGuards } from '@nestjs/common';
import { QueueHealthService } from './queue-health.service';
import { ApiKeyGuard } from '../common/guards/api-key.guard';

@Controller('health/queue')
@UseGuards(ApiKeyGuard)
export class QueueHealthController {
  constructor(private readonly queueHealthService: QueueHealthService) {}

  @Get()
  async getQueueHealth() {
    const health = await this.queueHealthService.getAllQueuesHealth();
    const overallStatus = health.some((h) => h.status === 'unhealthy')
      ? 'unhealthy'
      : health.some((h) => h.status === 'degraded')
        ? 'degraded'
        : 'healthy';

    return {
      status: overallStatus,
      queues: health,
      timestamp: new Date(),
    };
  }
}
