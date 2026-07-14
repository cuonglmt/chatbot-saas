# Verify P2 — AI Engine, RAG & Knowledge Base

> Lượt kiểm chứng đối chiếu CODE THẬT (đọc `file:line`), không tin báo cáo mù quáng.
> Ngày: 2026-06-18. Phạm vi: BUG-P2-01 → P2-17 (ưu tiên CRITICAL+HIGH 01..09), bổ sung note cho MEDIUM liên quan.
> Verdict: ✅ CONFIRMED · ✏️ ADJUSTED · ❌ REFUTED.

## Bảng kết quả

| Bug | Mức | Verdict | Bằng chứng (code thật) |
|-----|-----|---------|------------------------|
| **P2-01** | CRITICAL | ✅ CONFIRMED (mô tả `file:line` hơi lệch) | `knowledge-chunk.service.ts:79` thực tế là vòng `createMany` với `...(chunk.embedding && { embedding: chunk.embedding as any })` (không phải `create()` đơn như báo cáo viết). NHƯNG kết luận đúng: generated client `KnowledgeChunkCreateInput`/`UncheckedCreateInput` (`.prisma/client/index.d.ts:35159-35185`) **KHÔNG có field `embedding`** (cột `Unsupported("vector(768)")` schema:266) → Prisma bỏ field → `embedding=NULL`. `vector-search.service.ts:133` lọc `AND kc.embedding IS NOT NULL` → KB tạo qua API không bao giờ trả về. Hai script chạy thật ghi vector bằng raw `::vector` (`import-notion-kb.ts:186`, `re-embed-with-context.ts:95`), `problem-store.service.ts:110-114` cũng raw → khẳng định Prisma typed-create không ghi được vector. |
| **P2-02** | CRITICAL | ✅ CONFIRMED | `full-text-search.service.ts:23` `TEXT_CONFIG='vietnamese'`, dùng ở dòng 80/81/89/90 `to_tsvector('vietnamese',…)`/`plainto_tsquery('vietnamese',…)`. Grep migrations: **không migration nào** tạo config `vietnamese` (`CREATE TEXT SEARCH CONFIGURATION`). Chỉ `scripts/setup-vietnamese-fts.sql:8-14` tạo (psql thủ công). DB mới chỉ chạy `prisma migrate` → query FTS ném `text search configuration "vietnamese" does not exist` mỗi lần gọi. |
| **P2-03** | CRITICAL | ✏️ ADJUSTED | Đúng: HNSW/GIN không nằm trong migration nào (grep migrations chỉ có `vector(768)` cột, không có `CREATE INDEX … hnsw/gin`). Index sống trong `scripts/setup-vector-indexes.sql` + `setup-vietnamese-fts.sql:32` (psql thủ công). → DB mới seq-scan, không đạt p95<50ms. Điều chỉnh: đây là vấn đề **ops/migration packaging** (giao thoa P8-03) chứ không phải lỗi logic trong file P2; mức CRITICAL hợp lý vì RAG không đạt NFR khi DB mới. |
| **P2-04** | HIGH | ✅ CONFIRMED | `HybridSearchService.search()` chỉ được tham chiếu ở `rag.module.ts:8,20,28` (đăng ký provider/export) và `hybrid-search.service.spec.ts` — **KHÔNG caller production** (grep toàn `src`). Luồng thật: `ChatService.chat()` gọi `vectorSearch.searchByText()` (chat.service.ts:93); `rag.controller.ts:39` gọi `vectorSearch.searchByText()`. Orchestrator reply qua `chat.chat()` (orchestrator.service.ts:148,231; router-agent:176). Fusion là RRF (`reciprocalRankFusion`, hybrid-search.service.ts:103-176, hằng `k=60`) **không phải 70/30** như spec 4.2. |
| **P2-05** | HIGH | ✅ CONFIRMED | `chat.service.ts:116-123` ngưỡng `0.75/0.5/0.3` hardcode; dòng 127 `.filter((c)=>c.similarity>0.4)` hardcode. Không đọc ConfigService. (rag.controller.ts:89 lặp lại `0.75/0.5` hardcode). Lệch yêu cầu "confidence threshold cấu hình được" PRD 4.2. |
| **P2-06** | HIGH | ✅ CONFIRMED | `full-text-search.service.ts` `FullTextSearchOptions` (13-18) chỉ có `departmentId/category` — **không** `system`/`excludeSystem`; WHERE (43-58) không filter tag system. Vector search CÓ (`vector-search.service.ts:94-104`). Khi bật hybrid (mọi option spread chung, hybrid-search.service.ts:55-68) FTS bỏ qua system → rò chunk hệ thống khác. (Hiện chưa rò vì hybrid chưa được gọi — xem P2-04.) |
| **P2-07** | HIGH | ✅ CONFIRMED | `embedding-generation.service.ts:175-196` `generateViaOllama` không kiểm `embedding.length===768` (chỉ log `${embedding.length}d` dòng 193). Gemini path (89-99) cũng không validate dimension trả về. Mismatch chỉ lộ ở `vector-search.service.ts:70-75` (validate khi search) hoặc khi ghi `::vector` → muộn. |
| **P2-08** | HIGH | ✅ CONFIRMED | `embedding-generation.service.ts:24` `requestCount=0` (in-memory), `:25` `DAILY_LIMIT=1500` hardcode, `:81` check `>=DAILY_LIMIT`, `:217-220` `resetRateLimit()` về 0. → sai khi multi-instance (đếm riêng từng process), reset khi restart, không cấu hình qua env. |
| **P2-09** | HIGH | ✅ CONFIRMED | `vector-search.service.ts:143` & `full-text-search.service.ts:97` dùng `$queryRawUnsafe` — raw SQL chạy NGOÀI RLS context (không `SET LOCAL`). Cách ly chỉ nhờ filter thủ công `kc.organization_id=$1`. `INNER JOIN knowledge_base kb` (vector:131, fts:85) **không** có `kb.organization_id=$1` → thiếu defense-in-depth ở bảng JOIN (dù kc đã scope; chunk.org_id = kb.org_id theo data nên thực tế không rò, nhưng thiếu lớp phòng thủ + lệ thuộc tính nhất quán dữ liệu). |
| P2-10 | MED | ✅ CONFIRMED | `chat.service.ts:196` fallback ``Dựa trên tài liệu hệ thống ${req.system}:`` — khi `req.system` undefined in ra "hệ thống undefined". |
| P2-11 | MED | ✅ CONFIRMED | `chat.service.ts:109` `topChunks[0]?.similarity > 0` — `undefined > 0` ⇒ `false` (code smell, hành vi đúng nhưng mơ hồ). |
| P2-12 | MED | ✅ CONFIRMED | `knowledge-chunk.service.ts:67-83` `$transaction([...map create])` = N insert riêng lẻ; embedding bị drop (như P2-01). |
| P2-13 | MED | ✅ CONFIRMED | `knowledge-base.service.ts:188` set `processingStatus = failedIndices.length===0 ? 'indexed' : 'processing'` → còn 1 chunk lỗi embedding ⇒ kẹt `'processing'` mãi, không 'failed'/retry. |
| P2-14 | MED | ✅ CONFIRMED | `visibility-filter.ts:29-32,49-61` dùng `organization/department/private/customer`; PRD 4.2 nói `private/team/public` → lệch từ ngữ. |
| P2-15 | MED | ✅ CONFIRMED | `visibility-filter.ts:77-79` `canDelete` chỉ check `admin || createdBy===userId`, **không** gọi `canAccess` (không kiểm `organizationId`) → agent xoá được doc của mình ở org khác nếu createdBy trùng (rủi ro thấp nhưng đúng mô tả). `allowedRoles` không tồn tại trong file → field chết. |
| P2-16 | MED | ✅ CONFIRMED | `system-detection.service.ts:141` `confidence = best.score >= 2 ? 'medium' : 'medium'` — cả 2 nhánh 'medium' (vô nghĩa). |
| P2-17 | MED | ✅ CONFIRMED | `rag.controller.ts:41` `minSimilarity: targetSystem ? 0.01 : minSimilarity` → khi có system, ngưỡng ~0.01 (gần tắt) → trả chunk gần như bất kỳ → nhiễu. |

## Tóm tắt CRITICAL/HIGH (mỗi bug 1 dòng)

- **BUG-P2-01: CONFIRMED** — Prisma `createMany` với `embedding as any` bị drop (client type không có field `embedding` cho cột `Unsupported(vector)`); embedding=NULL, vector-search lọc `IS NOT NULL` → KB qua API không bao giờ trả về. (Mô tả báo cáo ghi `create()` line 79 hơi lệch, thực là vòng createMany; kết luận đúng.)
- **BUG-P2-02: CONFIRMED** — `to_tsvector('vietnamese',…)` nhưng không migration nào tạo config `vietnamese`; chỉ script psql thủ công → FTS ném lỗi runtime trên DB mới.
- **BUG-P2-03: ADJUSTED** — HNSW/GIN không có trong migration, chỉ trong scripts psql thủ công → seq-scan/không đạt p95. Bản chất là ops/migration packaging (giao thoa P8-03), không phải lỗi logic file P2.
- **BUG-P2-04: CONFIRMED** — HybridSearch (RRF, không phải 70/30) không có caller production; cả ChatService lẫn RagController dùng vector thuần. Lệch spec 4.2.
- **BUG-P2-05: CONFIRMED** — Confidence threshold `0.75/0.5/0.3` và filter `>0.4` hardcode trong chat.service (lặp ở rag.controller); không cấu hình được.
- **BUG-P2-06: CONFIRMED** — Full-text search không hỗ trợ filter `system`/`excludeSystem` (vector có) → rò chéo hệ thống nếu bật hybrid.
- **BUG-P2-07: CONFIRMED** — `generateViaOllama`/Gemini không validate `length===768`; mismatch lộ muộn ở search/ghi vector.
- **BUG-P2-08: CONFIRMED** — Rate limit in-memory `DAILY_LIMIT=1500` hardcode, sai multi-instance, reset khi restart, không cấu hình.
- **BUG-P2-09: CONFIRMED** — Raw `$queryRawUnsafe` chạy ngoài RLS; `JOIN knowledge_base` thiếu `kb.organization_id` filter (thiếu defense-in-depth; chunk đã scope nên thực tế chưa rò).

## Ghi chú REFUTED / ADJUSTED nổi bật

- **Không có bug nào bị REFUTED** trong nhóm CRITICAL/HIGH (01–09) — tất cả khớp code thật.
- **P2-01 ADJUSTED nhẹ về câu chữ**: báo cáo nói "line 79 `prisma.knowledgeChunk.create({data:{embedding...}})`" — thực tế dòng 79 nằm trong `createMany` loop dạng `...(chunk.embedding && { embedding: chunk.embedding as any })`; còn `create()` đơn (dòng 29-41) **không** truyền embedding chút nào. Cả 2 đường đều không ghi được vector. Kết luận CRITICAL giữ nguyên, đã xác minh bằng generated type `.prisma/client/index.d.ts:35159-35185` (không có field `embedding`).
- **P2-03 ADJUSTED về phân loại**: là vấn đề đóng gói migration/ops (trùng P8-03), không phải lỗi trong source P2.
