# Phase 03 — Agent Learning Loop

**Priority:** MEDIUM
**Effort:** 5h
**Status:** pending
**Depends on:** Phase 04 (VectorSearchService needed for duplicate detection)

## Context Links

- Research: [Existing Infrastructure](research/researcher-01-existing-infra.md)
- Phase 04: [RAG Search Enhancement](phase-04-rag-search-enhancement.md) — VectorSearchService system filter
- Chatwoot webhook: `apps/api/src/integrations/chatwoot/chatwoot-webhook.service.ts`
- KB Service: `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- Schema: `apps/api/prisma/schema.prisma`

---

## Overview

When a Chatwoot agent replies to a conversation where the bot had low confidence, capture the Q&A pair as `PendingKnowledge`. Admins review, edit, and approve/reject pending items. Approved items are embedded and added to the KB automatically. Frontend page at `/pending-knowledge` for the review workflow.

---

## Key Insights

- Chatwoot webhook already fires `message_created` events — hook into `handleMessageCreated` in `chatwoot-webhook.service.ts`
- `senderType` field on `ChatwootMessage`: `'contact' | 'agent' | 'bot' | 'system'` — use to detect agent replies
- AI confidence signals: check `ChatwootConversation.metadata` for stored AI confidence score, or `ChatwootMessage.metadata` on bot messages
- Duplicate detection: embed the question → `VectorSearchService.searchByText()` with threshold 0.85 → if hit, skip (or link)
- `KnowledgeBase.sourceType='learned'` enum value already exists in codebase
- No `system` column — store system in `PendingKnowledge.system` column + carry to KB `tags[]` on approval

---

## Requirements

### Functional

**Prisma Model: `PendingKnowledge`**
```
id                    UUID PK
organizationId        UUID FK Organization
chatwootConversationId String? — reference conversation
question              Text — customer's question
answer                Text — agent's answer
system                String? — COS/STM/SWM
category              String? — FAQ/Standard/Custom
suggestedTitle        String? — AI-generated title
agentId               String? — Chatwoot agent ID
agentName             String? — agent display name
confidence            Float? — AI classification confidence (0-1)
status                String @default("pending") — pending/approved/rejected/merged
reviewedBy            UUID? FK User (nullable)
reviewedAt            DateTime?
knowledgeBaseId       UUID? FK KnowledgeBase (set on approval)
knowledgeChunkId      UUID? FK KnowledgeChunk (set on approval)
metadata              Json @default("{}")
createdAt             DateTime
updatedAt             DateTime
```

**Capture Flow (webhook side)**
1. On `message_created` where `senderType='agent'`
2. Fetch conversation's message history from DB
3. Check: does conversation have any bot message with `metadata.confidence < 0.6`?
4. If yes: find last `senderType='contact'` message (the question)
5. Skip if question is too short (<10 chars) or is only punctuation
6. Embed question → vector search existing KB → if similarity > 0.85 → mark as duplicate, skip
7. AI classify: call LLM with question+answer to get `system`, `category`, `suggestedTitle`, `confidence`
8. Create `PendingKnowledge` record with `status='pending'`

**API Endpoints**
- `GET /pending-knowledge` — list with filters: `status`, `system`, `dateFrom`, `dateTo`, pagination
- `GET /pending-knowledge/:id` — detail view
- `PATCH /pending-knowledge/:id` — edit `question`, `answer`, `category`, `suggestedTitle` (before approval)
- `PATCH /pending-knowledge/:id/approve` — creates KB entry + chunks + embeds → sets `knowledgeBaseId`, `status='approved'`
- `PATCH /pending-knowledge/:id/reject` — body: `{ reason: string }` → sets `status='rejected'`, stores reason in `metadata.rejectReason`
- `GET /pending-knowledge/stats` — `{ pending: N, approvedThisWeek: N, rejectedThisWeek: N }`

### Non-functional
- Capture is async (fire-and-forget from webhook) — never block webhook response
- Duplicate check uses cosine similarity ≥ 0.85 threshold
- LLM classification capped at 500ms timeout (use existing `ConversationAnalyzerService` pattern)
- Roles: list/approve/reject = `admin`; view = `admin`, `agent`

---

## Architecture

```
src/modules/pending-knowledge/
  ├── pending-knowledge.module.ts
  ├── pending-knowledge.service.ts       – CRUD + approve/reject logic
  ├── pending-knowledge.controller.ts    – REST endpoints
  ├── pending-knowledge-capture.service.ts  – webhook integration, Q&A extraction
  ├── pending-knowledge-classifier.service.ts – LLM classify system/category/title
  └── dto/
        ├── create-pending-knowledge.dto.ts
        ├── list-pending-knowledge.dto.ts
        └── approve-pending-knowledge.dto.ts
```

Webhook integration point:
```
chatwoot-webhook.service.ts
  └── handleMessageCreated()
        └── (async, non-blocking) PendingKnowledgeCaptureService.tryCapture(event)
```

Approval flow:
```
PATCH /pending-knowledge/:id/approve
  → PendingKnowledgeService.approve()
      → KnowledgeBaseService.create(orgId, { title, content, sourceType:'learned', tags:[system], category })
      → Returns KB with indexed chunks
      → Update PendingKnowledge: status='approved', knowledgeBaseId=<new KB id>
```

---

## Related Code Files

### Files to Create
- `apps/api/src/modules/pending-knowledge/pending-knowledge.module.ts`
- `apps/api/src/modules/pending-knowledge/pending-knowledge.service.ts`
- `apps/api/src/modules/pending-knowledge/pending-knowledge.controller.ts`
- `apps/api/src/modules/pending-knowledge/pending-knowledge-capture.service.ts`
- `apps/api/src/modules/pending-knowledge/pending-knowledge-classifier.service.ts`
- `apps/api/src/modules/pending-knowledge/dto/create-pending-knowledge.dto.ts`
- `apps/api/src/modules/pending-knowledge/dto/list-pending-knowledge.dto.ts`
- `apps/api/src/modules/pending-knowledge/dto/approve-pending-knowledge.dto.ts`

### Files to Modify
- `apps/api/prisma/schema.prisma` — add `PendingKnowledge` model
- `apps/api/src/integrations/chatwoot/chatwoot-webhook.service.ts` — inject `PendingKnowledgeCaptureService`, call `tryCapture()` in `handleMessageCreated()`
- `apps/api/src/integrations/chatwoot/chatwoot.module.ts` — import `PendingKnowledgeModule`
- `apps/api/src/app.module.ts` — import `PendingKnowledgeModule`

### Frontend Files to Create
- `apps/web/src/app/(dashboard)/pending-knowledge/page.tsx` — list page with table
- `apps/web/src/app/(dashboard)/pending-knowledge/[id]/page.tsx` — detail/edit/review page
- `apps/web/src/components/pending-knowledge/pending-knowledge-table.tsx`
- `apps/web/src/components/pending-knowledge/pending-knowledge-review-sheet.tsx`
- `apps/web/src/lib/api/pending-knowledge.ts`

---

## Implementation Steps

1. **Add `PendingKnowledge` model to schema**
   ```prisma
   model PendingKnowledge {
     id                     String    @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
     organizationId         String    @map("organization_id") @db.Uuid
     chatwootConversationId String?   @map("chatwoot_conversation_id")
     question               String    @db.Text
     answer                 String    @db.Text
     system                 String?
     category               String?
     suggestedTitle         String?   @map("suggested_title")
     agentId                String?   @map("agent_id")
     agentName              String?   @map("agent_name")
     confidence             Float?
     status                 String    @default("pending")
     reviewedBy             String?   @map("reviewed_by") @db.Uuid
     reviewedAt             DateTime? @map("reviewed_at") @db.Timestamptz
     knowledgeBaseId        String?   @map("knowledge_base_id") @db.Uuid
     knowledgeChunkId       String?   @map("knowledge_chunk_id") @db.Uuid
     metadata               Json      @default("{}")
     createdAt              DateTime  @default(now()) @map("created_at") @db.Timestamptz
     updatedAt              DateTime  @updatedAt @map("updated_at") @db.Timestamptz

     organization   Organization   @relation(fields: [organizationId], references: [id], onDelete: Cascade)
     knowledgeBase  KnowledgeBase? @relation(fields: [knowledgeBaseId], references: [id], onDelete: SetNull)

     @@index([organizationId])
     @@index([status])
     @@index([system])
     @@index([createdAt])
     @@map("pending_knowledge")
   }
   ```
   Run: `npx prisma migrate dev --name add-pending-knowledge`

2. **Implement `pending-knowledge-classifier.service.ts`**
   - Use existing `ConversationAnalyzerService` pattern (Groq primary, Gemini fallback)
   - Prompt: "Given this Q&A pair, classify: system (COS/STM/SWM/unknown), category (FAQ/Standard/Custom), suggest a short title. Response JSON only."
   - Parse response, return `{ system, category, suggestedTitle, confidence }`
   - Timeout: 3s — return defaults on timeout

3. **Implement `pending-knowledge-capture.service.ts`**
   - `tryCapture(orgId, event)`: async, catches all errors internally
   - Logic:
     a. Only act if `event.message.senderType === 'agent'`
     b. Fetch last 10 messages for this conversation from `ChatwootMessage` table
     c. Find any bot message with `metadata.confidence < 0.6` (or `metadata.aiHandled = true`)
     d. If no low-confidence bot message → return (agent was always in control)
     e. Find last contact message before this agent reply → that's the question
     f. Skip if question length < 10 chars
     g. Vector search question against existing KB (threshold 0.85) → if found, skip
     h. Classify Q&A with classifier service
     i. Create `PendingKnowledge` record

4. **Implement `pending-knowledge.service.ts`**
   - `list(orgId, dto)`: paginated list with status/system/date filters
   - `findOne(orgId, id)`: single record
   - `update(orgId, id, dto)`: edit question/answer/category/suggestedTitle
   - `approve(orgId, id, reviewerId)`:
     - Call `KnowledgeBaseService.create()` with `sourceType='learned'`, `tags=[system]`, `category`
     - On success: update `PendingKnowledge.status='approved'`, `knowledgeBaseId`, `reviewedBy`, `reviewedAt`
   - `reject(orgId, id, reviewerId, reason)`: set status='rejected', store reason in `metadata.rejectReason`
   - `getStats(orgId)`: counts for pending / approved this week / rejected this week

5. **Implement `pending-knowledge.controller.ts`**
   - All routes under `/pending-knowledge`
   - `GET /pending-knowledge` — `@Roles('admin', 'agent')`
   - `GET /pending-knowledge/stats` — `@Roles('admin')`
   - `GET /pending-knowledge/:id` — `@Roles('admin', 'agent')`
   - `PATCH /pending-knowledge/:id` — `@Roles('admin')`
   - `PATCH /pending-knowledge/:id/approve` — `@Roles('admin')`
   - `PATCH /pending-knowledge/:id/reject` — `@Roles('admin')`

6. **Hook into Chatwoot webhook**
   - In `chatwoot-webhook.service.ts`, after storing message, add:
     ```typescript
     // Fire-and-forget, never await
     this.pendingKnowledgeCaptureService.tryCapture(orgId, event).catch(() => {});
     ```
   - Inject `PendingKnowledgeCaptureService` in constructor

7. **Frontend: Pending Knowledge list page**
   - Table columns: question (truncated 80 chars), system badge, agent name, created date, status chip
   - Filters: status tabs (Pending/Approved/Rejected), system select, date range
   - Click row → opens `ReviewSheet` (right panel)
   - Stats bar at top: "X pending · Y approved this week · Z rejected"

8. **Frontend: Review Sheet**
   - Read-only view: full question + agent answer
   - Edit mode: textarea for question, answer, category select, suggested title input
   - Buttons: "Approve" (green) / "Reject" (red, prompts for reason) / "Edit" toggle
   - After approval: row disappears from Pending tab, appears in Approved

---

## Todo List

- [ ] Add `PendingKnowledge` model to `schema.prisma`
- [ ] Run `prisma migrate dev`
- [ ] Implement `pending-knowledge-classifier.service.ts`
- [ ] Implement `pending-knowledge-capture.service.ts`
- [ ] Implement `pending-knowledge.service.ts` (CRUD + approve/reject)
- [ ] Implement `pending-knowledge.controller.ts`
- [ ] Create `pending-knowledge.module.ts`
- [ ] Register module in `app.module.ts`
- [ ] Hook `tryCapture()` into `chatwoot-webhook.service.ts`
- [ ] Import `PendingKnowledgeModule` in `chatwoot.module.ts`
- [ ] Frontend: list page + table component
- [ ] Frontend: review sheet with edit/approve/reject
- [ ] Frontend: add "Pending Knowledge" link to sidebar nav
- [ ] Test: send test webhook with low-confidence bot + agent reply, verify PendingKnowledge created
- [ ] Test: approve via API, verify KnowledgeBase record created + indexed

---

## Success Criteria

- Agent reply after bot low-confidence creates `PendingKnowledge` record automatically
- Duplicate questions (similarity > 0.85 to existing KB) are silently skipped
- Admin can approve → KB entry created + searchable within minutes
- Admin can reject with reason
- Admin can edit Q&A before approval
- Stats endpoint returns accurate weekly counts

---

## Risk Assessment

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| Low-confidence signal not stored on ChatwootMessage | MEDIUM | Verify where AI confidence is stored; fall back to checking if `senderType='bot'` message exists in conversation |
| False positives: agent replies that aren't knowledge (e.g., "OK noted") | MEDIUM | Minimum answer length filter (>50 chars) in capture service |
| LLM classifier timeout causes webhook slowdown | LOW | `tryCapture` is fire-and-forget (not awaited) |
| Approve creates duplicate KB if called twice | LOW | Check `status` before creating KB; return 409 if already approved |

---

## Security Considerations

- All endpoints require JWT + org scoping
- `tryCapture` silently discards all errors — no sensitive data leakage
- Reject reason stored in `metadata.rejectReason` (JSON) — sanitize for XSS if rendered in frontend

---

## Next Steps

- Consider periodic cleanup job: auto-reject `pending` records older than 30 days
- Future: ML model trained on approved/rejected patterns to improve auto-classification confidence
