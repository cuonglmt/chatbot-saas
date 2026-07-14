#!/usr/bin/env node
/**
 * End-to-end check of the KB learning loop on the live DB + embedding provider,
 * WITHOUT booting HTTP/queues/schedulers. Simulates: an out-of-doc question is
 * answered by an agent → capture (draft) → confirm RAG can't see it yet → approve
 * (index) → confirm RAG now retrieves it (exact + paraphrase). Cleans up after.
 *
 * Run on prod:  npx ts-node apps/api/src/scripts/verify-learning-loop.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { RagModule } from '../modules/rag/rag.module';
import { VectorSearchService } from '../modules/rag/services/vector-search.service';
import { KnowledgeBaseModule } from '../modules/knowledge-base/knowledge-base.module';
import { KnowledgeLearningService } from '../modules/knowledge-base/knowledge-learning.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
    RagModule,
    KnowledgeBaseModule,
  ],
})
class VerifyModule {}

const SYSTEM = 'COS';
const QUESTION = 'Làm sao để gia hạn thời gian lưu container tại depot trên hệ thống?';
const ANSWER =
  'Để gia hạn thời gian lưu container tại depot: vào COS > Quản lý container > chọn container cần gia hạn > nhấn "Gia hạn lưu", nhập số ngày gia hạn và lý do, sau đó gửi yêu cầu duyệt cho hãng tàu. Sau khi hãng tàu duyệt, thời hạn lưu sẽ được cập nhật.';
const PARAPHRASE = 'cách extend thêm ngày lưu cont ở bãi depot';

function line() {
  console.log('────────────────────────────────────────────────────');
}

async function main() {
  const app = await NestFactory.createApplicationContext(VerifyModule, {
    logger: ['error', 'warn'],
  });
  const learning = app.get(KnowledgeLearningService);
  const vector = app.get(VectorSearchService);
  const prisma = app.get(PrismaService);

  const org = await prisma.organization.findFirst({ select: { id: true, name: true } });
  if (!org) throw new Error('No organization found');
  const ORG = org.id;
  console.log(`Org: ${org.name} (${ORG})`);
  let createdId: string | undefined;

  try {
    line();
    console.log('STEP 1 — capture (agent answered an escalated question)');
    const cap = await learning.capture({
      organizationId: ORG,
      system: SYSTEM,
      question: QUESTION,
      answer: ANSWER,
      chatwootConversationId: 999999,
      conversationDbId: null,
      agentName: 'Sim ASM',
    });
    createdId = cap.id;
    console.log('  capture result:', cap);

    const pending = await learning.listPending(ORG, 100);
    const draft = pending.items.find((d) => d.id === cap.id);
    console.log('  draft in pending list:', !!draft);
    console.log('  draft.title === question:', draft?.title === QUESTION);
    console.log('  draft.content === answer:', draft?.content === ANSWER);
    console.log('  draft.tags:', JSON.stringify(draft?.tags), '(expect ["COS","learned"])');

    const rawDraft = await prisma.knowledgeBase.findUnique({
      where: { id: cap.id! },
      select: { sourceType: true, processingStatus: true, isActive: true },
    });
    console.log('  draft state:', JSON.stringify(rawDraft), '(expect learned/draft/false)');

    line();
    console.log('STEP 2 — RAG retrieval BEFORE approve (must NOT find the draft)');
    const before = await vector.searchByText(ORG, QUESTION, {
      system: SYSTEM as any,
      topK: 3,
      minSimilarity: 0.3,
    });
    const beforeHit = before.results.find((r) => r.knowledgeBaseId === cap.id);
    console.log('  results:', before.results.length, '| topSim:', before.results[0]?.similarity?.toFixed(3) ?? 'n/a');
    console.log('  draft retrievable BEFORE approve:', !!beforeHit, '(expect false)');

    line();
    console.log('STEP 3 — approve (chunk + embed → indexed + active)');
    const appr = await learning.approve(ORG, cap.id!, {});
    console.log('  approve result:', appr);
    const afterKb = await prisma.knowledgeBase.findUnique({
      where: { id: cap.id! },
      select: { processingStatus: true, isActive: true, _count: { select: { chunks: true } } },
    });
    console.log('  KB after approve:', JSON.stringify(afterKb), '(expect indexed/true, chunks>0)');

    line();
    console.log('STEP 4 — RAG retrieval AFTER approve (exact question)');
    const after = await vector.searchByText(ORG, QUESTION, {
      system: SYSTEM as any,
      topK: 3,
      minSimilarity: 0.3,
    });
    const hit = after.results.find((r) => r.knowledgeBaseId === cap.id);
    console.log('  topSim:', after.results[0]?.similarity?.toFixed(3) ?? 'n/a');
    console.log('  learned entry retrieved:', !!hit, '| sim:', hit?.similarity?.toFixed(3) ?? 'n/a');
    console.log('  content snippet:', after.results[0]?.content?.slice(0, 100));

    line();
    console.log('STEP 5 — RAG retrieval with a PARAPHRASE (semantic, not exact words)');
    const para = await vector.searchByText(ORG, PARAPHRASE, {
      system: SYSTEM as any,
      topK: 3,
      minSimilarity: 0.3,
    });
    const paraHit = para.results.find((r) => r.knowledgeBaseId === cap.id);
    console.log('  query:', PARAPHRASE);
    console.log('  topSim:', para.results[0]?.similarity?.toFixed(3) ?? 'n/a');
    console.log('  learned entry retrieved by paraphrase:', !!paraHit, '| sim:', paraHit?.similarity?.toFixed(3) ?? 'n/a');

    line();
    const pass =
      draft?.title === QUESTION &&
      rawDraft?.processingStatus === 'draft' &&
      rawDraft?.isActive === false &&
      !beforeHit &&
      afterKb?.processingStatus === 'indexed' &&
      afterKb?.isActive === true &&
      (afterKb?._count?.chunks ?? 0) > 0 &&
      !!hit;
    console.log(pass ? '✅ OVERALL: PASS' : '❌ OVERALL: CHECK FAILURES ABOVE');
  } finally {
    // Cleanup: remove the test entry + its chunks so prod KB stays clean.
    if (createdId) {
      await prisma.knowledgeChunk.deleteMany({ where: { knowledgeBaseId: createdId } });
      await prisma.knowledgeBase.delete({ where: { id: createdId } });
      console.log('Cleanup: deleted test KB entry', createdId);
    }
    await app.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exit(1);
  });
