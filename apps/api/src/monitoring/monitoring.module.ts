import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { MetricsService } from './metrics.service';
import { MetricsController } from './metrics.controller';
import { AlertService } from './alert.service';
import { QueueHealthService } from './queue-health.service';
import { QueueHealthController } from './queue-health.controller';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'ai-response',
    }),
  ],
  controllers: [MetricsController, QueueHealthController],
  providers: [MetricsService, AlertService, QueueHealthService],
  exports: [MetricsService, AlertService, QueueHealthService],
})
export class MonitoringModule {}
