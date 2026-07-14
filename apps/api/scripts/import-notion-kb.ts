#!/usr/bin/env node
/**
 * Bulk import Notion KB markdown files into KnowledgeBase + KnowledgeChunks
 * Uses raw pg client (no Prisma) to avoid OOM
 * Usage: node apps/api/scripts/import-notion-kb.js [--dry-run] [--limit N]
 */
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { Client } from 'pg';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { parsePath } from './lib/kb-path-parser';
import { cleanContent } from './lib/kb-content-cleaner';
import { autoChunk, estimateTokens } from './lib/kb-chunking-strategy';

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const KB_BASE_DIR =
  process.env.KB_BASE_DIR || '/tmp/kb/docs/Private & Shared/Helix-Team/Tài liệu dùng cho Chatbot';
const ORG_ID = process.env.DEFAULT_ORG_ID || '629639fa-2883-4efb-b70d-d87acae048b3';
const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/chatbot_dev';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const BATCH_SIZE = 10;
const BATCH_DELAY_MS = 300;
const MAX_FILE_SIZE = 200000; // 200KB - skip larger files for now
const DRY_RUN = process.argv.includes('--dry-run');
const LIMIT =
  parseInt(
    process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ||
      process.env.IMPORT_LIMIT ||
      '0',
  ) || 0;

let embeddingCount = 0;
let genAI: GoogleGenerativeAI;

function scanFiles(dir: string): string[] {
  const files: string[] = [];
  if (!fs.existsSync(dir)) {
    console.error(`Not found: ${dir}`);
    process.exit(1);
  }
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.md')) files.push(f);
    }
  };
  walk(dir);
  return files.sort();
}

async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  const model = genAI.getGenerativeModel({ model: 'text-embedding-004' });
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const response = await model.batchEmbedContents({
      requests: batch.map((text) => ({
        content: { role: 'user', parts: [{ text: text.substring(0, 8000) }] },
        taskType: 'RETRIEVAL_DOCUMENT' as any,
      })),
    });
    for (const emb of response.embeddings) results.push(emb.values);
    embeddingCount += batch.length;

    if (i + BATCH_SIZE < texts.length) await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));
  }
  return results;
}

async function main() {
  console.log('╔══════════════════════════════════════════╗');
  console.log('║   KB Bulk Import from Notion Export      ║');
  console.log('╚══════════════════════════════════════════╝\n');

  if (!GEMINI_API_KEY && !DRY_RUN) {
    console.error('❌ GEMINI_API_KEY not set');
    process.exit(1);
  }
  if (!DRY_RUN) genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

  const pg = new Client({ connectionString: DATABASE_URL });
  if (!DRY_RUN) await pg.connect();

  const allFiles = scanFiles(KB_BASE_DIR);
  const files = LIMIT > 0 ? allFiles.slice(0, LIMIT) : allFiles;

  console.log(
    `📁 ${allFiles.length} files${LIMIT ? ` (limit ${LIMIT})` : ''} | Org: ${ORG_ID.substring(0, 8)}...`,
  );
  console.log(`${DRY_RUN ? '🔍 DRY RUN' : '💾 Writing to DB'}\n`);

  const stats = {
    total: files.length,
    imported: 0,
    skipped: 0,
    failed: 0,
    chunks: 0,
    largeSkipped: 0,
  };
  const errors: string[] = [];

  for (let i = 0; i < files.length; i++) {
    const filePath = files[i];
    const fileSize = fs.statSync(filePath).size;
    const parsed = parsePath(filePath, KB_BASE_DIR);
    const title = parsed.title;

    process.stdout.write(`\r[${i + 1}/${files.length}] ${title.substring(0, 45).padEnd(45)} `);

    // Skip large files
    if (fileSize > MAX_FILE_SIZE) {
      stats.largeSkipped++;
      process.stdout.write(`⏭ ${(fileSize / 1024).toFixed(0)}KB`);
      continue;
    }

    try {
      // Check if already imported
      if (!DRY_RUN) {
        const existing = await pg.query(
          `SELECT id FROM knowledge_bases WHERE organization_id = $1 AND source_file_path = $2 AND processing_status = 'indexed'`,
          [ORG_ID, parsed.relativePath],
        );
        if (existing.rows.length > 0) {
          stats.skipped++;
          process.stdout.write('⏭ EXISTS');
          continue;
        }
      }

      // Read and clean
      const raw = fs.readFileSync(filePath, 'utf-8');
      const content = cleanContent(raw);
      if (content.length < 50) {
        stats.skipped++;
        process.stdout.write('⏭ EMPTY');
        continue;
      }

      // Chunk
      const chunks = autoChunk(content, parsed.category);
      if (chunks.length === 0) {
        stats.skipped++;
        process.stdout.write('⏭ 0 CHUNKS');
        continue;
      }

      if (DRY_RUN) {
        stats.imported++;
        stats.chunks += chunks.length;
        process.stdout.write(`✓ ${chunks.length}ch [${parsed.system}/${parsed.category}]`);
        continue;
      }

      // Generate embeddings
      const embeddings = await generateEmbeddings(chunks.map((c) => c.content));

      // Insert KB record
      const tags = `{${[parsed.system, parsed.category].filter((t) => t !== 'default' && t !== 'General').join(',')}}`;
      const kbResult = await pg.query(
        `INSERT INTO knowledge_bases (id, organization_id, title, content, content_type, language, source_type, source_file_path, processing_status, category, tags, visibility, metadata, created_at, updated_at)
         VALUES (uuid_generate_v4(), $1, $2, $3, 'text', 'vi', 'notion', $4, 'indexed', $5, $6::text[], 'organization', $7::jsonb, NOW(), NOW())
         RETURNING id`,
        [
          ORG_ID,
          title,
          content.substring(0, 50000),
          parsed.relativePath,
          parsed.category,
          tags,
          JSON.stringify({ system: parsed.system, importedAt: new Date().toISOString() }),
        ],
      );
      const kbId = kbResult.rows[0].id;

      // Insert chunks with embeddings
      for (let j = 0; j < chunks.length; j++) {
        const vectorStr = `[${embeddings[j].join(',')}]`;
        await pg.query(
          `INSERT INTO knowledge_chunks (id, knowledge_base_id, organization_id, content, chunk_index, start_offset, end_offset, token_count, embedding, metadata, created_at)
           VALUES (uuid_generate_v4(), $1, $2, $3, $4, 0, $5, $6, $7::vector, $8::jsonb, NOW())`,
          [
            kbId,
            ORG_ID,
            chunks[j].content,
            j,
            chunks[j].content.length,
            estimateTokens(chunks[j].content),
            vectorStr,
            JSON.stringify({ system: parsed.system, category: parsed.category }),
          ],
        );
      }

      stats.imported++;
      stats.chunks += chunks.length;
      process.stdout.write(`✓ ${chunks.length}ch [${parsed.system}/${parsed.category}]`);
    } catch (err: any) {
      if (err.message?.includes('429') || err.message?.includes('quota')) {
        console.warn(`\n⚠ Rate limited at ${embeddingCount} embeddings. Re-run later.`);
        break;
      }
      stats.failed++;
      errors.push(`${parsed.relativePath}: ${err.message}`);
      process.stdout.write(`✗ ERR`);
    }
  }

  console.log('\n\n══════════════════════════════════════');
  console.log(
    `  Files:    ${stats.imported}✓ ${stats.skipped}⏭ ${stats.failed}✗ ${stats.largeSkipped}📦(large)`,
  );
  console.log(`  Chunks:   ${stats.chunks}`);
  console.log(`  Embeds:   ${embeddingCount}`);
  if (errors.length > 0) {
    console.log(`\n❌ Errors:`);
    errors.forEach((e) => console.log(`  ${e}`));
  }

  if (!DRY_RUN) await pg.end();
}

main().catch((err) => {
  console.error('\n💥', err.message);
  process.exit(1);
});
