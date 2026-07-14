import { Module, Global } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { QueueConfigService } from './queue-config.service';
import { AiMessageProcessor } from './processors/ai-message.processor';
import { AiEngineModule } from '../ai-engine/ai-engine.module';
import { ChatwootModule } from '../integrations/chatwoot/chatwoot.module';
import { OrchestratorModule } from '../orchestrator/orchestrator.module';

@Global()
@Module({
  imports: [
    ConfigModule,
    AiEngineModule,
    ChatwootModule,
    OrchestratorModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const queueConfig = new QueueConfigService(configService);
        return queueConfig.getBullOptions();
      },
      inject: [ConfigService],
    }),
    // Register ai-response queue
    BullModule.registerQueue({
      name: 'ai-response',
    }),
  ],
  providers: [QueueConfigService, AiMessageProcessor],
  exports: [BullModule, QueueConfigService],
})
export class QueueModule {}
