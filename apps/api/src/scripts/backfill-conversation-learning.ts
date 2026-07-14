/**
 * DRY-RUN preview for Upgrade_02 relearning expansion (full-conversation learning).
 * Runs ConversationLearningService.extractAndJudge over RESOLVED Chatwoot conversations that
 * have a staff reply, and prints the synthesized Q/A + judge verdicts. Writes NOTHING (pure
 * quality preview — decide capture wiring after reviewing output).
 *
 *   TS_NODE_TRANSPILE_ONLY=1 npx ts-node -r tsconfig-paths/register \
 *     apps/api/src/scripts/backfill-conversation-learning.ts --limit=25
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { LlmChainService } from '../ai-engine/llm-chain.service';
import { DraftJudgeService } from '../modules/knowledge-base/draft-judge.service';
import { ConversationLearningService } from '../modules/relearning/conversation-learning.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
  ],
  providers: [LlmChainService, DraftJudgeService, ConversationLearningService],
})
class ConvLearnModule {}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : 25;

  const app = await NestFactory.createApplicationContext(ConvLearnModule, { logger: ['warn', 'error'] });
  const prisma = app.get(PrismaService);
  const svc = app.get(ConversationLearningService);

  // Resolved conversations that have a real staff reply.
  const cands: Array<{ id: string; organizationId: string }> = await prisma.$queryRawUnsafe(
    `SELECT DISTINCT c.id, c.organization_id AS "organizationId"
     FROM chatwoot_conversations c
     JOIN chatwoot_messages m ON m.conversation_id = c.id
     WHERE c.status = 'resolved' AND m.message_type = 'outgoing' AND m.sender_type = 'user'
     ORDER BY c.id LIMIT ${Math.max(1, limit)}`,
  );

  console.log(`DRY-RUN — ${cands.length} resolved conversation(s) có staff reply\n`);

  const dupByOrg = new Map<string, Set<string>>();
  const judge = app.get(DraftJudgeService);
  const tally = { convs: cands.length, convYield: 0, pairs: 0, keep: 0, review: 0, drop: 0, gateReject: 0 };
  const samples: string[] = [];

  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    if (!dupByOrg.has(c.organizationId)) dupByOrg.set(c.organizationId, await judge.loadIndexedTitleKeys(c.organizationId));
    const r = await svc.extractAndJudge(c.organizationId, c.id, dupByOrg.get(c.organizationId));
    if (!r) continue;
    let yielded = false;
    for (const p of r.pairs) {
      tally.pairs++;
      if (!p.judge) tally.gateReject++;
      else tally[p.judge.verdict]++;
      if (p.wouldCapture) {
        yielded = true;
        if (samples.length < 15) {
          samples.push(
            `  [WOULD-CAPTURE ${p.judge?.verdict} ${p.judge?.score?.toFixed(2)}] Q: ${p.question.slice(0, 80)}\n      A: ${p.answer.slice(0, 180)}`,
          );
        }
      }
    }
    if (yielded) tally.convYield++;
    if ((i + 1) % 5 === 0) await delay(300);
  }

  console.log('=== tally ===');
  console.log(tally);
  console.log('\n=== samples (WOULD-CAPTURE — cặp Q/A tổng hợp sẽ được học) ===');
  console.log(samples.join('\n\n') || '(none)');
  console.log('\n(DRY-RUN — không ghi gì.)');
  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
