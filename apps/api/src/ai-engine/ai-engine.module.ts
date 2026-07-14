import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MockAiService } from './mock-ai.service';
import { LlmChainService } from './llm-chain.service';
import { ConversationAnalyzerService } from './conversation-analyzer.service';
import { ChatService } from './chat.service';
import { ChatController } from './chat.controller';
import { RagModule } from '../modules/rag/rag.module';
import { PrismaModule } from '../common/services/prisma.module';
import { ChatwootModule } from '../integrations/chatwoot/chatwoot.module';

@Module({
  imports: [ConfigModule, RagModule, PrismaModule, ChatwootModule],
  controllers: [ChatController],
  providers: [MockAiService, LlmChainService, ConversationAnalyzerService, ChatService],
  exports: [MockAiService, LlmChainService, ConversationAnalyzerService, ChatService],
})
export class AiEngineModule {}
