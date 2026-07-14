/**
 * Bulk triage of the `learned` draft backlog (421 rows on prod as of 2026-07-09,
 * mostly noise captured from Chatwoot agent replies before the Zalo-based pairing
 * existed). DRY-RUN by default — prints counts per reject-reason + samples.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/triage-learned-drafts.ts
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/triage-learned-drafts.ts --apply
 *   ... --cutoff=2026-07-08   (pre-pairing cutoff date, default 2026-07-08)
 *
 * Heuristics (first match wins):
 *   low_value_answer / low_value_question — same isLowValue() the capture filter uses
 *   pre_pairing_agent   — captured by the old Chatwoot path (agentName != 'zalo-asm')
 *                         before the relearning-foundation deploy (cutoff)
 *   duplicate_of_indexed — normalized title equals an active indexed KB doc (same org)
 *   dup_within_drafts   — same normalized title as a newer draft (keep newest)
 * Rows matching nothing stay for human review. Rejection sets processingStatus
 * ='rejected' (recoverable) — nothing is deleted.
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { isLowValue, normalizedTitleKey } from '../modules/knowledge-base/utils/low-value.util';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    PrismaModule,
  ],
})
class TriageModule {}

type Reason =
  | 'low_value_answer'
  | 'low_value_question'
  | 'pre_pairing_agent'
  | 'duplicate_of_indexed'
  | 'dup_within_drafts';

async function main() {
  const apply = process.argv.includes('--apply');
  const cutoffArg = process.argv.find((a) => a.startsWith('--cutoff='))?.split('=')[1];
  const cutoff = new Date(cutoffArg || '2026-07-08');
  if (isNaN(cutoff.getTime())) throw new Error(`Bad --cutoff date: ${cutoffArg}`);

  const app = await NestFactory.createApplicationContext(TriageModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);

  const drafts = await prisma.knowledgeBase.findMany({
    where: { sourceType: 'learned', processingStatus: 'draft', isActive: false },
    orderBy: { createdAt: 'desc' }, // newest first → dup_within_drafts keeps the newest
    select: {
      id: true,
      organizationId: true,
      title: true,
      content: true,
      metadata: true,
      createdAt: true,
    },
  });
  console.log(`Loaded ${drafts.length} learned draft(s). Cutoff (pre-pairing) = ${cutoff.toISOString().slice(0, 10)}; mode = ${apply ? 'APPLY' : 'dry-run'}\n`);

  // Normalized titles of indexed active docs, per org.
  const indexed = await prisma.knowledgeBase.findMany({
    where: { processingStatus: 'indexed', isActive: true },
    select: { organizationId: true, title: true },
  });
  const indexedKeys = new Set(indexed.map((d) => `${d.organizationId}:${normalizedTitleKey(d.title)}`));

  const byReason = new Map<Reason, typeof drafts>();
  const seenDraftKeys = new Set<string>();
  let keep = 0;

  for (const d of drafts) {
    const meta = (d.metadata ?? {}) as Record<string, any>;
    const question = String(meta.question ?? d.title ?? '');
    const answer = String(meta.answer ?? d.content ?? '');
    const key = `${d.organizationId}:${normalizedTitleKey(d.title)}`;

    let reason: Reason | null = null;
    if (isLowValue(answer)) reason = 'low_value_answer';
    else if (isLowValue(question)) reason = 'low_value_question';
    else if ((meta.agentName ?? null) !== 'zalo-asm' && d.createdAt < cutoff) reason = 'pre_pairing_agent';
    else if (indexedKeys.has(key)) reason = 'duplicate_of_indexed';
    else if (seenDraftKeys.has(key)) reason = 'dup_within_drafts';

    if (reason) {
      if (!byReason.has(reason)) byReason.set(reason, []);
      byReason.get(reason)!.push(d);
    } else {
      seenDraftKeys.add(key); // only survivors claim a title key (newest wins)
      keep++;
    }
  }

  let totalReject = 0;
  for (const [reason, rows] of byReason) {
    totalReject += rows.length;
    console.log(`## ${reason}: ${rows.length}`);
    for (const r of rows.slice(0, 5)) {
      console.log(`   - [${r.createdAt.toISOString().slice(0, 10)}] ${r.title.slice(0, 80)}`);
    }
    if (rows.length > 5) console.log(`   … +${rows.length - 5} more`);
    console.log();
  }
  console.log(`=> reject ${totalReject}, keep ${keep} for human review.`);

  if (apply && totalReject > 0) {
    for (const [reason, rows] of byReason) {
      const { count } = await prisma.knowledgeBase.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, processingStatus: 'draft' },
        data: { processingStatus: 'rejected', isActive: false },
      });
      console.log(`APPLIED ${reason}: rejected ${count}`);
    }
  } else if (!apply) {
    console.log('\n(dry-run — rerun with --apply to reject)');
  }

  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
