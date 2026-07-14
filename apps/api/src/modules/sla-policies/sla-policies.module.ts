import { Module } from '@nestjs/common';
import { SlaPoliciesController } from './sla-policies.controller';
import { SlaPoliciesService } from './sla-policies.service';
import { PrismaModule } from '../../common/services/prisma.module';
import { SlaRiskModule } from '../sla-risk/sla-risk.module';

@Module({
  imports: [PrismaModule, SlaRiskModule],
  controllers: [SlaPoliciesController],
  providers: [SlaPoliciesService],
  exports: [SlaPoliciesService],
})
export class SlaPoliciesModule {}
