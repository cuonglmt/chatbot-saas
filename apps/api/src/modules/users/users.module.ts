import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { UserPasswordService } from './user-password.service';
import { UserValidationService } from './user-validation.service';
import { PrismaModule } from '../../common/services/prisma.module';
import { AuditLogService } from '../../common/services/audit-log.service';

@Module({
  imports: [PrismaModule],
  controllers: [UsersController],
  providers: [UsersService, UserPasswordService, UserValidationService, AuditLogService],
  exports: [UsersService, UserPasswordService],
})
export class UsersModule {}
