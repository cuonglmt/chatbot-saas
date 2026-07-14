#!/usr/bin/env node
/**
 * Backfill JiraTicket.slaMet (historical SLA outcome) for EXISTING completed tickets.
 *
 * slaMet is stamped going forward by the Jira webhook when a ticket first reaches a terminal
 * status. Tickets completed BEFORE that logic shipped have slaMet=null → they are invisible to
 * compliance analytics (which now count only scored tickets). This computes the outcome from the
 * already-stored milestones using the SAME math as the live engine (SlaRiskService.wasSlaMet:
 * business-hours-aware, minus paused time) and fills only NULL slaMet on tickets that HAVE a
 * timeCompleted.
 *
 * Dry-run by default (prints what it WOULD change). Pass --apply to write.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/backfill-sla-met.ts
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/backfill-sla-met.ts --apply
 *   ... --org=<organizationId>   # limit to one org
 *   ... --limit=100              # cap how many tickets are processed
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { SlaRiskService, ResolvedSlaPolicy } from '../modules/sla-risk/sla-risk.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
  ],
})
class BackfillModule {}

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const hasFlag = (name: string): boolean => process.argv.includes(`--${name}`);

async function main() {
  const apply = hasFlag('apply');
  const onlyOrg = arg('org');
  const limit = arg('limit') ? parseInt(arg('limit')!, 10) : undefined;

  const app = await NestFactory.createApplicationContext(BackfillModule, { logger: false });
  const prisma = app.get(PrismaService);
  // SlaRiskService only needs Prisma — instantiate directly to avoid pulling the cron/notification graph.
  const slaRisk = new SlaRiskService(prisma);

  const tickets = await prisma.jiraTicket.findMany({
    where: {
      slaMet: null,
      timeCompleted: { not: null },
      ...(onlyOrg ? { organizationId: onlyOrg } : {}),
    },
    select: {
      id: true,
      jiraIssueKey: true,
      organizationId: true,
      priority: true,
      timeRaised: true,
      timeCompleted: true,
      totalPausedMinutes: true,
    },
    orderBy: { timeRaised: 'asc' },
    take: limit,
  });

  console.log(
    `${apply ? 'APPLY' : 'DRY-RUN'} — ${tickets.length} completed ticket(s) with slaMet=null to score.`,
  );

  // Cache the resolved policy per org (loadPolicy caches internally too, but this avoids re-awaits).
  const policyByOrg = new Map<string, ResolvedSlaPolicy>();
  let met = 0;
  let breached = 0;
  let errors = 0;

  for (const t of tickets) {
    try {
      let policy = policyByOrg.get(t.organizationId);
      if (!policy) {
        policy = await slaRisk.loadPolicy(t.organizationId);
        policyByOrg.set(t.organizationId, policy);
      }
      const outcome = slaRisk.wasSlaMet(t, t.timeCompleted!, policy);
      if (outcome) met++;
      else breached++;

      console.log(`  ${t.jiraIssueKey}: slaMet=${outcome}`);
      if (apply) {
        await prisma.jiraTicket.update({ where: { id: t.id }, data: { slaMet: outcome } });
      }
    } catch (err: any) {
      errors++;
      console.warn(`  ${t.jiraIssueKey}: failed — ${err?.message}`);
    }
  }

  console.log(
    `\nDone. ${apply ? 'Wrote' : 'Would write'} slaMet for ${met + breached} ticket(s) ` +
      `(met=${met}, breached=${breached}). Errors ${errors}.`,
  );
  if (!apply) console.log('Re-run with --apply to persist.');

  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
