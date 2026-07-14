#!/usr/bin/env node
/**
 * Diagnose WHY some in-KB how-to questions get no_match: for each query show the
 * top retrieved chunks (similarity + which KB doc + snippet), and check whether the
 * KB even contains documents on that topic (keyword scan). Distinguishes
 * retrieval-miss vs KB-not-covered vs LLM-judge-too-strict.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/diag-recall.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { RagModule } from '../modules/rag/rag.module';
import { VectorSearchService } from '../modules/rag/services/vector-search.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
    RagModule,
  ],
})
class DiagModule {}

const QUERIES: Array<{ id: string; system: any; q: string; kw: string[] }> = [
  { id: 'KB-02 no_match', system: 'COS', q: 'mình muốn lấy cont rỗng ra khỏi depot thì thao tác sao', kw: ['rỗng', 'depot', 'lấy cont', 'pickup', 'MT'] },
  { id: 'KB-04 no_match', system: 'SWM', q: 'hướng dẫn quy trình nhập kho putaway trên WMS', kw: ['putaway', 'nhập kho', 'cất hàng', 'lên kệ'] },
  { id: 'KB-01 HIGH   ', system: 'COS', q: 'quy trình tạo lệnh giao trả container rỗng trên COS', kw: ['trả rỗng', 'trả container', 'return', 'MT Move'] },
  { id: 'KB-03 HIGH   ', system: 'STM', q: 'làm sao xem vị trí xe và lịch sử lộ trình chuyến', kw: ['vị trí', 'tracking', 'lộ trình', 'bản đồ'] },
];

async function main() {
  const app = await NestFactory.createApplicationContext(DiagModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  const vector = app.get(VectorSearchService);
  const org = await prisma.organization.findFirst({ select: { id: true } });
  const ORG = org!.id;

  for (const { id, system, q, kw } of QUERIES) {
    console.log('\n════════════════════════════════════════════════════');
    console.log(`${id}  [system=${system}]  q="${q}"`);

    // 1) Retrieval (same as ChatService)
    const res = await vector.searchByText(ORG, q, { system, topK: 5, minSimilarity: 0.3 });
    console.log(`  TOP CHUNKS (${res.results.length}):`);
    for (const r of res.results.slice(0, 3)) {
      const kb = await prisma.knowledgeBase.findUnique({
        where: { id: r.knowledgeBaseId },
        select: { title: true, tags: true },
      });
      console.log(`    sim=${r.similarity.toFixed(3)}  [${(kb?.tags || []).join(',')}]  «${kb?.title}»`);
      console.log(`        ${(r.content || '').replace(/\s+/g, ' ').slice(0, 130)}`);
    }

    // 2) Does the KB contain docs on this topic at all? (keyword scan, system-tagged)
    const hits: string[] = [];
    for (const k of kw) {
      const n = await prisma.knowledgeBase.count({
        where: {
          organizationId: ORG,
          isActive: true,
          processingStatus: 'indexed',
          OR: [
            { title: { contains: k, mode: 'insensitive' } },
            { content: { contains: k, mode: 'insensitive' } },
          ],
        },
      });
      if (n > 0) hits.push(`${k}=${n}`);
    }
    console.log(`  KB COVERAGE (docs chứa keyword): ${hits.length ? hits.join(', ') : 'KHÔNG có doc nào chứa các keyword chủ đề'}`);
  }
  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
