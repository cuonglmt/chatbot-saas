/**
 * One-off: give system tags (STM/SWM/COS) to indexed KB docs that have none —
 * on prod these are the 17 {Training} docs, which currently leak into EVERY
 * system scope (the RAG filter includes untagged docs in all scopes).
 *
 * List mode (default): print indexed docs missing a system tag, with ids.
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/tag-training-docs.ts
 *
 * Assign mode: --assign <kbId>:<STM|SWM|COS> (repeatable), dry-run unless --apply.
 *   ... --assign 1234-uuid:SWM --assign 5678-uuid:STM --apply
 *
 * Tags are SQL filters only — no re-chunk/re-embed needed.
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { SYSTEM_CODES, canonicalizeSystemTags } from '../common/system-codes';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    PrismaModule,
  ],
})
class TagModule {}

async function main() {
  const apply = process.argv.includes('--apply');
  const assigns = process.argv
    .map((a, i, all) => (a === '--assign' ? all[i + 1] : a.startsWith('--assign=') ? a.slice(9) : null))
    .filter((x): x is string => !!x)
    .map((pair) => {
      const [id, code] = pair.split(':');
      return { id: id?.trim(), code: code?.trim().toUpperCase() };
    });

  for (const a of assigns) {
    if (!a.id || !(SYSTEM_CODES as readonly string[]).includes(a.code || '')) {
      throw new Error(`Bad --assign "${a.id}:${a.code}" — expected <kbId>:<STM|SWM|COS>`);
    }
  }

  const app = await NestFactory.createApplicationContext(TagModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);

  const docs = await prisma.knowledgeBase.findMany({
    where: { processingStatus: 'indexed', isActive: true },
    select: { id: true, title: true, tags: true },
    orderBy: { title: 'asc' },
  });
  const missing = docs.filter(
    (d) => !d.tags.some((t) => (SYSTEM_CODES as readonly string[]).includes(t.toUpperCase())),
  );

  console.log(`Indexed docs missing a system tag: ${missing.length}\n`);
  for (const d of missing) {
    console.log(`  ${d.id}  [${d.tags.join(', ')}]  ${d.title.slice(0, 70)}`);
  }

  if (!assigns.length) {
    console.log('\nNo --assign given. Re-run with --assign <kbId>:<STM|SWM|COS> [--apply].');
    await app.close();
    return;
  }

  console.log(`\nMode: ${apply ? 'APPLY' : 'dry-run'}`);
  for (const a of assigns) {
    const doc = docs.find((d) => d.id === a.id);
    if (!doc) {
      console.log(`  SKIP ${a.id}: not an active indexed doc`);
      continue;
    }
    const newTags = canonicalizeSystemTags([a.code!, ...doc.tags.filter((t) => t.toUpperCase() !== a.code)]);
    console.log(`  ${doc.title.slice(0, 60)}: [${doc.tags.join(', ')}] -> [${newTags.join(', ')}]`);
    if (apply) {
      await prisma.knowledgeBase.update({ where: { id: a.id }, data: { tags: newTags } });
    }
  }
  if (!apply) console.log('\n(dry-run — rerun with --apply to write)');
  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
