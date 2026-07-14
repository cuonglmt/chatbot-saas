import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DashboardController } from './controllers/dashboard.controller';
import { DashboardMetricsService } from './services/dashboard-metrics.service';
import { AdminAuthGuard } from './guards/admin-auth.guard';

// Import dependencies from other modules
import { ChatwootModule } from '@/integrations/chatwoot/chatwoot.module';
import { MonitoringModule } from '@/monitoring/monitoring.module';

@Module({
  imports: [ConfigModule, ChatwootModule, MonitoringModule],
  controllers: [DashboardController],
  providers: [DashboardMetricsService, AdminAuthGuard],
  exports: [DashboardMetricsService],
})
export class AdminModule {}
