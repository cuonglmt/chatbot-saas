#!/usr/bin/env node
/**
 * Re-chunk + re-embed all indexed KB docs with the structure-aware ChunkingService
 * (heading sections + doc/section context header + artifact cleanup). Idempotent:
 * indexContent() clears old chunks first. Run after deploying the chunking change.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/rechunk-all.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { KnowledgeBaseModule } from '../modules/knowledge-base/knowledge-base.module';
import { KnowledgeBaseService } from '../modules/knowledge-base/knowledge-base.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
    KnowledgeBaseModule,
  ],
})
class ReChunkModule {}

async function main() {
  const app = await NestFactory.createApplicationContext(ReChunkModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  const kb = app.get(KnowledgeBaseService);
  const org = await prisma.organization.findFirst({ select: { id: true } });
  const ORG = org!.id;

  const docs = await prisma.knowledgeBase.findMany({
    where: { organizationId: ORG, isActive: true, processingStatus: 'indexed' },
    select: { id: true, title: true, content: true },
  });
  console.log(`Re-chunking ${docs.length} indexed KB docs…`);

  let ok = 0, fail = 0, before = 0, after = 0;
  for (const d of docs) {
    const prev = await prisma.knowledgeChunk.count({ where: { knowledgeBaseId: d.id } });
    try {
      await kb.indexContent(ORG, d.id, d.content || '');
      const now = await prisma.knowledgeChunk.count({ where: { knowledgeBaseId: d.id } });
      before += prev; after += now; ok++;
      process.stdout.write(`\r  ${ok + fail}/${docs.length} ok=${ok} fail=${fail} chunks ${before}→${after}   `);
    } catch (e: any) {
      fail++;
      console.log(`\n  FAIL «${(d.title || '').slice(0, 30)}»: ${e?.message?.slice(0, 120)}`);
    }
  }
  console.log(`\nDONE — ${ok}/${docs.length} re-chunked, fail=${fail}; total chunks ${before} → ${after}`);
  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
