import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ZaloGroupContextService } from './zalo-group-context.service';

/**
 * Global so both the Zalo webhook (writer) and the orchestrator (reader) can share the single
 * Redis-backed group-context buffer without import cycles. Only depends on ConfigService.
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [ZaloGroupContextService],
  exports: [ZaloGroupContextService],
})
export class ZaloGroupContextModule {}
