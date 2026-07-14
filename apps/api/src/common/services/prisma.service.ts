import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { ClsService } from 'nestjs-cls';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  // RLS enforcement is opt-in and validated on staging first (see docs/rls-design.md).
  private readonly rlsEnforced = process.env.RLS_ENFORCED === 'true';

  constructor(private cls: ClsService) {
    super({
      log: [
        { level: 'query', emit: 'event' },
        { level: 'error', emit: 'event' },
        { level: 'warn', emit: 'event' },
      ],
    });

    // Log slow queries (> 500ms)
    // @ts-ignore
    this.$on('query', (e: any) => {
      if (e.duration > 500) {
        this.logger.warn(`Slow query detected (${e.duration}ms): ${e.query}`);
      }
    });

    // Log errors
    // @ts-ignore
    this.$on('error', (e: any) => {
      this.logger.error('Prisma error:', e);
    });
  }

  async onModuleInit() {
    await this.$connect();
    this.logger.log('Prisma connected to database');

    // Tenant context for RLS — GATED by RLS_ENFORCED (default off ⇒ no-op = today's behavior).
    // NOTE (Phase 0): this per-statement set_config is a PLACEHOLDER and is NOT transaction-scoped
    // to the following query, so it is only correct under non-pooled/session connections. Phase 1
    // replaces it with a $extends transaction wrapper (createRlsExtension) + runWithOrg for raw
    // queries, and switches the app to a non-superuser role. See docs/rls-design.md.
    if (this.rlsEnforced) {
      this.$use(async (params, next) => {
        const org = this.cls.get<string>('organizationId');
        if (org && UUID_RE.test(org) && params.action !== 'executeRaw' && params.action !== 'queryRaw') {
          await this.$executeRaw`SELECT set_config('app.current_org', ${org}, true)`;
        }
        return next(params);
      });
    }
  }

  /**
   * Run `fn` inside a transaction with the RLS context (`app.current_org`) set to `org`
   * (transaction-local). Use this for RAW queries, which bypass the model-level middleware/
   * extension, so they remain tenant-scoped once RLS is enforced. See docs/rls-design.md §D4.
   */
  async runWithOrg<T>(org: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    if (!UUID_RE.test(org)) {
      throw new Error('runWithOrg: invalid organization id');
    }
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org', ${org}, true)`;
      return fn(tx);
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Prisma disconnected from database');
  }
}
