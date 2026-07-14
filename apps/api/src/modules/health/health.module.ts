import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/services/prisma.module';
import { HealthDetailController } from './health.controller';

@Module({
  imports: [PrismaModule],
  controllers: [HealthDetailController],
})
export class HealthModule {}
