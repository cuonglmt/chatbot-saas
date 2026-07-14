#!/usr/bin/env node
/**
 * Reconcile timeCompleted / slaMet against the CURRENT Jira status (source of truth).
 *
 * A ticket that carries a timeCompleted but is NOT currently in a terminal status is
 * inconsistent — it was either reopened after completion, or the DB status drifted out of
 * sync with Jira (a missed webhook). This fetches each such ticket's live Jira status and:
 *   - Jira NON-terminal  -> the completion is stale (reopened): clear timeCompleted + slaMet,
 *                           and sync the DB status to the real Jira status (unless the ticket
 *                           is on our internal 'escalated' overlay, which we preserve).
 *   - Jira terminal      -> the DB status was stale (missed webhook): set status done/closed,
 *                           keep timeCompleted.
 *
 * Dry-run by default. Pass --apply to write. --key=AM-xxxx for a single ticket.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/resync-completion-status.ts
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/resync-completion-status.ts --apply
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import axios, { AxiosInstance } from 'axios';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { normalizeStatus, isCompletedStatus } from '../integrations/jira/jira-status.util';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
  ],
})
class ResyncModule {}

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const hasFlag = (name: string): boolean => process.argv.includes(`--${name}`);

async function fetchJiraStatus(http: AxiosInstance, key: string): Promise<string | null> {
  const { data } = await http.get(`/issue/${key}`, { params: { fields: 'status' } });
  return data?.fields?.status?.name ?? null;
}

async function main() {
  const apply = hasFlag('apply');
  const onlyKey = arg('key');

  const app = await NestFactory.createApplicationContext(ResyncModule, { logger: false });
  const prisma = app.get(PrismaService);
  const config = app.get(ConfigService);

  const domain = config.get<string>('JIRA_DOMAIN', '');
  const email = config.get<string>('JIRA_EMAIL', '');
  const token = config.get<string>('JIRA_API_TOKEN', '');
  if (!domain || !email || !token) {
    console.error('JIRA_DOMAIN / JIRA_EMAIL / JIRA_API_TOKEN not configured — aborting.');
    await app.close();
    process.exit(1);
  }
  const http = axios.create({
    baseURL: `${domain}/rest/api/3`,
    headers: {
      Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
      Accept: 'application/json',
    },
    timeout: 30000,
  });

  const tickets = await prisma.jiraTicket.findMany({
    where: {
      timeCompleted: { not: null },
      status: { notIn: ['done', 'closed'] },
      ...(onlyKey ? { jiraIssueKey: onlyKey } : {}),
    },
    select: { id: true, jiraIssueKey: true, status: true, timeCompleted: true, slaMet: true },
    orderBy: { timeRaised: 'asc' },
  });

  console.log(
    `${apply ? 'APPLY' : 'DRY-RUN'} — ${tickets.length} ticket(s) have timeCompleted but a non-terminal DB status.`,
  );

  let cleared = 0;
  let statusFixed = 0;
  let ok = 0;
  let errors = 0;

  for (const t of tickets) {
    try {
      const jiraName = await fetchJiraStatus(http, t.jiraIssueKey);
      const jiraStatus = normalizeStatus(jiraName);
      const jiraTerminal = isCompletedStatus(jiraName ?? '');

      if (jiraTerminal) {
        // DB status was stale — Jira really is done/closed. Sync status, keep timeCompleted.
        console.log(`  ${t.jiraIssueKey}: DB=${t.status} -> Jira=${jiraName} (terminal) => set status ${jiraStatus}, KEEP timeCompleted`);
        if (apply) {
          await prisma.jiraTicket.update({ where: { id: t.id }, data: { status: jiraStatus } });
        }
        statusFixed++;
      } else {
        // Reopened / never truly completed: the timeCompleted is stale. Clear it + slaMet.
        // Preserve our internal 'escalated' overlay; otherwise sync status to Jira.
        const nextStatus = t.status === 'escalated' ? 'escalated' : jiraStatus;
        console.log(`  ${t.jiraIssueKey}: DB=${t.status} -> Jira=${jiraName} (open) => CLEAR timeCompleted+slaMet, status ${nextStatus}`);
        if (apply) {
          await prisma.jiraTicket.update({
            where: { id: t.id },
            data: { timeCompleted: null, slaMet: null, status: nextStatus },
          });
        }
        cleared++;
      }
    } catch (err: any) {
      errors++;
      console.warn(`  ${t.jiraIssueKey}: Jira fetch failed — ${err?.response?.status ?? err?.message}`);
    }
  }

  console.log(
    `\nDone. ${apply ? 'Applied' : 'Would'} clear=${cleared}, status-fix=${statusFixed}, ok=${ok}, errors=${errors}.`,
  );
  if (!apply) console.log('Re-run with --apply to persist.');

  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
