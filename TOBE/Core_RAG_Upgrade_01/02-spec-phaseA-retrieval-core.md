# Spec — Phase A (P0): Retrieval Core

> **Trạng thái: ĐÃ DEPLOY + LIVE trên prod** (commit `46c760a` trên master; deploy 2026-07-12). Build pass; 24 test RAG/chat pass; full suite 531 pass.
> - W1 ✅ FTS system-filter (`full-text-search.service.ts`). W2 ✅ hybrid nhận `system` + mang `vectorSimilarity` (`hybrid-search.service.ts`). W3 ✅ ChatService hybrid + CRAG 3-nhãn + re-query (`chat.service.ts`, **file đã viết lại** — xem "Hiện trạng" là ảnh TRƯỚC khi làm) + test (`chat.service.spec.ts`). W4 ✅ không cần đổi wiring.
> - **W5 (điều chỉnh so với spec):** `KbQueryLog` **không có** field `metadata` → tín hiệu CRAG (label/shadow/requeries/retriever/conf/topSim) ghi qua **`logger.log('[CRAG] ...')`**, không migration.
> - **Cờ đang BẬT trên prod:** `RAG_HYBRID_ON_ANSWER=true`, `RAG_CRAG_GATE_ENABLED=true`, `RAG_CRAG_SHADOW=false` (active), `RAG_CRAG_REQUERY_MAX=1`. LLM chain = `nine` (Claude Sonnet 4.6 qua tunnel).
> - **Đã validate LIVE (nhóm 89804):** `correct`→trả lời grounded (tạo đơn topSim 0.702; ERP topSim 0.561 nhưng LLM-judge vẫn correct), `incorrect`→escalate, question không bị nuốt thành "No" (sau fix `classifyReply`, commit `46c760a`).



> Chi tiết triển khai. Nền: [01-plan.md](./01-plan.md). Phạm vi Upgrade_01 = P0–P2; **C1 oa_send tách Upgrade_02**.
> Nguyên tắc: không fine-tune · không bỏ người · fail-safe (gate lỗi → hành vi cũ) · mọi cờ default OFF, bật dần qua shadow-mode.

## Mục tiêu
1. **A1** — Đường answer dùng **hybrid retrieval (RRF vector+FTS)** thay vector thuần → bắt được mã đơn/từ khóa/tên hệ thống mà vector miss.
2. **A2** — Nâng LLM-gate từ **2 nhãn (`RELEVANCE: yes|no`)** → **3 nhãn kiểu CRAG (`correct|ambiguous|incorrect`)** + rubric Self-RAG (grounded), có **re-query 1 lần** khi ambiguous.
3. **A3** — Nhãn `incorrect` → **không bịa**, đi nhánh escalate + `needs-agent` sẵn có; feed `knowledge-gap`.

## Non-goals (Phase A)
- Không đụng ingest/chunking/embedding (đã ổn định ở 1024d).
- Không auto-approve KB (đó là Phase B).
- Không thêm agent/tool mới ở Tier-2 (đó là tham khảo P2).

---

## Hiện trạng (path:line) — ẢNH TRƯỚC KHI LÀM (đã triển khai xong; line-number bên dưới là của code CŨ, `chat.service.ts` nay đã viết lại)
- `apps/api/src/ai-engine/chat.service.ts:70` `ChatService.chat` — đường answer:
  - `:80` gọi `vectorSearch.searchByText(orgId, msg, {system, topK, minSimilarity:0.3})` (vector thuần).
  - `:105-113` confidence band theo **cosine top-chunk** (`KB_CONF_HIGH/MEDIUM/LOW`).
  - `:116-122` context = chunk có `similarity > 0.4`.
  - `:175-179` LLM-gate: dòng đầu `RELEVANCE: yes|no` → override confidence (`yes`→high, `no`→no_match). Không có tag → giữ band cosine.
  - `:212-239` `buildSystemPrompt` — chứa contract `RELEVANCE`.
- `apps/api/src/modules/rag/services/hybrid-search.service.ts` — `HybridSearchService.search`, RRF k=60; **`HybridSearchOptions` KHÔNG có `system`** (`:6-13`); **`HybridSearchResult` bỏ cosine `similarity`**, chỉ giữ RRF scores (`:15-26`, `:164-175`).
- `apps/api/src/modules/rag/services/full-text-search.service.ts` — `FullTextSearchService.search`, filter `organization_id` ✓ nhưng **KHÔNG filter `system` tag** (`:45-59`); có `is_active/indexed` (`:89-90`).
- `apps/api/src/orchestrator/services/orchestrator.service.ts` `deliver()` (hiện tại **`:581`**, trước là `:474` — dịch do commit `4f7938c` chèn luồng ask-to-create) — dùng `confidence`→`meetsBar`; `no_match`/thấp → private note + label `needs-agent` + `knowledge-gap` (nhánh escalate đã có, A3 tái dùng).

---

## Quyết định thiết kế

### D1 — Hybrid phải giữ nguyên tenant + system scope (bắt buộc, correctness)
FTS hiện thiếu filter `system` → route answer qua hybrid mà không vá sẽ **rò KB hệ thống khác**.
→ Thêm `system?`/`excludeSystem?` vào `FullTextSearchOptions` + `HybridSearchOptions`, và áp đúng logic system-tag như `vector-search.service.ts:99-124` (canonical: system + agnostic, loại system khác; non-canonical: exact match). Dùng chung `SYSTEM_CODES`.

### D2 — Mang cosine similarity xuyên qua hybrid (tương thích ngược)
`chat.service` cần cosine cho: band fallback (`:105`) + lọc context `>0.4` (`:117`) + `sources[].similarity` (`:195`) + `kbQueryLog.topScore` (`:96`).
→ Thêm field `vectorSimilarity: number` vào `HybridSearchResult` (lấy từ `SearchResult.similarity` của vector leg; chunk chỉ có từ FTS → `vectorSimilarity=0`). `chat.service` map hybrid→shape hiện có bằng `vectorSimilarity`. LLM-judge vẫn là tín hiệu chính, cosine chỉ phụ (đúng triết lý sẵn có).

### D3 — CRAG 3 nhãn thay 2 nhãn, giữ fail-safe
Contract mới dòng đầu: `RETRIEVAL: correct|ambiguous|incorrect`.
| Nhãn | Nghĩa | Hành động | confidence |
|---|---|---|---|
| `correct` | tài liệu trả lời được câu hỏi | trả lời bình thường | `high` |
| `ambiguous` | có liên quan nhưng chưa đủ/mơ hồ | **re-query 1 lần** (reformulate → search lại → judge lại); vẫn ambiguous → `medium` + có thể hỏi lại khách | `medium` |
| `incorrect` | tài liệu KHÔNG chứa thông tin | canned "không tìm thấy" + `[CREATE_TICKET]` | `no_match` |
- **Tương thích ngược:** nếu thiếu tag `RETRIEVAL:` **và** thiếu `RELEVANCE:` → giữ band cosine như cũ. Vẫn parse cả `RELEVANCE: yes|no` cũ (map yes→correct, no→incorrect) để rollback prompt an toàn.
- **Bỏ so với CRAG gốc:** T5 evaluator (thay bằng prompt), web-search (thay bằng re-query/escalate).

### D4 — Re-query chỉ tốn thêm LLM khi ambiguous
Re-query = 1 LLM call rẻ ("viết lại truy vấn tìm kiếm cho câu hỏi sau, chỉ trả về truy vấn"). Chặn bằng `RAG_CRAG_REQUERY_MAX` (default 1). Luồng `correct`/`incorrect` **không** phát sinh call thêm.

### D5 — Tất cả sau cờ, default OFF, shadow trước
- `RAG_HYBRID_ON_ANSWER=false` → vẫn vector thuần.
- `RAG_CRAG_GATE_ENABLED=false` → vẫn gate 2 nhãn cũ.
- **Shadow-mode:** khi bật gate, log cả nhãn 3-cấp lẫn hành vi cũ để so, trước khi cho nhãn điều khiển delivery (qua `RAG_CRAG_SHADOW=true`).

---

## Hạng mục công việc

### W1 — FTS: thêm system filter
`full-text-search.service.ts`
- Thêm `system?`, `excludeSystem?` vào `FullTextSearchOptions`.
- Nhân bản khối system-tag từ `vector-search.service.ts:99-124` (dùng `SYSTEM_CODES`, param hóa). Giữ `::uuid` casts.

### W2 — Hybrid: nhận system + mang cosine
`hybrid-search.service.ts`
- `HybridSearchOptions` += `system?`, `excludeSystem?` (đã `...searchOptions` truyền xuống cả 2 leg → chỉ cần thêm field + đảm bảo FTS nhận).
- `HybridSearchResult` += `vectorSimilarity: number`; trong `reciprocalRankFusion` lấy `(result as SearchResult).similarity ?? 0`.

### W3 — ChatService: route hybrid + CRAG gate
`chat.service.ts`
- Inject `HybridSearchService` (constructor) + `RAG_HYBRID_ON_ANSWER`, `RAG_CRAG_GATE_ENABLED`, `RAG_CRAG_REQUERY_MAX`, `RAG_CRAG_SHADOW`.
- `:80` — nếu hybrid ON: gọi `hybridSearch.search(orgId, msg, {system, topK, minSimilarity:0.3})` rồi map sang shape `{content, similarity: vectorSimilarity, knowledgeBaseId, ...}`; else giữ vector.
- `:135`,`:212` — `buildSystemPrompt`: đổi contract sang `RETRIEVAL: correct|ambiguous|incorrect` + thêm tiêu chí grounded ("chỉ 'correct' nếu câu trả lời bám hoàn toàn vào tài liệu").
- `:175-179` — parser 3 nhãn (D3), giữ nhánh `RELEVANCE` cũ để tương thích.
- **Re-query (ambiguous):** hàm mới `reformulateQuery(msg)` (1 LLM call), search lại + judge lại, tối đa `REQUERY_MAX`.
- Shadow-mode: log `{label, requeried, oldRelevance, confidence}` vào `kbQueryLog.metadata` (hoặc log line) nhưng chưa cho nhãn đổi delivery nếu `RAG_CRAG_SHADOW=true`.

### W4 — Module wiring (ĐÃ SẴN — không cần đổi)
- Đã verify: `apps/api/src/ai-engine/ai-engine.module.ts` **đã `imports: [RagModule]`**, và `apps/api/src/modules/rag/rag.module.ts` **đã `exports` `HybridSearchService` + `FullTextSearchService`**.
- → `ChatService` chỉ cần thêm `HybridSearchService` vào constructor (DI), **không cần sửa module nào**.

### W5 — Logging/metric
- `kbQueryLog`: thêm cột/`metadata` ghi `retriever` (vector|hybrid), `cragLabel`, `requeried`. (Nếu thêm cột → migration nhẹ; nếu dùng `metadata` JSON → không migration.)

---

## Cờ env mới (đề xuất, default OFF)
| Cờ | Default | Ý nghĩa |
|---|---|---|
| `RAG_HYBRID_ON_ANSWER` | `false` | đường answer dùng hybrid RRF thay vector thuần |
| `RAG_CRAG_GATE_ENABLED` | `false` | bật gate 3 nhãn (tắt = gate 2 nhãn cũ) |
| `RAG_CRAG_REQUERY_MAX` | `1` | số lần re-query khi ambiguous |
| `RAG_CRAG_SHADOW` | `true` | chấm nhãn nhưng chưa cho điều khiển delivery (chỉ log) |

---

## Rollout
1. Deploy code (mọi cờ OFF) → hành vi **y hệt hiện tại**, không rủi ro.
2. Bật `RAG_HYBRID_ON_ANSWER=true` trên 1 inbox pilot → so recall qua `kbQueryLog` + shadow-eval grade.
3. Bật `RAG_CRAG_GATE_ENABLED=true` + `RAG_CRAG_SHADOW=true` → thu log nhãn 3-cấp vs hành vi cũ vài ngày.
4. Đối chiếu shadow OK → `RAG_CRAG_SHADOW=false` (cho nhãn điều khiển) trên pilot → mở rộng.
**Rollback:** set cờ về OFF (không cần redeploy).

## Test plan
- **Unit:** parser 3 nhãn (correct/ambiguous/incorrect + thiếu tag + tag RELEVANCE cũ); RRF giữ `vectorSimilarity`; FTS system-filter (canonical/non-canonical/agnostic).
- **Integration (script kiểu `diag-recall.ts`):** bộ truy vấn tiếng Việt có nhãn vàng → so recall@k vector vs hybrid; so nhãn CRAG vs phán đoán người trên ~30 ca.
- **Tenant/system isolation:** query system=STM không được trả chunk SWM/COS qua FTS leg (test hồi quy cho W1).
- **Fail-safe:** LLM lỗi/timeout → vẫn trả canned degraded như hiện tại (không throw).

## Metric chấp nhận
- Recall@5 tiếng Việt (hybrid) ≥ vector thuần trên bộ mẫu.
- Tỉ lệ "bịa" (trả lời khi lẽ ra incorrect) → ~0 ở shadow.
- Latency P95 đường answer tăng ≤ ~300ms khi KHÔNG re-query (chỉ +FTS song song); re-query chỉ ở nhánh ambiguous.
- Không rò chunk chéo system (test W1 pass).

## Open decisions còn lại (cần chốt khi vào code)
1. `kbQueryLog`: thêm cột hay dùng `metadata` JSON? (đề xuất metadata → khỏi migration).
2. Ngưỡng cosine phụ cho từng nhãn khi LLM không cho tag (đề xuất giữ nguyên band `KB_CONF_*` hiện tại).
3. Câu prompt reformulate cho tiếng Việt (giữ ngắn, không đổi ngữ nghĩa) — chốt wording khi code.
