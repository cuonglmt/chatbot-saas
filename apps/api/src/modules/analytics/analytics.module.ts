import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/services/prisma.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsExtendedController } from './analytics-extended.controller';
import { AnalyticsTicketsService } from './analytics-tickets.service';
import { AnalyticsSlaService } from './analytics-sla.service';
import { AnalyticsAiService } from './analytics-ai.service';
import { AnalyticsExportService } from './analytics-export.service';

@Module({
  imports: [PrismaModule],
  controllers: [AnalyticsController, AnalyticsExtendedController],
  providers: [
    AnalyticsTicketsService,
    AnalyticsSlaService,
    AnalyticsAiService,
    AnalyticsExportService,
  ],
  exports: [AnalyticsTicketsService, AnalyticsSlaService, AnalyticsAiService],
})
export class AnalyticsModule {}
