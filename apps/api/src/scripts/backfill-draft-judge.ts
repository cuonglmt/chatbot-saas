/**
 * Backfill the Phase-B draft judge over the existing `learned` draft backlog: score each
 * pending draft and store metadata.judge so /knowledge-learning can rank the review queue.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/backfill-draft-judge.ts
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/backfill-draft-judge.ts --apply
 *   ... --limit=100
 *
 * DRY-RUN by default (judges + prints verdict distribution + samples, writes NOTHING).
 * `--apply` writes metadata.judge. Never changes processingStatus — this only scores/ranks;
 * auto-drop is a separate gated step. Uses the real LLM chain (needs a working provider).
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { LlmChainService } from '../ai-engine/llm-chain.service';
import { DraftJudgeService } from '../modules/knowledge-base/draft-judge.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }), // PrismaService depends on ClsService (tenant context)
    PrismaModule,
  ],
  providers: [LlmChainService, DraftJudgeService],
})
class BackfillModule {}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const apply = process.argv.includes('--apply');
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : 0;

  const app = await NestFactory.createApplicationContext(BackfillModule, { logger: ['warn', 'error'] });
  const prisma = app.get(PrismaService);
  const judge = app.get(DraftJudgeService);

  const drafts = await prisma.knowledgeBase.findMany({
    where: { sourceType: 'learned', processingStatus: 'draft', isActive: false },
    orderBy: { createdAt: 'desc' },
    ...(limit ? { take: limit } : {}),
    select: { id: true, organizationId: true, title: true, content: true, tags: true, metadata: true },
  });

  console.log(`${apply ? 'APPLY' : 'DRY-RUN'} — ${drafts.length} learned draft(s) to judge\n`);

  // Preload indexed title-keys per org once (duplicate check without a query per draft).
  const dupKeysByOrg = new Map<string, Set<string>>();
  const counts = { keep: 0, review: 0, drop: 0, skipped: 0 };
  const samples: string[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    if (!dupKeysByOrg.has(d.organizationId)) {
      dupKeysByOrg.set(d.organizationId, await judge.loadIndexedTitleKeys(d.organizationId));
    }
    const meta = (d.metadata as any) ?? {};
    const res = await judge.judge(
      {
        organizationId: d.organizationId,
        question: meta.question ?? d.title ?? '',
        answer: meta.answer ?? d.content ?? '',
        system: meta.system ?? (d.tags?.[0] ?? null),
        title: d.title ?? '',
      },
      dupKeysByOrg.get(d.organizationId),
    );

    if (!res) {
      counts.skipped++;
      continue;
    }
    counts[res.verdict]++;
    if (samples.length < 12) {
      samples.push(`  [${res.verdict} ${res.score.toFixed(2)}] ${(d.title ?? '').slice(0, 60)} — ${res.reasons[0] ?? ''}`);
    }
    if (apply) {
      await prisma.knowledgeBase.update({
        where: { id: d.id },
        data: { metadata: { ...meta, judge: res } as any },
      });
    }
    if ((i + 1) % 10 === 0) await delay(200); // gentle on the LLM provider
  }

  console.log('\n=== verdict distribution ===');
  console.log(counts);
  console.log('\n=== samples ===');
  console.log(samples.join('\n'));
  if (!apply) console.log('\n(DRY-RUN — nothing written. Re-run with --apply to store metadata.judge.)');

  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
