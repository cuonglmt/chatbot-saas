# Phase 01 — Bulk Import Script

**Priority:** HIGH
**Effort:** 4h
**Status:** pending

## Context Links

- Research: [Existing Infrastructure](research/researcher-01-existing-infra.md)
- Research: [Data Analysis](research/researcher-02-data-analysis.md)
- KB Service: `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- Chunk Service: `apps/api/src/modules/knowledge-base/knowledge-chunk.service.ts`
- Embedding Service: `apps/api/src/modules/rag/services/embedding-generation.service.ts`
- Schema: `apps/api/prisma/schema.prisma` (KnowledgeBase, KnowledgeChunk)

---

## Overview

Standalone Node.js script (`ts-node`) that reads all 107 markdown files from `/tmp/kb/docs`, cleans them, chunks them per document type, generates embeddings via existing `EmbeddingGenerationService`, and stores them via `KnowledgeBaseService`. Includes resume capability (skips already-imported via `sourceFilePath`) and a companion API endpoint for future use.

---

## Key Insights

- No `system` column exists in schema — store system as entry in `tags[]` array AND in `metadata.system` for query convenience
- `sourceFilePath` field already exists on `KnowledgeBase` — use as unique key for resume/dedup
- `KnowledgeChunkService.createMany()` is transactional — ideal for atomic per-file writes
- `EmbeddingGenerationService.batchGenerate()` processes 10 items/batch with 100ms delay; daily limit = 1500
- 950-1200 chunks estimated → may span 2 days; script must check `getRateLimitStatus()` before batches
- Large Standard docs up to 59K tokens — chunk by `##` headings first, then by 500-token windows
- FAQ files: split on `!@#` separator (25 per file avg)
- Filenames contain Notion UUIDs at end: `Title 263afc1d17328197ab2ffbe9dd54a344.md` → strip hex suffix

---

## Requirements

### Functional
- Parse all `.md` files from `/tmp/kb/docs` recursively
- Auto-detect `system` (COS/STM/SWM/Training) from folder path segment
- Auto-detect `category` (FAQ/Standard/Custom/Training) from folder name
- Clean content: strip `![...](https://...)` and `![...](http://...)` image links, strip Notion UUID from title, normalize separators
- Chunk strategy:
  - FAQ → split by `!@#`, each Q&A pair = one chunk
  - Standard → split by `## ` headings, sub-split at 500 tokens if heading section is large
  - Custom → heading split (`## `), keep small sections intact
  - Training → treat as Standard
- Call `EmbeddingGenerationService.batchGenerate()` per file's chunks (check daily quota before each batch)
- Upsert: skip file if `KnowledgeBase` with same `sourceFilePath` already exists (`processingStatus='indexed'`)
- Log: progress bar (file N/107), per-file result (OK/SKIP/FAIL), final summary
- Write error log to `/tmp/kb/import-errors.log`

### Non-functional
- Must run via `npx ts-node apps/api/scripts/import-notion-kb.ts`
- No NestJS DI container needed — instantiate services directly (PrismaClient + inline embedding logic)
- Must handle Ctrl+C gracefully (print partial summary)

### API Endpoint (companion)
- `POST /knowledge-base/import` — accepts `{ folderPath, dryRun?, overwrite? }` for future scheduled use
- Requires `admin` role
- Returns `{ queued: N, estimatedChunks: N }`

---

## Architecture

```
import-notion-kb.ts
  ├── FileScanner        – fs.readdirSync recursive, collect .md paths
  ├── PathParser         – extract system + category from folder segments
  ├── ContentCleaner     – strip images, strip Notion UUID from title
  ├── ChunkingStrategy   – FAQ | Standard | Custom dispatcher
  │     ├── faqSplitter()       – split on !@# regex
  │     ├── headingSplitter()   – split on ^## , recurse if >500 tokens
  │     └── tokenWindowSplit()  – 500-token sliding window fallback
  ├── QuotaGuard         – call getRateLimitStatus(), halt if <10 remaining
  ├── EmbeddingCaller    – wraps batchGenerate() with quota guard
  ├── DbWriter           – PrismaClient directly (no NestJS DI)
  │     ├── createKbRecord()    – prisma.knowledgeBase.create()
  │     └── createChunks()      – prisma.knowledgeChunk.createMany()
  └── Reporter           – progress bar + error log writer
```

```
Folder path convention:
/tmp/kb/docs/[System]/[Category]/[Title] [UUID].md
  System  = COS | STM | SWM | Training | (root = unknown)
  Category = FAQ | Standard | Custom | Training
```

---

## Related Code Files

### Files to Create
- `apps/api/scripts/import-notion-kb.ts` — main import script
- `apps/api/scripts/lib/kb-content-cleaner.ts` — content cleaning utilities
- `apps/api/scripts/lib/kb-chunking-strategy.ts` — FAQ/Standard/Custom chunkers
- `apps/api/scripts/lib/kb-path-parser.ts` — system/category detection from path
- `apps/api/scripts/lib/kb-quota-guard.ts` — daily limit check wrapper

### Files to Modify
- `apps/api/src/modules/knowledge-base/knowledge-base.controller.ts` — add `POST /knowledge-base/import` endpoint
- `apps/api/src/modules/knowledge-base/knowledge-base.service.ts` — add `bulkImport(dto)` method
- `apps/api/src/modules/knowledge-base/dto/index.ts` — export new `BulkImportDto`
- `apps/api/src/modules/knowledge-base/dto/bulk-import-kb.dto.ts` — new DTO file

---

## Implementation Steps

1. **Create directory structure**
   ```
   mkdir -p apps/api/scripts/lib
   ```

2. **Implement `kb-path-parser.ts`**
   - Regex: detect `/(COS|STM|SWM|Training)/` in path → `system`
   - Regex: detect `/(FAQ|Standard|Custom|Training)/` → `category`
   - Strip Notion UUID from filename: `/\s+[a-f0-9]{32}(\.md)?$/i`

3. **Implement `kb-content-cleaner.ts`**
   - `stripImages(md)`: remove `![...](http...)` and `![...](https...)`
   - `stripNotionUuid(title)`: remove trailing 32-char hex + space
   - `normalizeBullets(md)`: replace `^+ ` with `- `
   - `removeEmptySections(md)`: remove `## heading\n\n## next` patterns
   - `cleanFrontmatter(md)`: strip YAML front matter if present

4. **Implement `kb-chunking-strategy.ts`**
   - `chunkFaq(content)`: split on `/^!@#$/m`, trim each part, return array of strings
   - `chunkStandard(content)`: split on `/^## /m`, for each section if tokens > 500 call `tokenWindowSplit()`
   - `tokenWindowSplit(text, maxTokens=500, overlap=50)`: character-approximate (1 token ≈ 4 chars)
   - `chunkCustom(content)`: same as `chunkStandard` (alias)

5. **Implement `kb-quota-guard.ts`**
   - Direct Gemini API call to count remaining or use env `GEMINI_DAILY_LIMIT=1500` minus local counter
   - Simple: read `EmbeddingGenerationService` daily counter from `dailyRequestCount` via service instantiation
   - Expose `checkQuota(needed: number): { ok: boolean, remaining: number }`

6. **Implement main `import-notion-kb.ts`**
   - Instantiate `PrismaClient` directly
   - Instantiate `EmbeddingGenerationService` (pass `ConfigService`-like object from env)
   - `scanFiles(dir)`: recursive glob for `*.md`
   - For each file:
     a. Parse path → `{ system, category, rawTitle }`
     b. Read file content
     c. Clean content
     d. Check existing `KnowledgeBase` by `sourceFilePath` — skip if `processingStatus='indexed'`
     e. Detect chunk strategy → produce `chunks: string[]`
     f. Check quota: if `remaining < chunks.length`, log warning and pause to next day (or exit)
     g. Generate embeddings via `batchGenerate(chunks)`
     h. Prisma transaction: create `KnowledgeBase` + `createMany` chunks with embeddings
     i. Log result
   - Final: print summary table (files: total/imported/skipped/failed, chunks: total/embedded/failed)

7. **Add `BulkImportDto` and `POST /knowledge-base/import` endpoint**
   - DTO: `{ folderPath: string, dryRun?: boolean, overwrite?: boolean }`
   - Service method `bulkImport(orgId, dto)`: delegates to same logic as script (extracted shared lib)
   - Controller: `@Roles('admin')`, `@Post('import')`

8. **Test script with 2-3 files manually before full run**
   ```
   IMPORT_LIMIT=3 npx ts-node apps/api/scripts/import-notion-kb.ts
   ```

---

## Todo List

- [ ] Create `apps/api/scripts/lib/` directory
- [ ] Implement `kb-path-parser.ts` with system/category/title extraction
- [ ] Implement `kb-content-cleaner.ts` (image strip, UUID strip, normalize)
- [ ] Implement `kb-chunking-strategy.ts` (FAQ, Standard, Custom, tokenWindow)
- [ ] Implement `kb-quota-guard.ts` (daily limit check)
- [ ] Implement main `import-notion-kb.ts` script
- [ ] Add `bulk-import-kb.dto.ts`
- [ ] Add `bulkImport()` to `knowledge-base.service.ts`
- [ ] Add `POST /knowledge-base/import` to controller
- [ ] Test with 3-file subset
- [ ] Run full import (may require 2 sessions due to 1500/day limit)
- [ ] Verify chunks are searchable via `VectorSearchService`

---

## Success Criteria

- All 107 files processed (some may be skipped if already imported)
- 950-1200 chunks stored with non-null embeddings in `knowledge_chunks` table
- `processingStatus='indexed'` for all successfully imported `KnowledgeBase` records
- Re-running script skips already-indexed files (idempotent)
- Error log captures any files that failed with reason

---

## Risk Assessment

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| 1500/day quota exhausted mid-run | HIGH | `QuotaGuard` halts before batch, resumes next day via `--resume` flag |
| Large Standard docs (59K tokens) cause embedding failure | MEDIUM | Pre-split to <4K tokens per chunk before sending to Gemini |
| Notion UUID regex too aggressive (strips real content) | LOW | Only strip trailing 32-char hex pattern at end of filename |
| Prisma transaction timeout on large chunk sets | LOW | Cap `createMany` at 100 chunks per transaction |

---

## Security Considerations

- Script reads `DATABASE_URL` and `GEMINI_API_KEY` from `.env` — never commit `.env`
- `POST /knowledge-base/import` restricted to `admin` role only
- `folderPath` in API validated to prevent path traversal (allow-list `/tmp/kb/` prefix only)

---

## Next Steps

- Phase 2 (Notion Sync) reuses `kb-content-cleaner.ts` and `kb-chunking-strategy.ts`
- Phase 4 (RAG Search Enhancement) uses `tags` field populated here for system filtering
