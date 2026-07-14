#!/usr/bin/env tsx
/**
 * Re-embed all knowledge chunks with system context prefix.
 * This improves embedding quality by giving the model domain context.
 *
 * Before: "Khi điều phối duyệt chuyến cho tài xế..."
 * After:  "[STM - Quản lý vận tải] Khi điều phối duyệt chuyến cho tài xế..."
 *
 * Uses Ollama (local, no rate limit) by default.
 * Usage: npx tsx apps/api/scripts/re-embed-with-context.ts [--dry-run] [--system STM]
 */

const SYSTEM_PREFIXES: Record<string, string> = {
  STM: '[STM - Hệ thống quản lý vận tải, điều phối chuyến xe, giao nhận hàng hóa]',
  SWM: '[SWM - Hệ thống quản lý kho bãi, nhập xuất hàng, tồn kho, picking]',
  COS: '[COS - Hệ thống quản lý container, booking, depot, hãng tàu]',
  Training: '[Training - Tài liệu đào tạo, hướng dẫn sử dụng hệ thống]',
};

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11435';
const OLLAMA_MODEL = process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text';
const DB_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/chatbot_dev';

async function embed(text: string): Promise<number[]> {
  const r = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: OLLAMA_MODEL, input: text.substring(0, 8000) }),
  });
  if (!r.ok) throw new Error(`Ollama error: ${r.status}`);
  const d = await r.json();
  return d.embeddings[0];
}

function normalize(v: number[]): number[] {
  const mag = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return mag > 0 ? v.map((x) => x / mag) : v;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const systemFilter = args.includes('--system') ? args[args.indexOf('--system') + 1] : null;

  const { Client } = require('pg');
  const client = new Client({ connectionString: DB_URL });
  await client.connect();

  // Get chunks with their system tag
  let query = `
    SELECT kc.id, kc.content, kb.tags[1] as system_tag, kb.title
    FROM knowledge_chunks kc
    JOIN knowledge_base kb ON kc.knowledge_base_id = kb.id
    WHERE kb.is_active = true AND kb.processing_status = 'indexed'
  `;
  const params: string[] = [];
  if (systemFilter) {
    query += ` AND kb.tags[1] = $1`;
    params.push(systemFilter);
  }
  query += ` ORDER BY kb.tags[1], kb.title`;

  const { rows } = await client.query(query, params);
  console.log(`Found ${rows.length} chunks to re-embed${systemFilter ? ` (system: ${systemFilter})` : ''}`);

  if (dryRun) {
    // Show sample prefixed content
    for (const row of rows.slice(0, 5)) {
      const prefix = SYSTEM_PREFIXES[row.system_tag] || '';
      const prefixed = prefix ? `${prefix} ${row.content.substring(0, 100)}...` : row.content.substring(0, 100);
      console.log(`[${row.system_tag}] ${prefixed}`);
    }
    console.log('\n--dry-run: no changes made');
    await client.end();
    return;
  }

  let processed = 0;
  let errors = 0;
  const batchSize = 5;

  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);

    await Promise.all(
      batch.map(async (row: any) => {
        try {
          const prefix = SYSTEM_PREFIXES[row.system_tag] || '';
          const textToEmbed = prefix ? `${prefix} ${row.content}` : row.content;

          const rawEmbedding = await embed(textToEmbed);
          const embedding = normalize(rawEmbedding);

          await client.query(
            `UPDATE knowledge_chunks SET embedding = $1::vector WHERE id = $2::uuid`,
            [`[${embedding.join(',')}]`, row.id],
          );
          processed++;
        } catch (e: any) {
          errors++;
          console.error(`Error on chunk ${row.id}: ${e.message}`);
        }
      }),
    );

    if ((i + batchSize) % 50 === 0 || i + batchSize >= rows.length) {
      console.log(`Progress: ${Math.min(i + batchSize, rows.length)}/${rows.length} (${errors} errors)`);
    }
  }

  console.log(`\nDone: ${processed} re-embedded, ${errors} errors`);
  await client.end();
}

main().catch(console.error);
