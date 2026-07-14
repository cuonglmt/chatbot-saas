import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { CustomerContactService } from './customer-contact.service';
import { PrismaModule } from '../../common/services/prisma.module';
import { AuditLogService } from '../../common/services/audit-log.service';

@Module({
  imports: [PrismaModule],
  controllers: [CustomersController],
  providers: [CustomersService, CustomerContactService, AuditLogService],
  exports: [CustomersService, CustomerContactService],
})
export class CustomersModule {}
