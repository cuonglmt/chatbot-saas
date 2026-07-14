import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/services/prisma.module';
import { AsmWorkloadController } from './asm-workload.controller';
import { AsmWorkloadService } from './asm-workload.service';
import { AsmWorkloadSlaService } from './asm-workload-sla.service';

@Module({
  imports: [PrismaModule],
  controllers: [AsmWorkloadController],
  providers: [AsmWorkloadService, AsmWorkloadSlaService],
  exports: [AsmWorkloadService, AsmWorkloadSlaService],
})
export class AsmWorkloadModule {}
