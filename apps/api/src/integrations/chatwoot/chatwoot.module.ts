import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { ConfigModule } from '@nestjs/config';
import { ChatwootWebhookController } from './chatwoot-webhook.controller';
import { ChatwootSyncController } from './chatwoot-sync.controller';
import { ChatwootWebhookService } from './chatwoot-webhook.service';
import { ChatwootSyncService } from './chatwoot-sync.service';
import { ChatwootSyncAllService } from './chatwoot-sync-all.service';
import { ChatwootContactService } from './chatwoot-contact.service';
import { ChatwootConversationService } from './chatwoot-conversation.service';
import { ChatwootMessageService } from './chatwoot-message.service';
import { ChatwootApiService } from './chatwoot-api.service';
import { ChatwootApiQueryService } from './chatwoot-api-query.service';
import { ChatwootSignatureGuard } from './guards/chatwoot-signature.guard';
import { SyncLockService } from './services/sync-lock.service';
import { SyncHistoryService } from './services/sync-history.service';
import { MessageBufferService } from './services/message-buffer.service';
import { MessageBufferProcessor } from './processors/message-buffer.processor';
import { SyncStatusController } from './controllers/sync-status.controller';
import { ConversationsController } from './controllers/conversations.controller';
import { SlaMetricsController } from './controllers/sla-metrics.controller';
import { ChatwootInboxSystemService } from './chatwoot-inbox-system.service';
import { KnowledgeBaseModule } from '../../modules/knowledge-base/knowledge-base.module';

@Module({
  imports: [
    ConfigModule,
    KnowledgeBaseModule,
    BullModule.registerQueue({
      name: 'ai-response',
    }),
    BullModule.registerQueue({
      name: 'message-buffer',
    }),
  ],
  controllers: [
    ChatwootWebhookController,
    ChatwootSyncController,
    SyncStatusController,
    ConversationsController,
    SlaMetricsController,
  ],
  providers: [
    ChatwootWebhookService,
    ChatwootSyncService,
    ChatwootSyncAllService,
    ChatwootContactService,
    ChatwootConversationService,
    ChatwootMessageService,
    ChatwootApiService,
    ChatwootApiQueryService,
    ChatwootSignatureGuard,
    SyncLockService,
    SyncHistoryService,
    ChatwootInboxSystemService,
    MessageBufferService,
    MessageBufferProcessor,
  ],
  exports: [
    ChatwootContactService,
    ChatwootConversationService,
    ChatwootMessageService,
    ChatwootApiService,
    ChatwootApiQueryService,
    SyncLockService,
    SyncHistoryService,
    ChatwootSyncService,
    ChatwootSyncAllService,
    ChatwootInboxSystemService,
  ],
})
export class ChatwootModule {}
