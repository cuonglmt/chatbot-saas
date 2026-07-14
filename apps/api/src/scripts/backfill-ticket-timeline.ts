#!/usr/bin/env node
/**
 * Backfill timeResponse / timeCompleted for EXISTING Jira tickets from their Jira changelog.
 *
 * The webhook only stamps these going forward, so tickets created/closed before the webhook was
 * live (e.g. AM-10068) have null timeline → SLA unmeasurable. This reads each ticket's full Jira
 * changelog and derives, using the SAME rules as jira-webhook.service:
 *   - timeResponse  = time of the FIRST status transition to a non-initial status
 *   - timeCompleted = time of the FIRST status transition into a completed status
 * Only NULL fields are filled (never overwrites existing values).
 *
 * Dry-run by default (prints what it WOULD change). Pass --apply to write.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/backfill-ticket-timeline.ts
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/backfill-ticket-timeline.ts --apply
 *   ... --key=AM-10068          # single ticket
 *   ... --limit=50              # cap how many tickets are processed
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import axios, { AxiosInstance } from 'axios';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { isInitialStatus, isCompletedStatus } from '../integrations/jira/jira-status.util';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
  ],
})
class BackfillModule {}

interface ChangelogItem {
  field: string;
  fromString: string | null;
  toString: string | null;
}
interface ChangelogEntry {
  created: string;
  items: ChangelogItem[];
}

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const hasFlag = (name: string): boolean => process.argv.includes(`--${name}`);

/** Fetch the FULL changelog (paginated), oldest-first. */
async function fetchChangelog(http: AxiosInstance, key: string): Promise<ChangelogEntry[]> {
  const out: ChangelogEntry[] = [];
  let startAt = 0;
  const maxResults = 100;
  for (;;) {
    const { data } = await http.get(`/issue/${key}/changelog`, {
      params: { startAt, maxResults },
    });
    const values: ChangelogEntry[] = data.values ?? [];
    out.push(...values);
    if (data.isLast || values.length === 0 || out.length >= (data.total ?? out.length)) break;
    startAt += values.length;
  }
  // Ensure chronological order.
  return out.sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
}

async function main() {
  const apply = hasFlag('apply');
  const onlyKey = arg('key');
  const limit = arg('limit') ? parseInt(arg('limit')!, 10) : undefined;

  const app = await NestFactory.createApplicationContext(BackfillModule, { logger: false });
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
      jiraIssueKey: onlyKey ? onlyKey : undefined,
      // Only tickets missing at least one timeline field.
      ...(onlyKey ? {} : { OR: [{ timeResponse: null }, { timeCompleted: null }] }),
    },
    select: { id: true, jiraIssueKey: true, status: true, timeResponse: true, timeCompleted: true },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  console.log(
    `${apply ? 'APPLY' : 'DRY-RUN'} — ${tickets.length} ticket(s) to inspect. ` +
      `Status matching via canonical jira-status.util (initial=to_do, completed=done/closed; ` +
      `handles real AM names To Do/In Progress/Close/Done/…).`,
  );

  let filledResp = 0;
  let filledComp = 0;
  let skipped = 0;
  let errors = 0;

  for (const t of tickets) {
    try {
      const log = await fetchChangelog(http, t.jiraIssueKey);
      let respAt: Date | null = null;
      let compAt: Date | null = null;
      for (const entry of log) {
        const statusItem = entry.items.find((i) => i.field === 'status');
        if (!statusItem) continue;
        const to = (statusItem.toString ?? '').trim();
        if (!to) continue;
        // Canonical matching (normalizeStatus folds real AM names): first move off To Do =
        // received; first move into Done/Close = completed.
        if (!respAt && !isInitialStatus(to)) respAt = new Date(entry.created);
        if (!compAt && isCompletedStatus(to)) compAt = new Date(entry.created);
      }

      const data: { timeResponse?: Date; timeCompleted?: Date } = {};
      if (!t.timeResponse && respAt) data.timeResponse = respAt;
      if (!t.timeCompleted && compAt) data.timeCompleted = compAt;

      if (!data.timeResponse && !data.timeCompleted) {
        skipped++;
        continue;
      }

      console.log(
        `  ${t.jiraIssueKey}: ` +
          (data.timeResponse ? `timeResponse=${data.timeResponse.toISOString()} ` : '') +
          (data.timeCompleted ? `timeCompleted=${data.timeCompleted.toISOString()}` : ''),
      );

      if (apply) {
        await prisma.jiraTicket.update({ where: { id: t.id }, data });
      }
      if (data.timeResponse) filledResp++;
      if (data.timeCompleted) filledComp++;
    } catch (err: any) {
      errors++;
      console.warn(`  ${t.jiraIssueKey}: changelog fetch/update failed — ${err?.message}`);
    }
  }

  console.log(
    `\nDone. ${apply ? 'Wrote' : 'Would write'} timeResponse for ${filledResp}, ` +
      `timeCompleted for ${filledComp}. Skipped ${skipped} (nothing to fill). Errors ${errors}.`,
  );
  if (!apply) console.log('Re-run with --apply to persist.');

  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
