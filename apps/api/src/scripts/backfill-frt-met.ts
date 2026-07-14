#!/usr/bin/env node
/**
 * Backfill JiraTicket.frtMet / frtDeadline (historical FRT — response-time — outcome).
 *
 * frtMet is stamped going forward at creation (auto-reply), by the Jira webhook when the
 * response milestone lands, and by the nightly reconciler. Tickets from BEFORE that logic
 * shipped have frtMet=null. This scores them from the stored milestones with the SAME math
 * as the live engine (SlaRiskService.computeFrtDeadline / wasFrtMet — in/after-hours FRT,
 * "next business day", clock mode):
 *   - timeResponse present  → frtMet = responded within the computed deadline
 *   - completed, no response → frtMet = false (missed outright)
 *   - still open, no response → left untouched (live FRT clock, breach-updater's job)
 *
 * Dry-run by default. Pass --apply to write.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/backfill-frt-met.ts
 *   ... --apply --org=<organizationId> --limit=100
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
  const slaRisk = new SlaRiskService(prisma);

  // Scoreable = FRT outcome is decidable: responded, OR completed without a response.
  const tickets = await prisma.jiraTicket.findMany({
    where: {
      frtMet: null,
      OR: [{ timeResponse: { not: null } }, { timeCompleted: { not: null } }],
      ...(onlyOrg ? { organizationId: onlyOrg } : {}),
    },
    select: {
      id: true,
      jiraIssueKey: true,
      organizationId: true,
      priority: true,
      timeRaised: true,
      timeResponse: true,
      timeCompleted: true,
      frtDeadline: true,
      totalPausedMinutes: true,
    },
    orderBy: { timeRaised: 'asc' },
    take: limit,
  });

  console.log(
    `${apply ? 'APPLY' : 'DRY-RUN'} — ${tickets.length} ticket(s) with frtMet=null to score.`,
  );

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
      const deadline = t.frtDeadline ?? slaRisk.computeFrtDeadline(t, policy);
      // wasFrtMet applies the pause credit (deadline + totalPausedMinutes) — same math as live.
      const outcome = t.timeResponse ? slaRisk.wasFrtMet(t, t.timeResponse, policy) : false;
      if (outcome) met++;
      else breached++;

      console.log(
        `  ${t.jiraIssueKey}: frtMet=${outcome} (deadline=${deadline.toISOString()}, ` +
          `responded=${t.timeResponse?.toISOString() ?? 'never'})`,
      );
      if (apply) {
        await prisma.jiraTicket.update({
          where: { id: t.id },
          data: {
            frtMet: outcome,
            frtRisk: t.timeResponse ? 'responded' : 'breached',
            ...(t.frtDeadline ? {} : { frtDeadline: deadline }),
          },
        });
      }
    } catch (err: any) {
      errors++;
      console.warn(`  ${t.jiraIssueKey}: failed — ${err?.message}`);
    }
  }

  console.log(
    `\nDone. ${apply ? 'Wrote' : 'Would write'} frtMet for ${met + breached} ticket(s) ` +
      `(met=${met}, missed=${breached}). Errors ${errors}.`,
  );
  if (!apply) console.log('Re-run with --apply to persist.');

  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
