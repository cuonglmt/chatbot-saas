# Phase 02 — Notion Sync Service

**Priority:** MEDIUM
**Effort:** 3h
**Status:** pending
**Depends on:** Phase 01 (shared cleaning/chunking libs)

## Context Links

- Research: [Existing Infrastructure](research/researcher-01-existing-infra.md)
- Phase 01: [Bulk Import](phase-01-bulk-import.md) — shared lib functions
- KB Service: `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- Chatwoot integration pattern: `apps/api/src/integrations/chatwoot/` (follow same structure)

---

## Overview

Periodic Notion API polling service that detects page edits since last sync, re-fetches content as markdown, cleans/re-chunks/re-embeds, and updates the corresponding `KnowledgeBase` record. Manual trigger API + status endpoint included. Frontend adds a Notion sync card to the Settings page.

---

## Key Insights

- `KnowledgeBase.notionPageId` already exists in schema — use as the tracking key
- Notion API: `POST /search` returns pages with `last_edited_time`; compare against `KnowledgeBase.updatedAt` (or a dedicated `notionLastSyncAt` metadata field)
- Notion block → markdown: use `@notionhq/client` + `notion-to-md` library
- Re-sync flow: delete old chunks (`KnowledgeChunkService.deleteByKnowledgeBase`) then create new ones — atomic via Prisma transaction
- Rate limit: Notion API allows ~3 req/sec; poll every 30 min is safe
- `notionDatabaseId` field exists — can scope sync to specific databases

---

## Requirements

### Functional
- `NOTION_API_TOKEN` env var — integration token from Notion
- `NotionSyncService` polls every 30 min via `@Cron` (NestJS scheduler)
- Sync logic:
  1. Query all `KnowledgeBase` records with `sourceType='notion'` and `notionPageId != null`
  2. For each, fetch page metadata from Notion (`last_edited_time`)
  3. If `last_edited_time > metadata.notionLastSyncAt` → trigger re-sync
  4. Fetch page blocks → convert to markdown via `notion-to-md`
  5. Clean + re-chunk + re-embed (reuse Phase 01 libs)
  6. Prisma transaction: delete old chunks, create new chunks, update KB `content` + `updatedAt` + `metadata.notionLastSyncAt`
- Manual trigger: `POST /notion/sync` — syncs all or specific `notionPageId`
- Status: `GET /notion/sync/status` — returns last sync time, pages monitored, pages updated today

### Non-functional
- Sync failures per page are isolated (one page failure doesn't stop others)
- Daily embedding budget aware: skip re-embed if quota < 50 remaining
- Max 50 pages re-synced per cron run to control quota usage

---

## Architecture

```
src/integrations/notion/
  ├── notion.module.ts
  ├── notion-sync.service.ts      – cron + sync orchestration
  ├── notion-api.service.ts       – Notion API client wrapper
  ├── notion-to-markdown.service.ts – blocks → clean markdown
  └── controllers/
        └── notion-sync.controller.ts
```

Reused from Phase 01:
- `apps/api/scripts/lib/kb-content-cleaner.ts`
- `apps/api/scripts/lib/kb-chunking-strategy.ts`

Move shared libs to proper module path if needed: `apps/api/src/modules/knowledge-base/utils/`

---

## Related Code Files

### Files to Create
- `apps/api/src/integrations/notion/notion.module.ts`
- `apps/api/src/integrations/notion/notion-sync.service.ts`
- `apps/api/src/integrations/notion/notion-api.service.ts`
- `apps/api/src/integrations/notion/notion-to-markdown.service.ts`
- `apps/api/src/integrations/notion/controllers/notion-sync.controller.ts`

### Files to Modify
- `apps/api/src/app.module.ts` — import `NotionModule`
- `apps/api/.env.example` — add `NOTION_API_TOKEN=`
- Phase 01 shared libs — move to `apps/api/src/modules/knowledge-base/utils/` if still in `scripts/lib/`

### Frontend Files to Create/Modify
- `apps/web/src/app/(dashboard)/settings/page.tsx` (or similar) — add Notion sync card
- `apps/web/src/lib/api/notion.ts` — API client for sync endpoints

---

## Implementation Steps

1. **Install Notion SDK**
   ```bash
   cd apps/api && npm install @notionhq/client notion-to-md
   ```

2. **Implement `notion-api.service.ts`**
   - `getPage(pageId)`: fetch page metadata (`last_edited_time`, `title`)
   - `getPageBlocks(pageId)`: fetch all block children recursively
   - `searchPages(query?, filter?)`: `POST /search` with `filter.value='page'`
   - Handle pagination (`has_more` + `start_cursor`)

3. **Implement `notion-to-markdown.service.ts`**
   - Use `notion-to-md` library: `new NotionToMarkdown({ notionClient })`
   - `toMarkdown(pageId)`: returns full markdown string
   - Post-process: pass through `ContentCleaner` (strip images, normalize)

4. **Implement `notion-sync.service.ts`**
   - `@Cron('*/30 * * * *')` — every 30 min
   - `syncAll(orgId?)`: query KB records where `sourceType='notion'` + `notionPageId != null`
   - `syncPage(orgId, kbId, notionPageId)`: re-fetch → re-chunk → re-embed → db update
   - `getStatus()`: count monitored pages, last run time, pages updated in last 24h
   - Store `lastSyncAt`, `pagesMonitored`, `pagesUpdatedToday` in module-level state or Redis if available

5. **Implement `notion-sync.controller.ts`**
   - `POST /notion/sync` — body: `{ pageId?: string }` — manual trigger
   - `GET /notion/sync/status` — returns sync stats
   - Guard: `JwtAuthGuard`, `@Roles('admin')`

6. **Register `NotionModule` in `app.module.ts`**

7. **Add env vars to `.env.example`**
   ```
   NOTION_API_TOKEN=secret_xxx
   ```

8. **Frontend: Notion sync card on Settings page**
   - Show: last sync time, pages monitored count
   - Button: "Sync Now" → `POST /notion/sync`
   - Status indicator: green (up-to-date) / yellow (syncing) / red (error)

---

## Todo List

- [ ] Install `@notionhq/client` + `notion-to-md`
- [ ] Implement `notion-api.service.ts`
- [ ] Implement `notion-to-markdown.service.ts`
- [ ] Implement `notion-sync.service.ts` with cron + sync logic
- [ ] Implement `notion-sync.controller.ts`
- [ ] Create `notion.module.ts` and register in `app.module.ts`
- [ ] Move Phase 01 shared libs to `src/modules/knowledge-base/utils/` if needed
- [ ] Add `NOTION_API_TOKEN` to `.env.example`
- [ ] Frontend: add Notion sync card to Settings page
- [ ] Test: trigger manual sync for 1 page, verify chunks updated

---

## Success Criteria

- Manual `POST /notion/sync` successfully re-syncs a modified Notion page
- Cron fires every 30 min and updates pages with `last_edited_time` changes
- `GET /notion/sync/status` returns accurate last-sync time + page counts
- Old chunks deleted and new chunks created atomically on re-sync

---

## Risk Assessment

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| Notion API rate limit (3 req/sec) | LOW | Add 350ms delay between page fetches |
| `notion-to-md` incomplete rendering of complex blocks | MEDIUM | Test with actual Notion pages; fallback to plain text extraction |
| Re-embed on every edit wastes quota | MEDIUM | Only re-embed if content diff > 5% (compare hash of content) |
| No Notion pages connected to integration yet | HIGH | Document setup instructions: share pages with integration |

---

## Security Considerations

- `NOTION_API_TOKEN` must only be in server env, never exposed to frontend
- Notion pages only fetched for KB records in the org's scope
- `POST /notion/sync` restricted to `admin` role

---

## Next Steps

- Phase 3 (Learning Loop) references KB entries created here for duplicate detection
- Phase 4 (RAG) benefits from fresh Notion content kept in sync
