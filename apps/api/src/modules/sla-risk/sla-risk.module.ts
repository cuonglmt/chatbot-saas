import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../../common/services/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SlaRiskController } from './sla-risk.controller';
import { SlaRiskService } from './sla-risk.service';
import { SlaBreachUpdaterService } from './sla-breach-updater.service';
import { SlaPauseService } from './sla-pause.service';

@Module({
  imports: [PrismaModule, ScheduleModule, NotificationsModule],
  controllers: [SlaRiskController],
  providers: [SlaRiskService, SlaBreachUpdaterService, SlaPauseService],
  exports: [SlaRiskService, SlaPauseService],
})
export class SlaRiskModule {}
