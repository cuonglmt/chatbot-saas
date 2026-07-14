import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ClsModule } from 'nestjs-cls';
import { ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { BullModule } from '@nestjs/bull';
import { APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller';
import { TenantContextMiddleware } from './common/middleware/tenant-context.middleware';
import { PrismaModule } from './common/services/prisma.module';
import { ChatwootModule } from './integrations/chatwoot/chatwoot.module';
import { JiraModule } from './integrations/jira/jira.module';
import { QueueModule } from './queue/queue.module';
import { BullBoardModule } from './monitoring/bull-board.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { SlaPoliciesModule } from './modules/sla-policies/sla-policies.module';
import { GroupRoutingModule } from './modules/group-routing/group-routing.module';
import { DepartmentsModule } from './modules/departments/departments.module';
import { CustomersModule } from './modules/customers/customers.module';
import { KnowledgeBaseModule } from './modules/knowledge-base/knowledge-base.module';
import { RagModule } from './modules/rag/rag.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { SlaRiskModule } from './modules/sla-risk/sla-risk.module';
import { EscalationsModule } from './modules/escalations/escalations.module';
import { AsmWorkloadModule } from './modules/asm-workload/asm-workload.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { HealthModule } from './modules/health/health.module';
import { AiEngineModule } from './ai-engine/ai-engine.module';
import { ZaloModule } from './integrations/zalo/zalo.module';
import { ZaloGroupContextModule } from './integrations/zalo/zalo-group-context.module';
import { ProblemsModule } from './modules/problems/problems.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrchestratorModule } from './orchestrator/orchestrator.module';
import { RelearningModule } from './modules/relearning/relearning.module';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from './modules/auth/guards/roles.guard';
import { ThrottlerGuard } from '@nestjs/throttler';

@Module({
  imports: [
    // Global environment configuration
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      cache: true,
    }),

    // Async context for multi-tenancy (stores org_id, user_id per request)
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        generateId: true,
        idGenerator: (req) => req.headers['x-request-id'] || crypto.randomUUID(),
      },
    }),

    // Rate limiting (prevents abuse)
    ThrottlerModule.forRoot([
      {
        ttl: parseInt(process.env.RATE_LIMIT_TTL || '60', 10) * 1000,
        limit: parseInt(process.env.RATE_LIMIT_MAX || '100', 10),
      },
    ]),

    // Task scheduling (for SLA checks, cleanup jobs)
    ScheduleModule.forRoot(),

    // JWT verification for the tenant-context middleware (verifies the access token's
    // signature before trusting its org claim — see TenantContextMiddleware).
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ secret: config.get('JWT_SECRET') }),
    }),

    // Feature modules
    PrismaModule,
    QueueModule,
    ChatwootModule,
    JiraModule,
    BullBoardModule,
    MonitoringModule,
    AdminModule,
    AuthModule,
    UsersModule,
    SlaPoliciesModule,
    GroupRoutingModule,
    DepartmentsModule,
    CustomersModule,
    KnowledgeBaseModule,
    RagModule,
    SchedulerModule,
    SlaRiskModule,
    EscalationsModule,
    AsmWorkloadModule,
    AnalyticsModule,
    HealthModule,
    AiEngineModule,
    ZaloGroupContextModule,
    ZaloModule,
    ProblemsModule,
    NotificationsModule,
    OrchestratorModule,
    RelearningModule,
  ],
  controllers: [AppController],
  providers: [
    TenantContextMiddleware,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard, // Apply JWT guard globally (runs first → sets req.user)
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard, // Enforce @Roles() globally (no-op when no @Roles metadata)
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard, // Apply rate limiting globally
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Apply tenant context middleware to all routes
    // This MUST run before any database queries
    consumer.apply(TenantContextMiddleware).forRoutes('*');
  }
}
