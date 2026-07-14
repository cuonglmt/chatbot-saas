# Review P2 — AI Engine, RAG & Knowledge Base

> Phạm vi: `apps/api/src/ai-engine/**`, `apps/api/src/modules/rag/**`, `apps/api/src/modules/knowledge-base/**`
> Chuẩn đối chiếu: `docs/REVIEW-PRD.md` (mục 3, 4.2, 5, 6). Review READ-ONLY (không sửa code).
> Ngày: 2026-06-18

## Tóm tắt tình trạng

Phần KB CRUD + visibility/RBAC + audit log được viết khá chắc và đúng multi-tenant (mọi query có `organizationId`, visibility filter rõ ràng). Tuy nhiên **lõi RAG hiện không hoạt động đúng như spec**: (1) đường tạo KB qua API ghi embedding qua Prisma trên cột `Unsupported("vector(768)")` nên embedding gần như chắc chắn bị bỏ rơi (chunk = NULL embedding → vector search không trả gì); (2) full-text dùng text-search config `'vietnamese'` chưa được tạo ở bất kỳ migration/script nào → query sẽ ném lỗi runtime; (3) **không có HNSW index lẫn GIN index** (file `scripts/setup-vector-indexes.sql` mà PRD yêu cầu không tồn tại) → sequential scan, không đạt p95 < 50ms; (4) `HybridSearchService` (70/30 / RRF) **không được gọi ở bất kỳ luồng production nào** — ChatService và RagController chỉ dùng vector thuần, nên yêu cầu "hybrid ~70/30" của PRD chưa được hiện thực trong đường chạy thật. ChatService có anti-hallucination prompt tốt nhưng confidence threshold bị hardcode (không cấu hình được như tiêu chí PRD).

Tổng: **3 CRITICAL, 6 HIGH, 8 MEDIUM, 5 LOW, 3 INFO**.

---

## Findings

### CRITICAL

- **[CRITICAL] `knowledge-chunk.service.ts:79` — embedding bị bỏ rơi khi tạo KB qua API (vector search rỗng).**
  `createMany()` ghi chunk bằng `prisma.knowledgeChunk.create({ data: { ... embedding: chunk.embedding as any } })`. Cột `embedding` là `Unsupported("vector(768)")` (schema.prisma:266). Prisma **không hỗ trợ ghi cột Unsupported qua data API** — giá trị sẽ bị bỏ qua (hoặc lỗi), để lại `embedding = NULL`. `problem-store.service.ts:26` ghi rõ điều này và dùng raw SQL `::vector` (dòng 110-111), `re-embed-with-context.ts:95` cũng dùng `UPDATE ... = $1::vector`. Hệ quả: KB tạo qua `KnowledgeBaseService.create()` có chunk NULL embedding, và `vector-search.service.ts:133` lọc `kc.embedding IS NOT NULL` nên **không bao giờ trả về các chunk này**. RAG thực tế dựa vào script re-embed thủ công thay vì luồng API.
  *Sửa:* ghi embedding bằng raw SQL trong transaction, ví dụ chèn chunk trước (lấy id) rồi `UPDATE knowledge_chunks SET embedding = $1::vector WHERE id = $2::uuid`, hoặc dùng `$executeRawUnsafe` INSERT có cast `::vector` như problem-store. Bổ sung test e2e xác nhận chunk có embedding sau create.

- **[CRITICAL] `full-text-search.service.ts:80-90` — text search config `'vietnamese'` không tồn tại → lỗi runtime.**
  Query dùng `to_tsvector('vietnamese', ...)` và `plainto_tsquery('vietnamese', ...)`. Không có migration/script nào `CREATE TEXT SEARCH CONFIGURATION vietnamese` (chỉ thấy tên trong comment schema.prisma và tên container trong docker-compose). `init-database.sql` chỉ tạo `vector`, `uuid-ossp`, `pg_trgm`. Postgres sẽ ném `text search configuration "vietnamese" does not exist` mỗi lần gọi. (Hiện che giấu được vì service này chưa được gọi ở luồng thật — xem HIGH bên dưới.)
  *Sửa:* tạo config `vietnamese` (thường dựa trên `simple` + `unaccent`) trong migration/`docker/postgres/init-database.sql`, hoặc đổi tạm về `'simple'`. Thêm test tích hợp chạy thật trên Postgres.

- **[CRITICAL] Thiếu HNSW + GIN index → không đạt NFR p95 < 50ms (PRD mục 4.2, 5; 8).**
  Migration tạo `knowledge_chunks` (20260513170000) chỉ có B-tree index trên `knowledge_base_id`, `organization_id`, `chunk_index` — **không có HNSW trên `embedding` (vector_cosine_ops)** và **không có GIN trên `to_tsvector(content)`**. File `scripts/setup-vector-indexes.sql` mà PRD (mục 4.8/8) viện dẫn **không tồn tại** trong repo. Vì vậy `kc.embedding <=> $::vector` (vector-search) và `to_tsvector(...) @@ ...` (full-text) đều seq-scan toàn bảng theo org. Ở quy mô 85+ org/180+ nhóm, p95 < 50ms là bất khả thi.
  *Sửa:* thêm migration tạo `CREATE INDEX ... USING hnsw (embedding vector_cosine_ops)` và `CREATE INDEX ... USING gin (to_tsvector('vietnamese', content))` (hoặc cột tsvector generated). Đưa vào quy ước `scripts/setup-vector-indexes.sql` như PRD yêu cầu.

### HIGH

- **[HIGH] `hybrid-search.service.ts` (toàn file) — Hybrid search không được sử dụng ở luồng production; lệch spec 70/30.**
  `HybridSearchService` chỉ được khai báo trong `rag.module.ts` và test; `grep` cho thấy không có caller thật. `ChatService.chat()` (chat.service.ts:93) và `RagController.search()` (rag.controller.ts:39) đều gọi `VectorSearchService.searchByText` (vector thuần). Vì vậy yêu cầu PRD "RAG hybrid ~70% vector + ~30% full-text" **chưa hiện thực trong đường chạy thật**. Ngoài ra cách fusion là RRF (rank-based, `1/(k+rank)`), **không phải** trọng số 70/30 như spec — cần làm rõ với chủ dự án xem RRF có được chấp nhận thay cho 70/30 không.
  *Sửa:* nối ChatService/RagController vào HybridSearchService; nếu giữ RRF thì cập nhật spec, hoặc bổ sung weighting 0.7/0.3 có cấu hình.

- **[HIGH] `chat.service.ts:116-123, 127` — Confidence threshold hardcode, không cấu hình được (vi phạm tiêu chí PRD 4.2).**
  Ngưỡng `0.75/0.5/0.3` và filter context `> 0.4` là magic number nhúng cứng. PRD: "confidence threshold đúng & **cấu hình được**". Không có biến env/config nào điều khiển.
  *Sửa:* đưa các ngưỡng vào ConfigService (vd `RAG_CONF_HIGH`, `RAG_CONF_MEDIUM`, `RAG_CONF_LOW`, `RAG_CONTEXT_MIN_SIM`), default giữ nguyên.

- **[HIGH] `full-text-search.service.ts:42-58` — Full-text KHÔNG lọc theo `system` (tag) và không filter `excludeSystem`.**
  Vector search hỗ trợ `system`/`excludeSystem` (vector-search.service.ts:94-104) nhưng full-text chỉ có `departmentId`/`category`. Nếu sau này bật hybrid, kết quả full-text sẽ rò nội dung hệ thống khác (COS/STM/SWM lẫn lộn), phá vỡ phân tách theo inbox/system mà ChatService dựa vào.
  *Sửa:* thêm filter `system = ANY(kb.tags)` / `NOT (... = ANY(kb.tags))` cho full-text, đồng bộ với vector search.

- **[HIGH] `embedding-generation.service.ts:175-196` — Đường Ollama không validate số chiều; mismatch chỉ bị phát hiện ở search.**
  `generateViaOllama` trả thẳng embedding (model mặc định `nomic-embed-text` có thể là 768 hoặc khác tuỳ build) mà không kiểm `length === outputDimensionality`. Nếu provider trả 1024d, dữ liệu vẫn được lưu (qua re-embed/raw) và chỉ ném lỗi muộn ở `vector-search.service.ts:71` ("Invalid embedding dimension"), hoặc lỗi ghi `::vector`. Spec yêu cầu cố định 768.
  *Sửa:* validate `embedding.length === this.outputDimensionality` ngay trong `generateViaOllama` (và Gemini), ném lỗi rõ ràng.

- **[HIGH] `embedding-generation.service.ts:25,81,209-220` — Rate limit theo bộ đếm in-memory, sai trong multi-instance và reset khi restart.**
  `requestCount`/`DAILY_LIMIT=1500` là biến instance; nhiều pod sẽ vượt giới hạn Gemini thật; `resetRateLimit()` thủ công và mất khi restart. Đồng thời `DAILY_LIMIT` không cấu hình được.
  *Sửa:* dùng Redis counter theo ngày (key có TTL), cho phép cấu hình hạn mức; hoặc dựa vào lỗi 429 + backoff thay vì tự đếm.

- **[HIGH] `vector-search.service.ts` & `full-text-search.service.ts` — Raw SQL chạy ngoài RLS context; an toàn nhờ filter thủ công nhưng dễ vỡ.**
  Các `$queryRawUnsafe` dùng connection Prisma không set `app.current_organization_id`, nên RLS (bật ở migration) **không bảo vệ** đường này; cách ly tenant hoàn toàn phụ thuộc filter `kc.organization_id = $1` viết tay. `vector-search` an toàn (luôn có org filter), nhưng nếu ai đó thêm query mới quên filter sẽ rò cross-tenant mà RLS không chặn được. Ngoài ra `JOIN knowledge_base kb` không có điều kiện `kb.organization_id = $1` (chỉ chunk được lọc) — hiện an toàn vì FK ràng chunk→kb cùng org, nhưng nên thêm để phòng thủ chiều sâu.
  *Sửa:* hoặc set `SET LOCAL app.current_organization_id` trong cùng transaction trước raw query (tận dụng RLS), hoặc thêm `AND kb.organization_id = $1` vào JOIN làm defense-in-depth.

### MEDIUM

- **[MEDIUM] `chat.service.ts:196` — Fallback message in ra `undefined`.**
  Khi LLM lỗi: `` `Dựa trên tài liệu hệ thống ${req.system}:` `` — `req.system` có thể `undefined` (resolve từ conversation chứ không phải `req.system`). Sẽ hiện "hệ thống undefined" cho khách.
  *Sửa:* dùng biến `system` đã resolve hoặc label thân thiện; bỏ nội suy raw.

- **[MEDIUM] `chat.service.ts:108-109` — `topScore` log sai khi similarity = 0.**
  `topScore: topChunks[0]?.similarity > 0 ? topChunks[0].similarity : null` — nếu mảng rỗng, `undefined > 0` = false → null (ổn), nhưng so sánh `undefined > 0` là code smell; nên dùng `?? null` rõ ràng.

- **[MEDIUM] `knowledge-chunk.service.ts:67-83` — `createMany` dùng `$transaction` với N create riêng lẻ (N+1 insert).**
  Mỗi chunk là 1 round-trip; tài liệu lớn (vài chục/trăm chunk) sẽ chậm. Đồng thời không ghi được embedding (xem CRITICAL).
  *Sửa:* gộp thành 1 INSERT nhiều hàng (raw SQL có `::vector`) hoặc `createManyAndReturn` cho phần non-vector + 1 UPDATE batch embedding.

- **[MEDIUM] `knowledge-base.service.ts:185-190` — Sai trạng thái khi một phần chunk lỗi embedding.**
  Khi `failedIndices.length > 0`, set `processingStatus = 'processing'` (kẹt mãi ở 'processing', không bao giờ tự thành 'indexed' và cũng không phải 'failed'). Không có cơ chế retry các index lỗi.
  *Sửa:* set `'failed'` (kèm `errorMessage`) hoặc enqueue job re-embed phần lỗi; tránh trạng thái treo.

- **[MEDIUM] `visibility-filter.ts` & PRD lệch định nghĩa visibility.**
  PRD 4.2 nêu visibility "private/team/public"; code dùng `organization/department/private/customer`. Mapping hợp lý (public≈organization, team≈department) nhưng cần thống nhất từ ngữ với spec; `customer` là loại bổ sung không có trong PRD — cần xác nhận.

- **[MEDIUM] `visibility-filter.ts:77-79` — `canDelete` không kiểm tra org/visibility cho agent.**
  `canDelete` trả true nếu `document.createdBy === context.userId` mà không gọi `canAccess` (không kiểm org). Thực tế controller `Delete` chỉ cho `admin` (knowledge-base.controller.ts:184) nên hiện không khai thác được, nhưng hàm util tự nó không an toàn nếu được tái dùng. `allowedRoles` (DTO create) cũng không được dùng ở bất kỳ đâu trong filter (dead field).
  *Sửa:* trong `canDelete` gọi `canAccess` trước; hoặc dùng `allowedRoles` hoặc bỏ field.

- **[MEDIUM] `system-detection.service.ts:140-141` — Nhánh confidence vô nghĩa.**
  `confidence = best.score >= 2 ? 'medium' : 'medium'` — luôn 'medium' bất kể điều kiện. Logic ý định (score thấp → 'low'?) bị vô hiệu.
  *Sửa:* viết lại bảng quyết định confidence cho đúng ý đồ (vd score=1 & winner rõ → 'low'/'medium' tuỳ thiết kế).

- **[MEDIUM] `rag.controller.ts:41` — Khi có `targetSystem`, ép `minSimilarity = 0.01` (gần như tắt ngưỡng).**
  Khi đã lọc theo system, ngưỡng tương đồng hạ xuống 0.01 → trả gần như mọi chunk cùng system, kể cả rất ít liên quan. Có thể tạo nhiễu/hallucination khi feed vào prompt.
  *Sửa:* giữ ngưỡng tối thiểu hợp lý (vd 0.2–0.3) ngay cả khi đã lọc system, cho cấu hình.

### LOW

- **[LOW] `chunking.service.ts:24-41` — Cắt chunk theo token gpt-tokenizer, có thể cắt giữa từ/câu tiếng Việt.**
  Không tách theo ranh giới câu/đoạn; tiếng Việt nhiều dấu có thể bị cắt ngữ nghĩa. PRD yêu cầu "preprocessing tiếng Việt" — hiện **không thấy preprocessing tiếng Việt nào** (không normalize dấu, không tách câu). Để LOW vì vẫn chạy được nhưng ảnh hưởng chất lượng.

- **[LOW] `chunking.service.ts:54-57` — `estimateChunkCount` lặp lại magic default `512/128` thay vì dùng hằng số lớp.**

- **[LOW] `chat.service.ts:151` — Lịch sử hội thoại cắt `slice(-6)` magic number, không cấu hình; role cast `as` không validate `system` role lẫn vào history.**

- **[LOW] `mock-ai.service.ts` — Service mock còn tồn tại, không có guard ngăn dùng ở prod ngoài env `AI_MOCK_MODE`.** Cần đảm bảo không lẫn vào luồng thật (PRD 4.7 cùng tinh thần). Hiện không thấy ai inject MockAiService trong P2 — nên xác nhận nó còn cần thiết.

- **[LOW] `chat.service.ts:177-181` — Parse tag `[CREATE_TICKET]` bằng regex trên free-text LLM; mong manh.** Nếu mô hình đặt tag không đúng format sẽ miss; nên dùng tool-calling/structured output.

### INFO

- **[INFO] `chat.service.ts:70` / `conversation-analyzer.service.ts:129` — Org mặc định `00000000-...` cho log AI khi thiếu orgId.** Chấp nhận được cho log, nhưng nên ghi chú để không nhầm là dữ liệu tenant thật.
- **[INFO] Test coverage:** có spec cho `chunking`, `embedding-generation`, `vector-search`, `hybrid-search`. **Thiếu test cho:** `chat.service` (RAG→prompt→fallback, confidence), `conversation-analyzer` (parse/segmentation), `full-text-search`, `knowledge-base.service` (visibility/RBAC/create-embedding), `visibility-filter`. Mục tiêu PRD ≥80% service layer chưa đạt ở phần lắp ráp RAG/KB.
- **[INFO] `conversation-analyzer.service.ts`** — chuỗi fallback LLM (primary→fallback→gemini→keyword) thiết kế tốt, fail-open đúng tinh thần PRD mục 3.5; multi-issue extraction khớp spec 4.2.

---

## Top 3 rủi ro lớn nhất

1. **Embedding không được ghi qua luồng tạo KB API** (`knowledge-chunk.service.ts:79`): chunk có `embedding = NULL` → vector search trả rỗng → RAG thực chất không hoạt động nếu không chạy script re-embed thủ công. Đây là lỗi chặn cốt lõi của P2.
2. **Text-search config `'vietnamese'` chưa được tạo** (`full-text-search.service.ts:80`): mọi full-text query sẽ ném lỗi runtime; chỉ "ẩn" được vì hybrid/full-text chưa nối vào luồng thật.
3. **Thiếu HNSW + GIN index** (không có `scripts/setup-vector-indexes.sql`): seq-scan, không thể đạt NFR p95 < 50ms ở quy mô mục tiêu; rủi ro vận hành khi lượng KB tăng.

(Đi kèm: Hybrid 70/30 chưa thực sự được dùng ở production — lệch trực tiếp spec 4.2.)

---

## Câu hỏi mở / cần chủ dự án xác nhận

1. RAG production hiện chạy vector thuần (qua ChatService) hay dự kiến chuyển sang HybridSearchService? Nếu hybrid, chấp nhận RRF hay bắt buộc trọng số 70/30 như PRD?
2. Embedding production dùng Ollama `nomic-embed-text` hay container `vietnamese-embedding` (docker-compose)? Cần khớp 768-dim và có endpoint phù hợp (`generateViaOllama` gọi `/api/embed` kiểu Ollama, không phải TEI).
3. Visibility: `customer` scope có nằm trong yêu cầu sản phẩm không (PRD chỉ nêu private/team/public)? `allowedRoles` có dự định dùng không?
4. Index vector/full-text dự kiến đặt ở migration hay ở `scripts/setup-vector-indexes.sql` (theo PRD)? Cần thống nhất nơi đặt để tránh drift.
5. `mock-ai.service.ts` còn cần giữ không, hay đã thay hoàn toàn bằng ChatService thật?
