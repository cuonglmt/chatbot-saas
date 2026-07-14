import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../common/services/prisma.module';
import { JiraModule } from '../integrations/jira/jira.module';
import { AiEngineModule } from '../ai-engine/ai-engine.module';
import { ChatwootModule } from '../integrations/chatwoot/chatwoot.module';
import { TicketSchedulerService } from './ticket-scheduler.service';
import { TicketSchedulerController } from './ticket-scheduler.controller';
import { ChatwootSyncSchedulerService } from './chatwoot-sync-scheduler.service';

@Module({
  imports: [ConfigModule, PrismaModule, JiraModule, AiEngineModule, ChatwootModule],
  controllers: [TicketSchedulerController],
  providers: [TicketSchedulerService, ChatwootSyncSchedulerService],
  exports: [TicketSchedulerService, ChatwootSyncSchedulerService],
})
export class SchedulerModule {}
