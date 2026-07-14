import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../../common/services/prisma.module';
import { ZaloWebhookController } from './zalo-webhook.controller';
import { ZaloChatwootBridgeService } from './zalo-chatwoot-bridge.service';
import { ZaloTokenService } from './zalo-token.service';
import { ZaloGroupMessageStore } from './zalo-group-message-store.service';

@Module({
  imports: [ConfigModule, ScheduleModule, PrismaModule],
  controllers: [ZaloWebhookController],
  providers: [ZaloChatwootBridgeService, ZaloTokenService, ZaloGroupMessageStore],
  exports: [ZaloChatwootBridgeService, ZaloTokenService],
})
export class ZaloModule {}
