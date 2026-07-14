#!/usr/bin/env node
/**
 * Empirically compare VECTOR vs FULL-TEXT vs HYBRID retrieval on the queries where
 * pure-vector recall failed — to decide whether hybrid is actually worth adopting.
 * Prints top docs per method so we can see if FTS/hybrid surfaces the right
 * procedural chunk that vector ranked below top-5.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/diag-hybrid.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { RagModule } from '../modules/rag/rag.module';
import { VectorSearchService } from '../modules/rag/services/vector-search.service';
import { FullTextSearchService } from '../modules/rag/services/full-text-search.service';
import { HybridSearchService } from '../modules/rag/services/hybrid-search.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
    RagModule,
  ],
})
class DiagModule {}

const Q: Array<{ id: string; system: any; q: string }> = [
  { id: 'KB-04 putaway (vector FAIL)', system: 'SWM', q: 'hướng dẫn quy trình nhập kho putaway trên WMS' },
  { id: 'KB-02 lấy rỗng (vector FAIL)', system: 'COS', q: 'mình muốn lấy cont rỗng ra khỏi depot thì thao tác sao' },
  { id: 'KB-01 trả rỗng (vector HIGH)', system: 'COS', q: 'quy trình tạo lệnh giao trả container rỗng trên COS' },
];

async function main() {
  const app = await NestFactory.createApplicationContext(DiagModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  const vector = app.get(VectorSearchService);
  const fts = app.get(FullTextSearchService);
  const hybrid = app.get(HybridSearchService);
  const ORG = (await prisma.organization.findFirst({ select: { id: true } }))!.id;

  const titleOf = async (kbId: string) =>
    (await prisma.knowledgeBase.findUnique({ where: { id: kbId }, select: { title: true, tags: true } })) || { title: '?', tags: [] };
  const snip = (s: string) => (s || '').replace(/\s+/g, ' ').slice(0, 90);

  for (const { id, system, q } of Q) {
    console.log(`\n████ ${id}  [system=${system}]\n     q="${q}"`);

    console.log('  ── VECTOR (system-filtered) ──');
    try {
      const v = await vector.searchByText(ORG, q, { system, topK: 5, minSimilarity: 0.3 });
      for (const r of v.results.slice(0, 3)) {
        const t = await titleOf(r.knowledgeBaseId);
        console.log(`    ${r.similarity.toFixed(3)} «${t.title}» — ${snip(r.content)}`);
      }
    } catch (e: any) { console.log('    ERR', e.message); }

    console.log('  ── FULL-TEXT (no system filter) ──');
    try {
      const f = await fts.search(ORG, q, { topK: 5 });
      if (!f.length) console.log('    (0 kết quả — plainto_tsquery không khớp token nào)');
      for (const r of f.slice(0, 3)) {
        const t = await titleOf(r.knowledgeBaseId);
        console.log(`    rank=${r.rank.toFixed(4)} «${t.title}» — ${snip(r.content)}`);
      }
    } catch (e: any) { console.log('    ERR', e.message); }

    console.log('  ── HYBRID (RRF vector+FTS) ──');
    try {
      const h = await hybrid.search(ORG, q, { topK: 5 });
      if (!h.results.length) console.log('    (0 kết quả)');
      for (const r of h.results.slice(0, 3)) {
        const t = await titleOf(r.knowledgeBaseId);
        console.log(`    rrf=${r.scores.hybrid.toFixed(4)} (v=${r.scores.vector.toFixed(4)} t=${r.scores.fullText.toFixed(4)}) «${t.title}» — ${snip(r.content)}`);
      }
    } catch (e: any) { console.log('    ERR', e.message); }
  }
  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
