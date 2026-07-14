#!/usr/bin/env node
/**
 * Re-embed all KB chunks and Problems with the EmbeddingGenerationService — needed
 * after enabling nomic task prefixes so stored documents live in the same prefixed
 * space as prefixed queries. Idempotent; safe to re-run. Run while AI is paused.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/reembed-all.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { RagModule } from '../modules/rag/rag.module';
import { EmbeddingGenerationService } from '../modules/rag/services/embedding-generation.service';
import { TaskType } from '../modules/rag/interfaces/embedding.interface';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
    RagModule,
  ],
})
class ReembedModule {}

const CONCURRENCY = 12;

async function reembed(
  label: string,
  rows: Array<{ id: string; text: string }>,
  taskType: TaskType,
  embed: EmbeddingGenerationService,
  updateOne: (id: string, emb: number[]) => Promise<unknown>,
) {
  let ok = 0;
  let fail = 0;
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    const batch = rows.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (r) => {
        try {
          if (!r.text || !r.text.trim()) {
            fail++;
            return;
          }
          const { embedding } = await embed.generateEmbedding(r.text, { taskType });
          if (!embedding.length || !embedding.every((n) => Number.isFinite(n))) {
            fail++;
            return;
          }
          await updateOne(r.id, embedding);
          ok++;
        } catch {
          fail++;
        }
      }),
    );
    process.stdout.write(`\r  ${label}: ${ok + fail}/${rows.length} (ok=${ok}, fail=${fail})   `);
  }
  process.stdout.write('\n');
  return { ok, fail };
}

async function main() {
  const app = await NestFactory.createApplicationContext(ReembedModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  const embed = app.get(EmbeddingGenerationService);

  try {
    const chunks = await prisma.knowledgeChunk.findMany({ select: { id: true, content: true } });
    console.log(`Re-embedding ${chunks.length} KB chunks (RETRIEVAL_DOCUMENT)…`);
    const c = await reembed(
      'chunks',
      chunks.map((x) => ({ id: x.id, text: x.content })),
      TaskType.RETRIEVAL_DOCUMENT,
      embed,
      (id, emb) =>
        prisma.$executeRawUnsafe(
          `UPDATE knowledge_chunks SET embedding = $1::vector WHERE id = $2::uuid`,
          `[${emb.join(',')}]`,
          id,
        ),
    );

    const problems = await prisma.problem.findMany({
      select: { id: true, title: true, description: true },
    });
    console.log(`Re-embedding ${problems.length} problems (SEMANTIC_SIMILARITY)…`);
    const p = await reembed(
      'problems',
      problems.map((x) => ({ id: x.id, text: [x.title, x.description].filter(Boolean).join('\n') })),
      TaskType.SEMANTIC_SIMILARITY,
      embed,
      (id, emb) =>
        prisma.$executeRawUnsafe(
          `UPDATE problems SET embedding = $1::vector WHERE id = $2::uuid`,
          `[${emb.join(',')}]`,
          id,
        ),
    );

    console.log(`\nDONE — chunks ok=${c.ok}/${chunks.length}, problems ok=${p.ok}/${problems.length}`);
    if (c.fail || p.fail) console.log(`⚠️  failures: chunks=${c.fail}, problems=${p.fail}`);
  } finally {
    await app.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exit(1);
  });
