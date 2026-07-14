import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/services/prisma.module';
import { GroupRoutingController } from './group-routing.controller';
import { GroupRoutingService } from './group-routing.service';

@Module({
  imports: [PrismaModule],
  controllers: [GroupRoutingController],
  providers: [GroupRoutingService],
  exports: [GroupRoutingService],
})
export class GroupRoutingModule {}
