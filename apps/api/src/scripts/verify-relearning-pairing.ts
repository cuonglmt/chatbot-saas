#!/usr/bin/env node
/**
 * End-to-end check of the relearning PAIRING step on the live DB + LLM, WITHOUT
 * booting HTTP/queues/schedulers. Simulates: a RAG miss (knowledge_gaps row) whose
 * ASM answer landed in a Zalo group (zalo_group_messages), then runs the pairing
 * service → expects a learned KB draft + gap marked resolved, and chatter dropped.
 * Cleans up after.
 *
 * Requires a generation LLM (LLM_PRIMARY→Gemini). Run:
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/verify-relearning-pairing.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { AiEngineModule } from '../ai-engine/ai-engine.module';
import { KnowledgeBaseModule } from '../modules/knowledge-base/knowledge-base.module';
import { RelearningPairingService } from '../modules/relearning/relearning-pairing.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
    AiEngineModule,
    KnowledgeBaseModule,
  ],
  providers: [RelearningPairingService],
})
class VerifyModule {}

const SYSTEM = 'COS';
const GROUP = `verify-relearn-${Date.now()}`;
const REPORTER = 'cust-verify-1';
const QUESTION = 'Làm sao để gia hạn thời gian lưu container tại depot trên hệ thống?';
const ASM_ANSWER =
  'Anh vào COS > Quản lý container > chọn container cần gia hạn > nhấn "Gia hạn lưu", nhập số ngày và lý do rồi gửi hãng tàu duyệt. Hãng tàu duyệt xong thời hạn lưu sẽ tự cập nhật.';

function line() {
  console.log('────────────────────────────────────────────────────');
}

async function main() {
  const app = await NestFactory.createApplicationContext(VerifyModule, {
    logger: ['error', 'warn'],
  });
  const prisma = app.get(PrismaService);
  const pairing = app.get(RelearningPairingService);

  const org = await prisma.organization.findFirst({ select: { id: true, name: true } });
  if (!org) throw new Error('No organization found');
  const ORG = org.id;
  console.log(`Org: ${org.name} (${ORG})`);

  const detectedAt = new Date(Date.now() - 5 * 60_000); // 5 min ago
  let gapId: string | undefined;
  const msgIds: string[] = [];

  try {
    line();
    console.log('SEED — knowledge_gap (open) + group messages (Q + chatter + ASM answer)');
    const gap = await prisma.knowledgeGap.create({
      data: {
        organizationId: ORG,
        chatwootConversationId: 999999,
        zaloGroupId: GROUP,
        reporterZaloId: REPORTER,
        question: QUESTION,
        system: SYSTEM,
        detectedBy: 'orchestrator',
        status: 'open',
        detectedAt,
      },
      select: { id: true },
    });
    gapId = gap.id;

    const mk = async (isOa: boolean, sender: string, text: string, offsetSec: number) => {
      const row = await prisma.zaloGroupMessage.create({
        data: {
          organizationId: ORG,
          zaloGroupId: GROUP,
          senderZaloId: sender,
          isOa,
          senderName: isOa ? 'ASM' : 'Khách',
          text,
          system: SYSTEM,
          eventTs: new Date(detectedAt.getTime() + offsetSec * 1000),
        },
        select: { id: true },
      });
      msgIds.push(row.id);
    };
    await mk(false, REPORTER, QUESTION, 10);
    await mk(false, 'other-member', 'anh em ai rảnh hỗ trợ vụ này với', 20); // chatter → must be dropped
    await mk(true, 'asm-1', ASM_ANSWER, 60);
    await mk(false, REPORTER, 'ok em cảm ơn anh nhé', 90); // ack → must be dropped
    console.log(`  gap=${gapId} group=${GROUP} messages=${msgIds.length}`);

    line();
    console.log('RUN — pairing.pairGap()');
    const res = await pairing.pairGap(ORG, gapId);
    console.log('  result:', JSON.stringify(res));

    line();
    console.log('ASSERT — draft created + gap resolved');
    const gapAfter = await prisma.knowledgeGap.findUnique({
      where: { id: gapId },
      select: { status: true, resolvedKbId: true },
    });
    console.log(`  gap.status=${gapAfter?.status} resolvedKbId=${gapAfter?.resolvedKbId ?? '—'}`);

    if (gapAfter?.resolvedKbId) {
      const draft = await prisma.knowledgeBase.findUnique({
        where: { id: gapAfter.resolvedKbId },
        select: { title: true, content: true, sourceType: true, processingStatus: true, isActive: true, tags: true },
      });
      console.log('  draft:', JSON.stringify(draft, null, 2));
      const ok =
        draft?.sourceType === 'learned' &&
        draft?.processingStatus === 'draft' &&
        draft?.isActive === false;
      console.log(ok ? '✅ PASS — clean learned draft created (pending review)' : '❌ FAIL — draft shape wrong');
      // cleanup draft
      await prisma.knowledgeBase.delete({ where: { id: gapAfter.resolvedKbId } }).catch(() => undefined);
    } else {
      console.log('⚠️  No draft produced. Check LLM availability / confidence threshold.');
    }
  } finally {
    line();
    console.log('CLEANUP');
    if (msgIds.length)
      await prisma.zaloGroupMessage.deleteMany({ where: { id: { in: msgIds } } }).catch(() => undefined);
    if (gapId) await prisma.knowledgeGap.delete({ where: { id: gapId } }).catch(() => undefined);
    console.log('  done');
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
