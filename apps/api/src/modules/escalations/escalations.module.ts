import { Module } from '@nestjs/common';
import { EscalationsController } from './escalations.controller';
import { EscalationsService } from './escalations.service';
import { AutoEscalationService } from './auto-escalation.service';
import { PrismaModule } from '../../common/services/prisma.module';
import { AuditLogService } from '../../common/services/audit-log.service';

@Module({
  imports: [PrismaModule],
  controllers: [EscalationsController],
  providers: [EscalationsService, AutoEscalationService, AuditLogService],
  exports: [EscalationsService],
})
export class EscalationsModule {}
