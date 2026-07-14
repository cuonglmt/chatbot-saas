import { Module } from '@nestjs/common';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import { PrismaModule } from '../../common/services/prisma.module';
import { AuditLogService } from '../../common/services/audit-log.service';

@Module({
  imports: [PrismaModule],
  controllers: [DepartmentsController],
  providers: [DepartmentsService, AuditLogService],
  exports: [DepartmentsService],
})
export class DepartmentsModule {}
