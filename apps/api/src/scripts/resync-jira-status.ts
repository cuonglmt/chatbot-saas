#!/usr/bin/env node
/**
 * Reconcile every NON-terminal DB ticket against its live Jira status, so the breach /
 * compliance numbers reflect reality (many tickets sit in DB status 'escalated'/'to_do' while
 * Jira has already moved them to Done/Close — a missed webhook transition).
 *
 * Per ticket (status NOT IN done/closed):
 *   - fetch Jira status + changelog in one call (?expand=changelog)
 *   - Jira TERMINAL (Done/Close): set DB status done/closed; if timeResponse/timeCompleted are
 *     null, derive them from the changelog (first move off To Do / first move into Done|Close);
 *     stamp slaMet (SlaRiskService.wasSlaMet) if still null.
 *   - Jira OPEN: leave the row untouched (preserves our internal 'escalated' overlay).
 * Never overwrites an existing milestone. One retry on transient 5xx.
 *
 * Dry-run by default. --apply to write. --limit=N to cap.
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import axios, { AxiosInstance } from 'axios';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { SlaRiskService, ResolvedSlaPolicy } from '../modules/sla-risk/sla-risk.service';
import { normalizeStatus, isCompletedStatus, isInitialStatus } from '../integrations/jira/jira-status.util';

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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface History {
  created: string;
  items: Array<{ field: string; toString: string | null }>;
}

async function fetchIssue(http: AxiosInstance, key: string): Promise<{ status: string | null; histories: History[] }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data } = await http.get(`/issue/${key}`, {
        params: { fields: 'status', expand: 'changelog' },
      });
      return { status: data?.fields?.status?.name ?? null, histories: data?.changelog?.histories ?? [] };
    } catch (err: any) {
      const s = err?.response?.status;
      if (attempt === 0 && (s === 429 || (s >= 500 && s <= 599))) {
        await sleep(1500);
        continue;
      }
      throw err;
    }
  }
  return { status: null, histories: [] };
}

/** Derive first-off-initial (response) + first-into-terminal (completed) times from changelog. */
function deriveMilestones(histories: History[]): { respAt: Date | null; compAt: Date | null } {
  const sorted = [...histories].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  let respAt: Date | null = null;
  let compAt: Date | null = null;
  for (const h of sorted) {
    const st = h.items.find((i) => i.field === 'status');
    const to = (st?.toString ?? '').trim();
    if (!to) continue;
    if (!respAt && !isInitialStatus(to)) respAt = new Date(h.created);
    if (!compAt && isCompletedStatus(to)) compAt = new Date(h.created);
  }
  return { respAt, compAt };
}

async function main() {
  const apply = hasFlag('apply');
  const limit = arg('limit') ? parseInt(arg('limit')!, 10) : undefined;

  const app = await NestFactory.createApplicationContext(ResyncModule, { logger: false });
  const prisma = app.get(PrismaService);
  const config = app.get(ConfigService);
  const slaRisk = new SlaRiskService(prisma);

  const domain = config.get<string>('JIRA_DOMAIN', '');
  const email = config.get<string>('JIRA_EMAIL', '');
  const token = config.get<string>('JIRA_API_TOKEN', '');
  if (!domain || !email || !token) {
    console.error('JIRA creds not configured — aborting.');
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
    where: { status: { notIn: ['done', 'closed'] } },
    select: {
      id: true, jiraIssueKey: true, organizationId: true, status: true, priority: true,
      timeRaised: true, timeResponse: true, timeCompleted: true, slaMet: true, totalPausedMinutes: true,
    },
    orderBy: { timeRaised: 'asc' },
    take: limit,
  });

  console.log(`${apply ? 'APPLY' : 'DRY-RUN'} — reconciling ${tickets.length} non-terminal ticket(s) vs Jira.`);

  const policyByOrg = new Map<string, ResolvedSlaPolicy>();
  let closed = 0, stillOpen = 0, errors = 0;

  for (const t of tickets) {
    try {
      const { status: jiraName, histories } = await fetchIssue(http, t.jiraIssueKey);
      if (!isCompletedStatus(jiraName ?? '')) {
        stillOpen++;
        continue;
      }
      // Jira says done/closed — reconcile.
      const data: any = { status: normalizeStatus(jiraName) };
      const { respAt, compAt } = deriveMilestones(histories);
      const completedAt = t.timeCompleted ?? compAt ?? new Date();
      if (!t.timeResponse && respAt) data.timeResponse = respAt;
      if (!t.timeCompleted) data.timeCompleted = completedAt;
      if (t.slaMet === null) {
        let policy = policyByOrg.get(t.organizationId);
        if (!policy) {
          policy = await slaRisk.loadPolicy(t.organizationId);
          policyByOrg.set(t.organizationId, policy);
        }
        data.slaMet = slaRisk.wasSlaMet({ ...t, timeCompleted: completedAt } as any, completedAt, policy);
      }
      console.log(
        `  ${t.jiraIssueKey}: ${t.status} -> ${data.status}` +
          (data.timeCompleted ? ` +timeCompleted` : '') +
          (data.slaMet !== undefined ? ` slaMet=${data.slaMet}` : ''),
      );
      if (apply) await prisma.jiraTicket.update({ where: { id: t.id }, data });
      closed++;
    } catch (err: any) {
      errors++;
      console.warn(`  ${t.jiraIssueKey}: Jira fetch failed — ${err?.response?.status ?? err?.message}`);
    }
  }

  console.log(`\nDone. ${apply ? 'Closed' : 'Would close'}=${closed}, still-open=${stillOpen}, errors=${errors}.`);
  if (!apply) console.log('Re-run with --apply to persist.');

  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
