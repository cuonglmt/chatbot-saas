import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../../common/services/prisma.module';
import { AuditLogService } from '../../common/services/audit-log.service';
import { JiraApiService } from './jira-api.service';
import { JiraTicketService } from './jira-ticket.service';
import { JiraTicketQueryService } from './jira-ticket-query.service';
import { TicketNotifierService } from './ticket-notifier.service';
import { JiraTriggerService } from './jira-trigger.service';
import { JiraTriggerConfigService } from './jira-trigger-config.service';
import { JiraWebhookService } from './jira-webhook.service';
import { JiraBatchService } from './jira-batch.service';
import { JiraTicketController } from './controllers/jira-ticket.controller';
import { JiraTriggerController } from './controllers/jira-trigger.controller';
import { JiraWebhookController } from './controllers/jira-webhook.controller';
import { JiraBatchController } from './controllers/jira-batch.controller';
import { JiraSignatureGuard } from './guards/jira-signature.guard';
import { JiraStatusReconcilerService } from './jira-status-reconciler.service';
import { SlaRiskModule } from '../../modules/sla-risk/sla-risk.module';

@Module({
  imports: [ConfigModule, ScheduleModule, PrismaModule, SlaRiskModule],
  controllers: [
    JiraTicketController,
    JiraTriggerController,
    JiraWebhookController,
    JiraBatchController,
  ],
  providers: [
    JiraApiService,
    JiraTicketService,
    JiraTicketQueryService,
    TicketNotifierService,
    JiraTriggerService,
    JiraTriggerConfigService,
    JiraWebhookService,
    JiraBatchService,
    JiraSignatureGuard,
    JiraStatusReconcilerService,
    AuditLogService,
  ],
  exports: [
    JiraApiService,
    JiraTicketService,
    JiraTicketQueryService,
    JiraTriggerService,
    JiraTriggerConfigService,
    JiraWebhookService,
    JiraBatchService,
  ],
})
export class JiraModule {}
