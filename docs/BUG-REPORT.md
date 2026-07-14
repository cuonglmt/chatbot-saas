# Bug Report — Multi-Tenant AI Chatbot SaaS

> **Nguồn:** tổng hợp từ 8 báo cáo review trong `reviews/P1..P8`, đối chiếu chuẩn `docs/REVIEW-PRD.md`.
> **Ngày lập:** 2026-06-18.
> **Cách đọc:** mỗi bug có mã `BUG-Px-NN`, mức độ, vị trí (`file:line`), mô tả, tác động, đề xuất sửa, và **trạng thái xác minh** (điền ở Mục "Lượt revise" cuối tài liệu sau khi đối chiếu code thật).
> **Quy ước mức độ:** `CRITICAL` (chặn/bảo mật nghiêm trọng) · `HIGH` · `MEDIUM` · `LOW` · `INFO`.
> **Trạng thái xác minh:** ✅ CONFIRMED (đúng) · ✏️ ADJUSTED (đúng nhưng cần chỉnh mô tả/mức độ) · ❌ REFUTED (không phải bug) · ⏳ chưa kiểm.

---

## 0. Tổng quan & chủ đề xuyên suốt

| Phần | CRIT | HIGH | MED | LOW | INFO |
|------|:----:|:----:|:---:|:---:|:----:|
| P1 Auth/Tenancy | 4 | 5 | 6 | 5 | 3 |
| P2 AI/RAG/KB | 3 | 6 | 8 | 5 | 3 |
| P3 Orchestrator/Queue | 1 | 4 | 6 | 5 | 3 |
| P4 Chatwoot/Zalo | 0 | 6 | 9 | 7 | 5 |
| P5 Jira | 2 | 5 | 7 | 5 | 3 |
| P6 Business modules | 3 | 6 | 9 | 6 | 4 |
| P7 Frontend | 0 | 2 | 7 | 7 | 5 |
| P8 Data layer | 2 | 4 | 4 | 4 | — |

**4 chủ đề xuyên suốt (nhiều phần độc lập cùng chỉ ra):**
- **T1 — RLS hỏng & multi-tenancy chỉ còn ở app-layer.** Sai tên biến session (`app.current_tenant` vs `app.current_organization_id`), set session var trên connection pool dùng chung, 9 bảng tenant-scoped chưa bật RLS. (P1, P8 + IDOR ở P4/P5/P6).
- **T2 — RAG chưa chạy đúng.** Embedding bị Prisma drop khi tạo KB qua API; thiếu HNSW/GIN; FTS config `vietnamese` chưa tạo; HybridSearch không được gọi. (P2, P8).
- **T3 — Idempotency & double-create.** Orchestrator re-extract issue mỗi flush; job timeout < LLM timeout; Jira webhook không dedup + signature guard fallback sai. (P3, P5).
- **T4 — Refresh token.** Backend không rotation/không revoke; frontend lưu localStorage. (P1, P7).

---

## P1 — Auth, Multi-tenancy & Core Infrastructure

### CRITICAL
- **BUG-P1-01 [CRITICAL]** `common/services/prisma.service.ts:38-54` — RLS context không bao giờ set: middleware Prisma đọc `cls.get('tenantId')` nhưng nơi khác chỉ set `organizationId`; lại set `app.current_tenant` trong khi policy dùng `app.current_organization_id`. → nhánh no-op + sai key. **Tác động:** RLS không nhận context. **Sửa:** thống nhất 1 key, dùng `set_config(..., true)` transaction-local trong cùng tx với query.
- **BUG-P1-02 [CRITICAL]** `common/middleware/tenant-context.middleware.ts:68-84` — `SET app.current_organization_id` trên connection pool dùng chung → query sau có thể chạy connection khác → mất context hoặc kế thừa context request trước (rò rỉ cross-tenant). **Sửa:** transaction-local `set_config(...,true)`, không set session var rời rạc trên pool.
- **BUG-P1-03 [CRITICAL]** `prisma/migrations/...` — RLS chỉ bật trên `knowledge_chunks` (`20260513170000_enhance_knowledge_base_for_rag/migration.sql:44-61`); các bảng tenant khác không có RLS. (Giao thoa BUG-P8-01/02). **Sửa:** bật RLS + policy cho mọi bảng có `organizationId`.
- **BUG-P1-04 [CRITICAL]** `modules/auth/auth.service.ts:105-126` + `auth.controller.ts:29-36` — Refresh token KHÔNG rotation, không revoke, không lưu. Token lộ = chiếm quyền 7 ngày, không thu hồi kể cả đổi mật khẩu. **Sửa:** lưu hash refresh token theo `jti`, rotation + reuse-detection, revoke khi đổi pass/logout.

### HIGH
- **BUG-P1-05 [HIGH]** `common/middleware/tenant-context.middleware.ts:96-146` — Lấy `organizationId` bằng `decodeJwt()` KHÔNG verify chữ ký; `@CurrentOrganization` đọc `req.organizationId` (set từ token chưa verify) → kẻ tấn công chế JWT đặt `org` tùy ý. **Sửa:** lấy org từ `req.user` sau guard, hoặc `JwtService.verify`.
- **BUG-P1-06 [HIGH]** `tenant-context.middleware.ts:116-127` — Cho phép override org qua header `x-organization-id`/query `organization_id` cho mọi request → bề mặt IDOR nếu endpoint không qua JwtStrategy. **Sửa:** chỉ chấp nhận header/query org trên route service-to-service khai báo tường minh + API-key/HMAC.
- **BUG-P1-07 [HIGH]** `auth.service.ts:27` + `user-password.service.ts:7` — bcrypt cost = 10, dưới yêu cầu PRD (≥12). **Sửa:** `BCRYPT_COST` env mặc định 12, thống nhất 1 chỗ.
- **BUG-P1-08 [HIGH]** `main.ts` — Thiếu `helmet` (CSP/HSTS/X-Frame-Options); app serve SPA + Swagger ở prod. **Sửa:** thêm helmet; cân nhắc tắt Swagger prod.
- **BUG-P1-09 [HIGH]** `app.module.ts:94-104` — `RolesGuard` KHÔNG đăng ký global; chỉ controller tự `@UseGuards(RolesGuard)` mới có RBAC → controller quên thì `@Roles` vô hiệu → leo thang đặc quyền. **Sửa:** đăng ký `RolesGuard` ở `APP_GUARD` (sau JwtAuthGuard).

### MEDIUM
- **BUG-P1-10 [MEDIUM]** `users.controller.ts:83-92` + `users.service.ts:130-131` — `agent` gọi được `PATCH /users/:id`, chỉ chặn đổi `role`; agent tự đổi `departmentId` của mình. **Sửa:** tách self-service khỏi admin update.
- **BUG-P1-11 [MEDIUM]** `users.service.ts:140-143` — `update` dùng `data: dto` trực tiếp (mass-assign rủi ro); `where` thiếu `organizationId` (không atomic). **Sửa:** map field tường minh + thêm org vào where.
- **BUG-P1-12 [MEDIUM]** `auth.service.ts:154-156` — `generateSlug` có thể tạo slug rỗng/trùng; không bắt P2002 → 500. **Sửa:** đảm bảo unique + fallback + bắt P2002.
- **BUG-P1-13 [MEDIUM]** `common/guards/api-key.guard.ts:14-20` — Fail-open "allow in development"; so sánh `!==` không timing-safe. **Sửa:** fail-closed + `timingSafeEqual`.
- **BUG-P1-14 [MEDIUM]** `auth.service.ts:114-123` — Refresh endpoint tự build payload, lệch `generateTokens` (payload drift). **Sửa:** gom `signAccessToken(user)`.
- **BUG-P1-15 [MEDIUM]** `tenant-context.middleware.ts:30-43` — Validate org = 1 query DB/req trùng với JwtStrategy → 2 round-trip/req auth, ảnh hưởng p95. **Sửa:** bỏ kiểm tra trùng hoặc cache ngắn.

### LOW/INFO
- **BUG-P1-16 [LOW]** `main.ts:86-89` — SPA fallback `sendFile` không xử lý lỗi index.html thiếu.
- **BUG-P1-17 [LOW]** `health.controller.ts` — `/health/detail` `@Public()` lộ uptime + DB latency.
- **BUG-P1-18 [LOW]** `auth.controller.ts:21-27` — Login throttle theo IP, không lockout theo account (credential-stuffing).
- **BUG-P1-19 [LOW]** `update-user.dto.ts:14-16`/`create-user.dto.ts:15` — `@IsEnum([...])` mảng literal thay vì enum thật.
- **BUG-P1-20 [LOW]** `prisma.service.ts:20-30` — Log `e.query` slow query có thể chứa giá trị nhạy cảm.
- **BUG-P1-21 [INFO]** Audit log thiếu cover login/logout/refresh + org settings.
- **BUG-P1-22 [INFO]** Không có test cho auth/tenant (cross-tenant, RBAC, refresh).
- **BUG-P1-23 [INFO]** `@CurrentOrganization` đọc `req.organizationId` (chưa verify) khác `req.user.organizationId` — dùng không nhất quán.

---

## P2 — AI Engine, RAG & Knowledge Base

### CRITICAL
- **BUG-P2-01 [CRITICAL]** `knowledge-chunk.service.ts:79` — `prisma.knowledgeChunk.create({data:{embedding...}})` trên cột `Unsupported("vector(768)")` (schema.prisma:266) → Prisma bỏ qua → `embedding=NULL`; `vector-search.service.ts:133` lọc `IS NOT NULL` → KB tạo qua API không bao giờ trả về. **Sửa:** ghi embedding bằng raw SQL `::vector` trong transaction như `problem-store.service.ts:110`.
- **BUG-P2-02 [CRITICAL]** `full-text-search.service.ts:80-90` — `to_tsvector('vietnamese',...)` nhưng không migration/script nào tạo config `vietnamese` → lỗi runtime mỗi lần gọi. **Sửa:** tạo config `vietnamese` (simple+unaccent) hoặc tạm `'simple'`.
- **BUG-P2-03 [CRITICAL]** Thiếu HNSW + GIN index (`knowledge_chunks` chỉ B-tree; `scripts/setup-vector-indexes.sql` được PRD viện dẫn — xem P8 về vị trí thật) → seq-scan, không đạt p95<50ms. **Sửa:** thêm migration HNSW (vector_cosine_ops) + GIN.

### HIGH
- **BUG-P2-04 [HIGH]** `hybrid-search.service.ts` — HybridSearch (70/30) KHÔNG được gọi ở luồng production; ChatService + RagController dùng vector thuần; fusion là RRF không phải 70/30. Lệch spec 4.2. **Sửa:** nối vào luồng thật hoặc cập nhật spec.
- **BUG-P2-05 [HIGH]** `chat.service.ts:116-123,127` — Confidence threshold `0.75/0.5/0.3` + filter `>0.4` hardcode, PRD yêu cầu cấu hình được. **Sửa:** đưa vào ConfigService.
- **BUG-P2-06 [HIGH]** `full-text-search.service.ts:42-58` — Full-text không filter `system`/`excludeSystem` (vector search có) → rò nội dung hệ thống khác nếu bật hybrid. **Sửa:** thêm filter system đồng bộ vector.
- **BUG-P2-07 [HIGH]** `embedding-generation.service.ts:175-196` — `generateViaOllama` không validate `length===768`; mismatch chỉ lộ muộn ở search. **Sửa:** validate dimension trong Ollama + Gemini.
- **BUG-P2-08 [HIGH]** `embedding-generation.service.ts:25,81,209-220` — Rate limit in-memory (`DAILY_LIMIT=1500`) sai multi-instance + reset khi restart + không cấu hình. **Sửa:** Redis counter TTL hoặc dựa 429+backoff.
- **BUG-P2-09 [HIGH]** `vector-search.service.ts` & `full-text-search.service.ts` — Raw SQL chạy ngoài RLS context, cách ly chỉ nhờ filter thủ công; `JOIN knowledge_base kb` không có `kb.organization_id=$1`. **Sửa:** SET LOCAL org trong tx hoặc thêm org filter cho JOIN (defense-in-depth).

### MEDIUM
- **BUG-P2-10 [MEDIUM]** `chat.service.ts:196` — Fallback in `undefined` ("hệ thống undefined").
- **BUG-P2-11 [MEDIUM]** `chat.service.ts:108-109` — `topScore` so sánh `undefined > 0` code smell.
- **BUG-P2-12 [MEDIUM]** `knowledge-chunk.service.ts:67-83` — `$transaction` N create riêng lẻ (N+1 insert) + không ghi được embedding.
- **BUG-P2-13 [MEDIUM]** `knowledge-base.service.ts:185-190` — Chunk lỗi embedding → kẹt `processingStatus='processing'` mãi (không 'failed'/retry).
- **BUG-P2-14 [MEDIUM]** `visibility-filter.ts` — Visibility code (`organization/department/private/customer`) lệch PRD (private/team/public); cần thống nhất từ ngữ.
- **BUG-P2-15 [MEDIUM]** `visibility-filter.ts:77-79` — `canDelete` không gọi `canAccess` (không kiểm org); `allowedRoles` là dead field.
- **BUG-P2-16 [MEDIUM]** `system-detection.service.ts:140-141` — `confidence = best.score>=2 ? 'medium' : 'medium'` luôn 'medium' (nhánh vô nghĩa).
- **BUG-P2-17 [MEDIUM]** `rag.controller.ts:41` — Khi có `targetSystem` ép `minSimilarity=0.01` (gần tắt ngưỡng) → nhiễu/hallucination.

### LOW/INFO
- **BUG-P2-18 [LOW]** `chunking.service.ts:24-41` — Cắt theo token, không theo ranh giới câu; KHÔNG thấy preprocessing tiếng Việt nào (PRD yêu cầu).
- **BUG-P2-19 [LOW]** `chunking.service.ts:54-57` — Magic default `512/128` lặp.
- **BUG-P2-20 [LOW]** `chat.service.ts:151` — `slice(-6)` magic; role cast `as` không validate.
- **BUG-P2-21 [LOW]** `mock-ai.service.ts` — Service mock không guard prod ngoài `AI_MOCK_MODE`.
- **BUG-P2-22 [LOW]** `chat.service.ts:177-181` — Parse `[CREATE_TICKET]` bằng regex trên free-text LLM, mong manh.
- **BUG-P2-23 [INFO]** Org mặc định `00000000-...` cho AI log khi thiếu orgId.
- **BUG-P2-24 [INFO]** Thiếu test: chat.service, conversation-analyzer, full-text-search, knowledge-base.service, visibility-filter.

---

## P3 — Orchestrator, Problem Store & Queue

### CRITICAL
- **BUG-P3-01 [CRITICAL]** `orchestrator.service.ts:88-112` (+195-213) — Segmentation chạy trên TOÀN cửa sổ 15 tin mỗi flush, không cờ idempotency → flush lặp re-extract issue cũ; dedup vùng xám (cosine<0.85, không refcode) trượt → `action='new'` → tạo Problem + ticket Jira trùng. **Sửa:** segmentation chỉ trên batch `ids` vừa flush, hoặc guard idempotency theo conversation/issue.

### HIGH
- **BUG-P3-02 [HIGH]** `queue-config.service.ts:59` vs `router-agent.service.ts:112` — Job timeout 30s < LLM router timeout 60s → Bull giết job giữa pipeline → retry chạy lại side-effect đã persist → nhân đôi ticket/problem. **Sửa:** nâng timeout job `process-message` > tổng thời gian xử lý.
- **BUG-P3-03 [HIGH]** `orchestrator.service.ts:195-213` — `createTicket`+`store.create`+`linkTicket` không nguyên tử; lỗi giữa chừng → ticket Jira mồ côi (không Problem để dedup) → flush sau tạo ticket mới. **Sửa:** tạo Problem trước (ticketId=null) rồi ticket rồi link; hoặc compensating.
- **BUG-P3-04 [HIGH]** `orchestrator.service.ts:99-112` — Segmentation (LLM tốn kém) chạy MỌI flush, không gate `isEnabled()`, không chặn batch chỉ chứa tin agent/bot. **Sửa:** return sớm nếu batch không có tin `senderType='contact'`.
- **BUG-P3-05 [HIGH]** `orchestrator.service.ts:231-236` — Reply RAG `chat.chat` mỗi issue không bọc try/catch riêng; lỗi RAG sau khi đã tạo ticket → issue bị bỏ, reply thiếu mã ticket dù ticket đã tạo. **Sửa:** tách try/catch, vẫn push reply mặc định + ticket key.

### MEDIUM
- **BUG-P3-06 [MEDIUM]** `orchestrator.service.ts:255-281` — Gating dùng `Math.min(confidences)` → 1 issue thấp kéo cả batch escalate. **Sửa:** xác nhận chủ đích/đổi per-issue.
- **BUG-P3-07 [MEDIUM]** `orchestrator.service.ts:57,25-30` — `AI_CONFIDENCE_THRESHOLD=0.70` trùng `medium=0.7`, `>=` → medium auto-reply; `CONFIDENCE_SCORE` hardcode.
- **BUG-P3-08 [MEDIUM]** `message-buffer.service.ts:248-258` + `processor:43` — `drainIfReady` ready nhưng meta null (TTL hết) → batch bỏ im lặng, mất tin. **Sửa:** fallback enqueue/log warn.
- **BUG-P3-09 [MEDIUM]** `reference-code.util.ts:8` — Regex `\b\d{6,}\b` bắt mọi số ≥6 chữ số (SĐT/mã đơn) → false-positive append/reopen. **Sửa:** chỉ coi prefix (DO/DI/ST/THP/PO) là refcode mạnh.
- **BUG-P3-10 [MEDIUM]** `ticket-agent.service.ts:139` — `conversationId=null` cố ý né `@@unique` → orchestrator mất unique-guard DB cho ticket. **Sửa:** guard bù ở tầng Problem.
- **BUG-P3-11 [MEDIUM]** `router-agent.service.ts:188` — Nhiều tool_calls + return sớm (escalate/smalltalk) → tool_call_id khác không có message `tool` tương ứng. **Sửa:** xử lý 1 tool_call/lần.

### LOW/INFO
- **BUG-P3-12 [LOW]** `orchestrator.service.ts:296-310` — `updateMetrics` read-modify-write `aiConfidenceAvg` không nguyên tử (race nhẹ).
- **BUG-P3-13 [LOW]** `ticket-scheduler.service.ts:222-230` — Nhánh `else if issues.length===0` dead code (đã continue ở 161-165).
- **BUG-P3-14 [LOW]** `queue-config.service.ts:86-88` — Bull Board pass mặc định `'change-me'`/`admin`; nếu enabled mặc định true → lộ dashboard.
- **BUG-P3-15 [LOW]** `orchestrator.service.ts:74,133` — `customerName` fallback dùng làm `userMessage` cho router khi batch rỗng.
- **BUG-P3-16 [LOW]** `reference-code.util.ts` vs `ticket-scheduler.service.ts:276` — Regex refcode trùng lặp 2 nơi.
- **BUG-P3-17 [INFO]** Ghi nhận đã xử lý đúng: vector raw `::vector`, `findSimilar` scope customerId/conversationId, `decide()` đúng spec, reopen graceful, scheduler `notIn AI_ENABLED_INBOXES` (kiểu String khớp — KHÔNG phải bug), Lua atomic + unique jobId.
- **BUG-P3-18 [INFO]** `OrchestratorJob.chatwootInboxId:number` vs DB `String` — không gây bug nhưng kiểu không nhất quán.

---

## P4 — Chatwoot & Zalo Integrations

### HIGH
- **BUG-P4-01 [HIGH]** `chatwoot/dto/chatwoot-webhook-event.dto.ts:11-16,143-159` + `main.ts:18-25` — DTO `event` `@IsEnum` 4 giá trị + `conversation`/`inbox_id` bắt buộc, với `ValidationPipe({forbidNonWhitelisted:true})` toàn cục → payload Chatwoot thật (field thừa, event ngoài enum như `contact_updated`) bị **reject 400 trước handler** → mất tin. **Sửa:** nới DTO/`forbidNonWhitelisted` cục bộ cho route webhook; `event` `@IsString`. **(Cần kiểm chứng trên payload thật.)**
- **BUG-P4-02 [HIGH]** `chatwoot-webhook.service.ts:112-123` — `extractOrganizationId` ném khi `inbox_id` không có mapping → controller nuốt thành 200 → mọi inbox chưa map bị bỏ tin im lặng. **Sửa:** phân biệt inbox lạ vs lỗi thật + metric/alert.
- **BUG-P4-02b [HIGH]** `chatwoot-conversation.service.ts:27,88` & `chatwoot-message.service.ts:37,138` — `chatwootConversationId`/`chatwootMessageId` unique GLOBAL, không kèm `organizationId`; `findByChatwootId` không lọc org → nhiều account Chatwoot → đọc/ghi đè cross-tenant. **Sửa:** unique composite `(organizationId, chatwootConversationId)`; mọi find/upsert kèm org.
- **BUG-P4-03 [HIGH]** `chatwoot-sync.controller.ts:23-66` — Luồng sync KHÔNG gọi `SyncLockService.acquireLock` (service tồn tại nhưng không acquire) → vẫn chạy trùng song song. **Sửa:** bọc sync trong acquire/release (try/finally).
- **BUG-P4-04 [HIGH]** Test — Không có file test nào trong `chatwoot/**` và `zalo/**` (vùng rủi ro cao: Lua race, HMAC, idempotency, fail-open).

### MEDIUM
- **BUG-P4-05 [MEDIUM]** `chatwoot-webhook.service.ts:130-160` — `handleMessageCreated` truy cập `conversation.contact`/`id` không guard null sâu → TypeError → nuốt thành 200, mất tin.
- **BUG-P4-06 [MEDIUM]** `zalo-webhook.controller.ts:59-65` — Verify chữ ký chỉ chạy khi có header signature; thiếu header ⇒ bỏ qua verify (chấp nhận request giả). **Sửa:** fail-closed khi đã cấu hình `oaSecret`.
- **BUG-P4-07 [MEDIUM]** `zalo-webhook.controller.ts:232-240` — `verifySignature` dùng `JSON.stringify(body)` (không phải raw body) → chữ ký hợp lệ vẫn fail; dựa try/catch cho so sánh độ dài. **Sửa:** dùng `req.rawBody` + so sánh độ dài trước `timingSafeEqual`.
- **BUG-P4-08 [MEDIUM]** `sla-metrics.controller.ts:24-26` — `inboxId` nội suy vào `$queryRawUnsafe` (đã sanitize chữ số nhưng pattern rủi ro). **Sửa:** dùng bind param.
- **BUG-P4-09 [MEDIUM]** `chatwoot-message.service.ts:124-145` + `conversations.controller.ts:74-78` — Query message chỉ theo `conversationId`, không kèm `organizationId` (service không tự bảo vệ).
- **BUG-P4-10 [MEDIUM]** `chatwoot-sync-all.service.ts:43,97-101` — `totalMessages` const=0 không cộng dồn → `messagesSync` luôn 0.
- **BUG-P4-11 [MEDIUM]** `chatwoot-sync-all.service.ts:88-101` — `completeSyncExecution` ghi `conversationsSync=totalConversations` (tổng tất cả org) cho mỗi execution per-org → sai số liệu.
- **BUG-P4-12 [MEDIUM]** `chatwoot-webhook.service.ts:84-91` — Không handler `contact_updated` (PRD 4.4 yêu cầu).
- **BUG-P4-13 [MEDIUM]** `chatwoot-webhook.controller.ts:22-27` — Webhook `await` 3 upsert đồng bộ trước khi trả 200 (rủi ro NFR <100ms). **Sửa:** enqueue persist hoặc đo p95.
- **BUG-P4-14 [MEDIUM]** `chatwoot-api-query.service.ts:109-143` — `fetchAllStatusConversations` với `status='all'` gọi 4 request tuần tự, `page=1` cố định + `.slice` → chỉ lấy trang đầu mỗi status, sót dữ liệu. **Sửa:** phân trang vòng lặp + Promise.all.

### LOW/INFO
- **BUG-P4-15 [LOW]** `zalo-token.service.ts:94` — Default `expires_in||90000`; xác nhận đơn vị; không tin token init.
- **BUG-P4-16 [LOW]** `chatwoot-conversation.service.ts:33,50` — `lastMessageAt`/`firstMessageAt` set `new Date()` thay vì timestamp thật → lệch SLA/FRT.
- **BUG-P4-17 [LOW]** `zalo-token.service.ts:76` — Token lưu `Organization.settings` JSON không mã hóa.
- **BUG-P4-18 [LOW]** `sla-metrics.controller.ts:34-48` — Subquery tương quan min/max/count per conversation dễ chậm.
- **BUG-P4-19 [LOW]** Mapping inbox→org parse 2 nơi độc lập (`webhook.service:51-64`, `sync.service:25-27`).
- **BUG-P4-20 [LOW]** `chatwoot-webhook.service.ts:130` — `conversation: any` mất type-safety.
- **BUG-P4-21 [LOW]** `zalo-chatwoot-bridge.service.ts:153`/`zalo-webhook.controller.ts:105,114` — Placeholder `[Hinh anh]`/`[File]` khi không URL (chấp nhận được).
- **BUG-P4-22 [INFO]** `chatwoot-signature.guard.ts:41-44` — Fallback `JSON.stringify` là dead path an toàn (rawBody bật).
- **BUG-P4-23 [INFO]** `n8n/` chỉ có `.md`, không có code NestJS.
- **BUG-P4-24 [INFO]** Window/cap buffer khớp PRD (20s/60s/15msg/TTL300s); cap-flush + stale wakeup xử lý tốt.

---

## P5 — Jira Integration

### CRITICAL
- **BUG-P5-01 [CRITICAL]** `guards/jira-signature.guard.ts:40-52` — Nhánh fallback dùng `x-atlassian-webhook-identifier` (UUID định danh, KHÔNG phải HMAC) như "signature" → ý đồ coi là đã verify; cơ chế verify thực tế mơ hồ. **Sửa:** bỏ fallback; chỉ verify HMAC; nếu Jira không ký dùng IP allowlist/Connect JWT.
- **BUG-P5-02 [CRITICAL]** `jira-webhook.service.ts:52-98,200-219` + `controller:29-43` — Webhook không idempotent/không chống replay; `metadata.comments` push vô giới hạn không dedup → replay ghi đè status/assignee/time. **Sửa:** dedup theo changelog/comment id + so `issue.fields.updated` với mốc đã lưu.

### HIGH
- **BUG-P5-03 [HIGH]** `jira-api.service.ts:165-179` — Dùng `GET /rest/api/3/search` (đã deprecated/removed trên Jira Cloud) + không set `maxResults` (pagination ≤100 không đảm bảo). **Sửa:** chuyển `POST /search/jql` + maxResults≤100 + nextPageToken. *(searchIssues hiện không có caller — vẫn là API lỗi.)*
- **BUG-P5-04 [HIGH]** `jira-webhook.service.ts:59-61` — `findFirst({where:{jiraIssueKey}})` không scope `organizationId` → cross-tenant nếu nhiều org chung Jira. **Sửa:** map project→org hoặc unique global jiraIssueKey + scope.
- **BUG-P5-05 [HIGH]** `jira-ticket-query.service.ts:127-133` — `syncFromJira` update `where:{id}` thiếu `organizationId` (anti-pattern tenant). **Sửa:** thêm org vào where.
- **BUG-P5-06 [HIGH]** `jira-webhook.service.ts:114-121` — `timeCompleted` chỉ set khi `status==='done'`, bỏ `closed`/`resolved`; `timeResponse` chỉ bắt "progress" → sai SLA/analytics. **Sửa:** tập trạng thái completed cấu hình được.
- **BUG-P5-07 [HIGH]** `jira-ticket.service.ts:155-176` — `update()` không persist `module`/`issueCategory`/`issueSubCategory`/`customerId`/`asmId` từ DTO → silent data loss. **Sửa:** map đầy đủ hoặc bỏ khỏi DTO.

### MEDIUM
- **BUG-P5-08 [MEDIUM]** `jira-webhook.service.ts:90-97` + `controller:35-42` — Trả 200 nhưng body `{success:false,error:msg}` leak chi tiết nội bộ; lỗi bị nuốt không alert. **Sửa:** log+metric, không trả message lỗi, DLQ.
- **BUG-P5-09 [MEDIUM]** `jira-trigger-config.service.ts:33-36` — Shallow merge `{...default,...jiraConfig}` làm mất nhánh `conditions`/`ticketDefaults`. **Sửa:** deep-merge.
- **BUG-P5-10 [MEDIUM]** `jira-trigger.service.ts:154-164` — `batchCreateTickets` lọc app + N+1 + gọi Jira tuần tự trong vòng lặp (rate limit). **Sửa:** queue + backoff.
- **BUG-P5-11 [MEDIUM]** `jira-trigger.service.ts:46-53` — `force:true` bỏ qua duplicate ở trigger nhưng `create` vẫn chặn → `force` vô nghĩa. **Sửa:** thống nhất ngữ nghĩa force.
- **BUG-P5-12 [MEDIUM]** `jira-ticket.service.ts:32-39` + schema unique — `checkDuplicate` lọc `isDuplicate:false` lệch unique `(org,conversationId)` → có thể tạo Jira issue rồi vỡ DB (orphan). **Sửa:** bắt P2002 hoặc bỏ filter isDuplicate.
- **BUG-P5-13 [MEDIUM]** `jira-ticket.service.ts:41-84` — `createIssue` (network) trước `prisma.create`, không bù trừ khi DB fail → orphan Jira issue. **Sửa:** try/catch + rollback/đánh dấu.
- **BUG-P5-14 [MEDIUM]** `jira-trigger.service.ts:126` — `customerIdJira: conversation.customerId||'unknown'` nhồi UUID nội bộ vào field Jira. **Sửa:** tách customerId nội bộ vs Jira.

### LOW/INFO
- **BUG-P5-15 [LOW]** `jira-webhook.service.ts:225-238` — `validateSignature` dead code, lặp logic guard, `require('crypto')` inline.
- **BUG-P5-16 [LOW]** `jira-api.service.ts:74,86` — Log "initialized successfully" cả khi chưa cấu hình.
- **BUG-P5-17 [LOW]** `jira-field-mapper.ts:141` — Hardcode `customfield_10823` (startDate).
- **BUG-P5-18 [LOW]** `jira-batch.service.ts:76-88` — `getBatchStats` trả placeholder (0,0,0).
- **BUG-P5-19 [LOW]** `jira-trigger-config.service.ts:17-31` — Đọc `process.env` trực tiếp thay vì ConfigService.
- **BUG-P5-20 [INFO]** Test sai: `jira-ticket.service.spec.ts:351-367` `getStats` mock 4 count nhưng code gọi 9 → test che lỗi. Thiếu test webhook/guard/trigger/batch/field-mapper/no-transition.

---

## P6 — Business Modules (SLA, Analytics, Org, Monitoring)

### CRITICAL
- **BUG-P6-01 [CRITICAL]** `sla-pause.service.ts:14,43,90` + `sla-risk.controller.ts:45-66` — Pause/Resume/History theo `ticketId` KHÔNG scope `organizationId` (controller không truyền orgId) → IDOR cross-tenant. **Sửa:** `findFirst({id,organizationId})`; controller truyền `@CurrentOrganization`.
- **BUG-P6-02 [CRITICAL]** `sla-policies.service.ts:172` — `getTargets()` `findUnique({id})` không scope org → leak cấu hình SLA cross-tenant. **Sửa:** thêm orgId param + `findFirst`.
- **BUG-P6-03 [CRITICAL]** `sla-risk.service.ts:44,219-230` + `sla-breach-updater.service.ts:60` — `businessHoursCache` Map trên singleton, không TTL/không invalidate → admin sửa businessHours không có hiệu lực tới khi restart; cache phình theo org. **Sửa:** cache TTL + invalidation khi update policy.

### HIGH
- **BUG-P6-04 [HIGH]** `sla-risk.service.ts:65-79` — Sai ĐƠN VỊ: `totalPausedMinutes` (wall-clock) bị trừ khỏi/cộng vào *business* minutes → ticket pause qua cuối tuần (48h) bị trừ ~2880 phút business → breach/risk sai lớn. **Sửa:** lưu pause dạng business-minutes.
- **BUG-P6-05 [HIGH]** `sla-risk.service.ts:60-90` — Dùng `TIER_RT_MINUTES`/`TIER_FRT_MINUTES` hardcode theo `customer.tier`, bỏ qua `SlaPolicy` theo priority (PRD 4.6) → cấu hình admin vô hiệu, 2 hệ SLA song song. **Sửa:** thống nhất đọc target từ SlaPolicy.
- **BUG-P6-06 [HIGH]** `sla-breach-updater.service.ts:52-62` — N+1 nạp business-hours từng org trong vòng lặp batch. **Sửa:** `findMany({organizationId:{in},isDefault:true})`.
- **BUG-P6-07 [HIGH]** `sla-breach-updater.service.ts:40` + `auto-escalation.service.ts:22-58` — Cron quét `jiraTicket` GLOBAL với `status notIn(...)` + `escalations:{none}` dễ seq-scan nếu thiếu index. **Sửa:** xác nhận/thêm composite index (P8).
- **BUG-P6-08 [HIGH]** `dashboard-metrics.service.ts:22,154,166` + `dashboard.controller.ts:51,70,166` — Admin dashboard hardcode `DEFAULT_ORG_ID`, bỏ qua tenant context → chỉ thấy 1 org, không isolation theo người gọi. **Sửa:** nhận orgId từ JWT/query + RBAC super-admin nếu cross-org.
- **BUG-P6-09 [HIGH]** `admin-auth.guard.ts:18-21` & `api-key.guard.ts:15-21` — Fail-open dev khi chưa cấu hình key + so sánh `!==` không timing-safe. **Sửa:** fail-closed + `timingSafeEqual`.

### MEDIUM
- **BUG-P6-10 [MEDIUM]** `sla-risk.service.ts:179-208` — `getRiskCounts` đếm cột `slaRisk` (updater 10 phút/lần + bỏ qua `isPaused`) → stale, lệch `getCountdowns` realtime.
- **BUG-P6-11 [MEDIUM]** `business-hours.util.ts:248-249` — `calculateBreachAt` không phòng thủ config nghịch (`start>=end`) → vòng tới MAX_DAYS rồi fallback 24/7 âm thầm.
- **BUG-P6-12 [MEDIUM]** `analytics-sla.service.ts:183-228` (`getByAsm`) — N+1: mỗi ASM 3 query không bounded.
- **BUG-P6-13 [MEDIUM]** `analytics-ai.service.ts:22-39` (`getProviderStats`) — N+1: loop count từng provider.
- **BUG-P6-14 [MEDIUM]** `analytics-sla.service.ts:60-77` + `analytics-tickets.service.ts:115-126` — Kéo toàn bộ rows tính median/avg ở app, không cap `take`. **Sửa:** `percentile_cont` ở DB.
- **BUG-P6-15 [MEDIUM]** `analytics-sla.service.ts:230-256`, `analytics-tickets.service.ts:144-170`, `analytics-ai.service.ts:101-114` — `$queryRaw` JOIN bảng tenant-scoped chỉ scope org ở bảng chính, không ở bảng JOIN (`getKbUsage` JOIN knowledge_base không kiểm org). **Sửa:** thêm `AND k.organization_id`.
- **BUG-P6-16 [MEDIUM]** `asm-workload-sla.service.ts:44-50` — `escalationCountsRaw` không date filter trong khi tickets/FRT có → metric lệch khoảng thời gian.
- **BUG-P6-17 [MEDIUM]** `asm-workload.service.ts:75-121` (`getAsmDetail`) — Nested `customer.jiraTickets` không cap → payload phình.
- **BUG-P6-18 [MEDIUM]** `departments.service.ts:211-235` — Department HARD delete (khác customer soft-delete), rủi ro vỡ FK + mất audit. **Sửa:** soft-delete hoặc check ràng buộc.

### LOW/INFO
- **BUG-P6-19 [LOW]** `escalations.service.ts:82,189-197` — Magic string `'system-auto'`/`'system-orchestrator'` rải rác.
- **BUG-P6-20 [LOW]** `sla-policies.service.ts:97,191-205` — `validateTargets` chỉ check `frt>=rt` khi truthy → FRT=0 lọt (0 falsy).
- **BUG-P6-21 [LOW]** `sla-policies.service.ts:208-221` vs `business-hours.util.ts:264-278` — Trùng lặp default business hours; bản service thiếu start/end sunday.
- **BUG-P6-22 [LOW]** `workload-query.dto.ts` & `analytics-query.dto.ts` — `from/to`/`days` không kẹp trần.
- **BUG-P6-23 [LOW]** `queue-health.service.ts:90,102` — `failureRate` trên tổng tích lũy Bull, không cửa sổ gần đây.
- **BUG-P6-24 [LOW]** `metrics.service.ts` & `queue-health.service.ts` — Chỉ giám sát queue `ai-response`, thiếu ai-send/escalation/message-buffer.
- **BUG-P6-25 [INFO]** Ghi nhận tốt: CSV chống formula-injection; audit-log customer/department đầy đủ; `autoEscalate` idempotent theo (ticketId,reason,resolvedAt=null).

---

## P7 — Frontend (apps/web)

### HIGH
- **BUG-P7-01 [HIGH]** `lib/api-client.ts:7-21` — Access + refresh token lưu `localStorage`; refresh ~7 ngày đọc được bởi mọi script → XSS chiếm phiên dài hạn. **Sửa:** refresh token cookie `HttpOnly;Secure;SameSite` (phối hợp P1); access in-memory.
- **BUG-P7-02 [HIGH]** `routes/_authenticated.tsx:20-33` + `routes/unauthorized.tsx` — Không route guard theo role; chỉ chặn "đã login"; RBAC chỉ ẩn nút (`isAdmin`); `viewer`/`agent` render được mọi trang quản trị; route `/unauthorized` mồ côi. **Sửa:** `beforeLoad` guard role.

### MEDIUM
- **BUG-P7-03 [MEDIUM]** `routes/login.tsx:19-20` — Hardcode credential mẫu `admin@slg.io`/`Admin123!` trong state. **Sửa:** default rỗng, gate `import.meta.env.DEV`.
- **BUG-P7-04 [MEDIUM]** `lib/auth-context.tsx:23-39` — `VITE_DEV_AUTO_LOGIN` bơm MOCK_USER admin; nếu bật nhầm prod → UI admin giả. **Sửa:** gate `import.meta.env.DEV`.
- **BUG-P7-05 [MEDIUM]** `lib/api-client.ts:39-66` — Race reset `refreshPromise` qua `setTimeout(0)` (cơ chế dựa timing tinh tế). **Sửa:** reset trong `finally` không setTimeout.
- **BUG-P7-06 [MEDIUM]** `lib/api-client.ts:103-110` — Refresh fail + clear token nhưng không redirect login; UI vẫn authenticated. **Sửa:** event/callback `onUnauthorized`.
- **BUG-P7-07 [MEDIUM]** Mock layer & `mock-ops.ts` dead code (635 dòng); chỉ users/auth có mock → bật `VITE_MOCK_API` app vỡ một phần. **Sửa:** xoá mock-ops, tài liệu hóa.
- **BUG-P7-08 [MEDIUM]** Type-safety lỏng — `as any`/`Record<string,unknown>` lan rộng (`api.ts:213-327`; escalations/customers/workload/sync/dashboard/flow-test). **Sửa:** định nghĩa interface response.
- **BUG-P7-09 [MEDIUM]** Phần lớn trang thiếu nhánh `isError` → lỗi backend hiện thành "màn hình trống/số 0". **Sửa:** `<QueryState>` wrapper.

### LOW/INFO
- **BUG-P7-10 [LOW]** `lib/api.ts:299-315` `downloadCsv` — Không retry qua `tryRefresh`; 401 giữa phiên → fail im lặng.
- **BUG-P7-11 [LOW]** `routes/index.tsx:18` — Redirect `/users` thay vì `/dashboard` (không nhất quán).
- **BUG-P7-12 [LOW]** `routes/_authenticated/sync.tsx:135-136` — `as any` đọc `.completedAt`/`.startedAt` không guard.
- **BUG-P7-13 [LOW]** `router.tsx:8-13` — QueryClient không set `defaultOptions` (retry 3 lần kể cả 4xx).
- **BUG-P7-14 [LOW]** `routes/register.tsx:105-111` — Nút toggle password thiếu `aria-label`.
- **BUG-P7-15 [LOW]** `playground.tsx:278-313` + bảng — `onClick` trên `<div>` không keyboard a11y.
- **BUG-P7-16 [LOW]** Trùng lặp helper `initials()`/`formatRelative()`/spinner; query ép `as Record<...>` ~20 lần.
- **BUG-P7-17 [INFO]** `ticket-constants.ts:3` — `JIRA_DOMAIN` hardcode (nên `VITE_JIRA_DOMAIN`).
- **BUG-P7-18 [INFO]** `components/ui/chart.tsx:73` `dangerouslySetInnerHTML` — CSS vars, không phải XSS sink.

---

## P8 — Data Layer (Prisma schema + migrations + scripts + docker)

### CRITICAL
- **BUG-P8-01 [CRITICAL]** RLS mismatch tên biến: app set `app.current_tenant` (`prisma.service.ts:50`) nhưng `scripts/create-rls-policies.sql` + migration `20260513170000` đọc `app.current_organization_id` → policy deny-all (role thường) hoặc bypass (owner). Chỉ chatwoot policies dùng `app.current_tenant`. **Sửa:** thống nhất 1 tên biến trên toàn bộ file RLS + migration.
- **BUG-P8-02 [CRITICAL]** Thiếu RLS trên 9 bảng tenant-scoped mới: `customers`, `jira_tickets`, `problems`, `escalations`, `ai_request_log`, `kb_query_log`, `sync_executions`, `audit_logs`, `sla_pauses`. **Sửa:** migration RLS bổ sung ENABLE + policy.

### HIGH
- **BUG-P8-03 [HIGH]** HNSW/GIN vector index không nằm trong migration & không script migration nào tự áp (`run-database-migrations.sh:9`, `setup-local-development-environment.sh:103` chỉ chạy `prisma migrate dev`); `scripts/setup-vector-indexes.sql` tồn tại ở repo-root nhưng phải psql thủ công → DB mới thiếu HNSW (RAG seq-scan) + thiếu RLS. **Sửa:** thêm step áp .sql vào CI/migrate hoặc raw-SQL migration.
- **BUG-P8-04 [HIGH]** FTS config không khớp: `setup-vietnamese-fts.sql` tạo config `vietnamese`+`unaccent`+GIN trên `knowledge_chunks`, nhưng `setup-vector-indexes.sql:25-27` tạo FTS trên `knowledge_base` dùng `to_tsvector('english',...)`; `unaccent` chỉ tạo trong FTS script (không trong init-database.sql). **Sửa:** thống nhất `vietnamese` cả 2 bảng + thêm `unaccent` vào init.
- **BUG-P8-05 [HIGH]** `20260513125300_add_audit_logs/migration.sql` không tạo FK `user_id→users`; schema AuditLog không khai relation → audit row có thể trỏ user không tồn tại (orphan). **Sửa:** thêm FK `ON DELETE SET NULL` hoặc xác nhận chủ ý immutable.

### MEDIUM
- **BUG-P8-06 [MEDIUM]** `docker/postgres/init-database.sql:11` — `pg_trgm` tạo nhưng không index nào dùng (dead infra); `pgcrypto` không tạo (chấp nhận được vì dùng uuid-ossp).
- **BUG-P8-07 [MEDIUM]** RLS/FTS/vector setup không idempotent đồng bộ giữa môi trường → nguy cơ "chạy dev quên prod". **Sửa:** lệnh `db:setup` gói migrate deploy + 3 file SQL + verify.
- **BUG-P8-08 [MEDIUM]** `re-embed-with-context.ts:21` dùng Ollama `nomic-embed-text` còn `import-notion-kb.ts:56` dùng Gemini `text-embedding-004` — cùng 768d nhưng khác không gian vector → cosine vô nghĩa nếu trộn. **Sửa:** ràng buộc 1 model, lưu `embedding_model` metadata.
- **BUG-P8-09 [MEDIUM]** FK `Organization→jira_tickets` = RESTRICT trong khi customers/problems/escalations CASCADE — lệch convention (khớp migration, không drift). **Sửa:** xác nhận chủ ý.

### LOW/INFO
- **BUG-P8-10 [LOW]** `knowledge_base.content_chunks`/`embedding` deprecated nhưng vẫn có HNSW index `idx_kb_embedding_hnsw`.
- **BUG-P8-11 [LOW]** `docker-compose.yml:6` — `ankane/pgvector:latest` không pin version + repo ngừng cập nhật. **Sửa:** pin `pgvector/pgvector:0.8.0-pg15`.
- **BUG-P8-12 [LOW]** `init-database.sql:14` — `SET timezone='UTC'` chỉ ảnh hưởng session init (gây hiểu nhầm).
- **BUG-P8-13 [LOW]** `Problem.conversationId` không FK (chủ ý, có index).
- **BUG-P8-14 [INFO]** Ghi nhận tốt: 11 migration không drift cấu trúc; unique `(org,conversation)` jira_tickets OK; index nóng đầy đủ; embedding raw `::vector` đúng ở import + re-embed.

---

## Lượt revise (xác minh đối chiếu code thật)

> Đã đối chiếu từng bug CRITICAL/HIGH (và các MEDIUM còn lưỡng lự) với **code thật** qua 8 agent kiểm chứng độc lập (đọc `file:line`, trích code làm bằng chứng). Báo cáo chi tiết: `reviews/verify-P1..P8.md`.
> **Kết quả tổng: 0 bug bị REFUTED.** Toàn bộ bug CRITICAL/HIGH được xác nhận là lỗi thật; một số ít ADJUSTED (chỉnh số dòng / câu chữ / mức độ, phần lõi vẫn đúng).
> Verdict: ✅ CONFIRMED · ✏️ ADJUSTED · ❌ REFUTED.

### Bảng verdict (CRITICAL + HIGH + MEDIUM đã kiểm)

| Bug | Verdict | Ghi chú điều chỉnh sau khi đọc code thật |
|-----|---------|------------------------------------------|
| BUG-P1-01 | ✅ CONFIRMED | Prisma middleware đọc `cls.get('tenantId')` (prisma.service.ts:40); nơi duy nhất set là `cls.set('organizationId')` (middleware:56) → no-op; set `app.current_tenant` (:50) vs policy `app.current_organization_id`. |
| BUG-P1-02 | ✅ CONFIRMED | `SET app.current_organization_id` session-level trên pool (middleware:69-71), reset bất đồng bộ `res.on('finish')`. |
| BUG-P1-03 | ✅ CONFIRMED | Chỉ `knowledge_chunks` ENABLE RLS trong migration (20260513170000:44). |
| BUG-P1-04 | ✅ CONFIRMED | `refreshToken()` (auth.service.ts:105-126) không rotation/revoke/lưu. |
| BUG-P1-05 | ✏️ ADJUSTED | Lõi đúng (`decodeJwt` không verify, middleware:134-145). Tác động khuếch đại do kết hợp P1-01 làm RLS no-op; giữ HIGH. |
| BUG-P1-06 | ✅ CONFIRMED | Header/query org chấp nhận mọi request (middleware:117-126); JWT-decode chưa verify đứng trước `req.user`. |
| BUG-P1-07 | ✏️ ADJUSTED | Đúng: cost=10 (auth.service.ts:27 + user-password.service.ts:7). Chỉ xác nhận đủ 2 vị trí. |
| BUG-P1-08 | ✅ CONFIRMED | Không có `helmet` ở `apps/api/src` (chỉ trong docs). |
| BUG-P1-09 | ✏️ ADJUSTED | Đúng: `APP_GUARD` chỉ JwtAuthGuard+ThrottlerGuard (app.module.ts:94-104); `roles.guard.ts:14` return true khi thiếu `@Roles`. |
| BUG-P2-01 | ✅ CONFIRMED | `KnowledgeChunkCreateInput` (generated client) không có field `embedding` → Prisma drop. (Mô tả gốc ghi `create()` đơn → thực là loop `createMany`; kết luận đúng.) |
| BUG-P2-02 | ✅ CONFIRMED | `to_tsvector('vietnamese',…)` (full-text-search.service.ts:80-90); config chỉ tạo ở `scripts/setup-vietnamese-fts.sql` (psql thủ công). |
| BUG-P2-03 | ✏️ ADJUSTED | Đúng nhưng bản chất là ops/migration packaging (giao thoa BUG-P8-03), không phải lỗi logic trong file P2. |
| BUG-P2-04 | ✅ CONFIRMED | HybridSearch không caller production; ChatService (:93)/RagController (:39) dùng vector thuần; fusion RRF k=60. |
| BUG-P2-05 | ✅ CONFIRMED | Threshold `0.75/0.5/0.3` (chat.service.ts:116-123) + filter `>0.4` (:127) hardcode, lặp ở rag.controller.ts:89. |
| BUG-P2-06 | ✅ CONFIRMED | Full-text thiếu filter system/excludeSystem (full-text-search.service.ts:13-18,43-58). |
| BUG-P2-07 | ✅ CONFIRMED | Ollama (:175-196) + Gemini không validate `length===768`. |
| BUG-P2-08 | ✅ CONFIRMED | Rate limit in-memory `DAILY_LIMIT=1500` hardcode (:24-25,217-220). |
| BUG-P2-09 | ✅ CONFIRMED | `JOIN knowledge_base kb` thiếu `kb.organization_id` (vector:131, fts:85); chunk đã scope org nên chưa rò thực tế (defense-in-depth). |
| BUG-P3-01 | ✅ CONFIRMED | Segmentation chạy trên `recent` toàn cửa sổ (orchestrator.service.ts:88-92), không phải `ids`; grep `ticketCreated\|idempot\|processedAt` = 0 match. |
| BUG-P3-02 | ✅ CONFIRMED | `timeout:30000` global (queue-config.service.ts:59); job `process-message` không override (message-buffer.processor.ts:48-66) < `LLM_ROUTER_TIMEOUT_MS=60000`. |
| BUG-P3-03 | ✅ CONFIRMED | createTicket(:196)→store.create(:197)→linkTicket(:213) 3 tx tách rời; lỗi bị try/catch nuốt (:164-168). |
| BUG-P3-04 | ✏️ ADJUSTED | Lõi đúng (analyzer chạy mọi flush, không return sớm khi batch không có `contact`). Bỏ chi tiết `isEnabled()` — analyzer không expose method này (chỉ router có). |
| BUG-P3-05 | ✅ CONFIRMED | `chat.chat` (:231) không try/catch riêng; lỗi sau khi ticket đã tạo (:196-213) → mất `parts.push`. |
| BUG-P3-08 | ✏️ ADJUSTED | Silent drop có thật (processor:43) nhưng nguyên nhân không phải "TTL hết": Lua trả `ready=0` khi meta không tồn tại; là defensive-gap (thiếu warn/fallback). |
| BUG-P3-06/09/10 | ✅ CONFIRMED | `Math.min` (:255); regex `\b\d{6,}\b`; comment ticket-agent:139 né `@@unique`. |
| BUG-P4-01 | ✅ CONFIRMED | `forbidNonWhitelisted` toàn cục (main.ts:20) + DTO `@IsEnum` 4 giá trị/field bắt buộc (dto:144). Doc dự án (chatwoot-integration.md:73-99) cho thấy payload bọc dưới `data` → **bị 400, mất tin** (hết lưỡng lự). |
| BUG-P4-02 | ✅ CONFIRMED | `BadRequestException` khi inbox chưa map (service:116-119); controller nuốt thành 200 (:28-36). |
| BUG-P4-02b | ✅ CONFIRMED | schema.prisma:599,649 unique GLOBAL; find/upsert không lọc org. |
| BUG-P4-03 | ✅ CONFIRMED | HTTP controller (:23-66) không gọi `acquireLock`; lock chỉ ở CLI `run-sync.ts`. |
| BUG-P4-04 | ✅ CONFIRMED | 0 file test trong chatwoot/** + zalo/**. |
| BUG-P4-05 | ✏️ ADJUSTED | Có guard `if(!message) throw` (service:133); chỉ thiếu guard null sâu cho `conversation.contact`. |
| BUG-P4-09 | ✏️ ADJUSTED | Service không lọc org NHƯNG controller `getOne` đã org-scope conversation trước (404 nếu khác org) → IDOR bị chặn ở controller; chỉ thiếu defense-in-depth → hạ mức. |
| BUG-P4-06/07/11/14 | ✅ CONFIRMED | Zalo fail-open + JSON.stringify; sync-all số liệu sai; fetchAll chỉ trang đầu. |
| BUG-P5-01 | ✏️ ADJUSTED | Fallback `x-atlassian-webhook-identifier` có thật (guard:40-41) nhưng vẫn bị đem so HMAC (:60-66) nên không bypass trực tiếp — là fallback sai/vô nghĩa, cần bỏ. |
| BUG-P5-02 | ✅ CONFIRMED | Không dedup/idempotency (webhook:52-98); `comments.push` không dedup (:204-209). |
| BUG-P5-03 | ✅ CONFIRMED | `GET /search` deprecated (api.service:165-179), không maxResults/nextPageToken. |
| BUG-P5-04 | ✅ CONFIRMED | `findFirst({jiraIssueKey})` thiếu org (:59-61); schema xác nhận `jiraIssueKey` KHÔNG unique (chỉ @@index:886). |
| BUG-P5-05 | ✅ CONFIRMED | `update({where:{id}})` thiếu org (query.service:127-128). |
| BUG-P5-06 | ✅ CONFIRMED | `timeCompleted` chỉ set `'done'` (:118), getStats coi done+closed → bất nhất. |
| BUG-P5-07 | ✅ CONFIRMED | `update().data` (:155-176) bỏ map module/issueCategory/issueSubCategory/customerId/asmId. |
| BUG-P5-09/11/12/13 | ✅ CONFIRMED | shallow-merge; force vô nghĩa; orphan Jira (createIssue trước create + checkDuplicate lệch unique). |
| BUG-P6-01 | ✅ CONFIRMED | sla-pause.service.ts:15,44,91 không scope org; controller:45-66 không `@CurrentOrganization`. |
| BUG-P6-02 | ✅ CONFIRMED | `getTargets()` `findUnique({id})` (:172) — các method khác dùng `findFirst({id,organizationId})`. |
| BUG-P6-03 | ✅ CONFIRMED | `businessHoursCache` Map singleton không TTL (:44,219); update/setDefault không clear. |
| BUG-P6-04 | ✅ CONFIRMED | (kiểm kỹ) resume() lưu wall-clock minutes (:67-68); calculateRisk() trừ vào business minutes (:72-74). Nhánh 24/7 (:77-79) thì nhất quán. |
| BUG-P6-05 | ✅ CONFIRMED | `TIER_RT_MINUTES` hardcode theo customer.tier (:58); `getTargets` (SlaPolicy) 0 caller → 2 hệ song song. |
| BUG-P6-06 | ✅ CONFIRMED (nhẹ hơn) | Có guard `has(orgId)` → 1 query/org/batch (không phải mỗi ticket); vẫn N+1 vì không gom `findMany({in})`. |
| BUG-P6-07 | ✏️ ADJUSTED | Query global thiếu composite index, nhưng `escalations:{none}` thuộc `auto-escalation.service.ts` (không phải breach-updater); schema có `@@index([status])` đơn → không hẳn full seq-scan. |
| BUG-P6-08 | ✅ CONFIRMED | `DEFAULT_ORG_ID` hardcode (dashboard-metrics:22,154; controller:33,51,70,166). |
| BUG-P6-09 | ✅ CONFIRMED | admin-auth.guard:18-27 + api-key.guard:14-23 fail-open dev + `!==`. |
| BUG-P6-14/15/18 | ✅ CONFIRMED | median tính app; `getKbUsage` JOIN knowledge_base thiếu org; department hard-delete. |
| BUG-P7-01 | ✅ CONFIRMED | access+refresh localStorage (api-client.ts:7-16). |
| BUG-P7-02 | ✅ CONFIRMED | `_authenticated.tsx:33` chỉ chặn login; grep `beforeLoad`=0; `/unauthorized` mồ côi. |
| BUG-P7-03 | ✏️ ADJUSTED | Đúng (login.tsx:19-20 prefill `admin@slg.io`/`Admin123!`, không gate DEV). |
| BUG-P7-04 | ✅ CONFIRMED | `VITE_DEV_AUTO_LOGIN` bơm MOCK_USER admin (auth-context.tsx:23-39), chỉ gate env. |
| BUG-P7-05 | ✅ CONFIRMED | reset `refreshPromise` qua `setTimeout(0)` (api-client.ts:59-62). |
| BUG-P7-06 | ✅ CONFIRMED | refresh fail chỉ `clear()`, không redirect (:108). |
| BUG-P7-07 | ✏️ ADJUSTED | `mock-ops.ts` **634** dòng (không phải 635), 0 import — dead code. |
| BUG-P7-08 | ✏️ ADJUSTED | Type lỏng đúng nhưng `api.ts:213-327` dùng `Record<string,unknown>` KHÔNG phải `as any`; `as any` thật nằm ở routes (customers 7, escalations/workload/sync mỗi cái 2). |
| BUG-P7-09 | ✅ CONFIRMED | 5 route đại diện 0 lần `isError`. |
| BUG-P8-01 | ✅ CONFIRMED | app set `app.current_tenant` (prisma.service.ts:50) vs policy/migration `app.current_organization_id` (20260513170000:49-61). |
| BUG-P8-02 | ✏️ ADJUSTED | Đúng thiếu RLS, NHƯNG `sla_pauses` KHÔNG có `organization_id` (scope qua `ticket_id→jira_tickets`) → phải làm RLS gián tiếp, không theo `organization_id` trực tiếp. |
| BUG-P8-03 | ✅ CONFIRMED | 0 migration tạo HNSW/GIN; scripts chỉ chạy `prisma migrate dev`. |
| BUG-P8-04 | ✅ CONFIRMED | FTS `english` (vector-indexes:27) vs `vietnamese` (fts script); `unaccent` không trong init-database.sql. |
| BUG-P8-05 | ✅ CONFIRMED | `user_id UUID NOT NULL` (audit migration:4) chỉ có FK organization_id (:33), không FK user_id. |

### Tổng kết lượt revise

- **CONFIRMED:** phần lớn (toàn bộ lõi CRITICAL/HIGH).
- **ADJUSTED (12):** P1-05, P1-07, P1-09, P2-01, P2-03, P3-04, P3-08, P4-05, P4-09, P5-01, P6-07, P7-07, P7-08, P8-02 — chỉnh số dòng / câu chữ / phân loại / mức độ; **không thay đổi kết luận có lỗi** (trừ P4-09 và P6-07 được hạ mức độ tác động thực tế).
- **REFUTED: 0.**
- **Điều chỉnh mức độ đáng lưu ý:**
  - *P4-09* — IDOR bị chặn ở tầng controller (org-scope trước), service chỉ thiếu defense-in-depth → hạ từ rủi ro tenant-leak xuống MEDIUM/hardening.
  - *P6-07* — không hẳn full seq-scan (có `@@index([status])`); cần composite index để tối ưu, không phải lỗi chặn.
  - *P3-08* — vẫn là khe mất tin nhưng do thiếu fallback/warn, không phải kịch bản TTL như mô tả ban đầu.

### Trùng/giao thoa cần gộp khi sửa
- **BUG-P1-01 ≡ BUG-P8-01** (cùng gốc mismatch biến session RLS) → sửa một lần.
- **BUG-P1-03 ≡ BUG-P8-02/03** (RLS chưa bật đủ bảng + không trong migration) → một migration RLS+index gộp.
- **BUG-P2-03 ≡ BUG-P8-03** (thiếu HNSW/GIN) → cùng một fix packaging migration.
- **BUG-P2-02 ≡ BUG-P8-04** (FTS config `vietnamese`) → cùng một fix.
- **BUG-P7-01 cần BUG-P1-04** (refresh token cookie HttpOnly đòi backend rotation trước).
- **BUG-P5-12 ≡ BUG-P5-13** (cùng gốc orphan Jira issue).

---

## Tiến độ sửa (nhánh `fix/critical-bugs`)

> Build `npx nest build` ✅ exit 0 · Test `npx jest` ✅ 107 pass / 1 skip / 0 fail sau mỗi đợt.

### Phát hiện chốt về RLS (đã kiểm tra DB role)
App kết nối Postgres bằng user **`postgres`** (superuser/owner) → trong Postgres, owner+superuser **bypass RLS mặc định** (không có `FORCE ROW LEVEL SECURITY`); script RLS lại GRANT cho role `authenticated` mà app không dùng. **Kết luận: RLS hiện hoàn toàn vô hiệu — cô lập multi-tenant chỉ dựa vào filter `organizationId` ở app-layer.** ⇒ Các IDOR/cross-tenant app-layer là rủi ro thật (không được DB chặn) → ưu tiên siết app-layer (đang làm). Bật RLS thật = việc hạ tầng riêng: đổi sang role không-BYPASSRLS + `FORCE RLS` + set-context transaction-scoped + thống nhất tên biến. **Hoãn, cần làm trên DB staging.**

### Đã sửa — Đợt 1 (thuần code, an toàn)
- ✅ BUG-P2-01 — knowledge-chunk ghi embedding qua raw `::vector`.
- ✅ BUG-P6-01 — sla-pause pause/resume/history scope `organizationId` (vá IDOR).
- ✅ BUG-P6-02 — `getTargets` scope org.
- ✅ BUG-P6-09 / P1-13 — api-key + admin guard: fail-closed + `timingSafeEqual`.
- ✅ BUG-P5-07 — `update()` map đủ module/issueCategory/issueSubCategory/customerId/asmId.
- ✅ BUG-P5-05 — `syncFromJira` thêm org vào where.
- ✅ BUG-P5-01 — bỏ fallback `x-atlassian-webhook-identifier` ở Jira signature guard.
- ✅ BUG-P1-05/06 — `@CurrentOrganization` ưu tiên `req.user` (đã verify).
- ✅ BUG-P1-07 — bcrypt cost 10→12 (env `BCRYPT_COST`).

### Đã sửa — Đợt 2
- ✅ BUG-P3-01 — orchestrator segment CHỈ trên batch vừa flush (+ skip khi batch không có tin contact) → chống re-extract/double-create.
- ✅ BUG-P3-02 — job `process-message` đặt `timeout` (env `ORCH_JOB_TIMEOUT_MS`, mặc định 120s) > LLM timeout.
- ✅ BUG-P5-02 — Jira webhook idempotency: bỏ qua event cũ theo `issue.fields.updated`; dedup comment theo id + cap 100.
- ✅ BUG-P5-06 — `timeCompleted` set cho mọi terminal status (done/closed/resolved, cấu hình `JIRA_COMPLETED_STATUSES`).
- ✅ BUG-P5-08 — webhook không leak `error.message` ra response.

### Đã sửa — Đợt 3 (SLA)
- ✅ BUG-P6-05 — SLA risk tính theo **SlaPolicy (FRT/RT per priority, phút)** thay vì `customer.tier` hardcode. `calculateRisk` nhận `rtMinutes`; thêm `loadPolicy`/`computeRisk`/`mapPriority`; fallback theo schema default khi org chưa có policy. breach-updater dùng chung `loadPolicy`/`computeRisk`.
- ✅ BUG-P6-03 — bỏ cache vô hạn: cache resolved-policy per org có **TTL** (`SLA_POLICY_CACHE_TTL_MS`, mặc định 60s) + **invalidate** khi create/update/setDefault/delete SLA policy (SlaPoliciesModule import SlaRiskModule, không cycle).
- ✅ BUG-P6-04 — `sla-pause.resume()` cộng dồn pause theo **business-minutes** (khớp đơn vị `calculateRisk`) khi org có business hours; wall-clock khi 24/7. Hết sai lệch pause qua đêm/cuối tuần.
- ✅ BUG-P6-06 (kèm) — breach-updater resolve policy 1 lần/org/run qua cache (giảm N+1).
- ✅ Test cho nhóm SLA: `sla-risk.service.spec.ts` (mapPriority, calculateRisk 24/7, loadPolicy + cache/invalidate, computeRisk theo priority) + `sla-pause.service.spec.ts` (tenant scoping P6-01, pause business-minutes P6-04). **15 test mới, full suite 122 pass / 0 fail.**

### Đã sửa — Đợt 4 (quick wins)
- ✅ BUG-P1-08 — thêm `helmet` (security headers; CSP tắt vì serve SPA+Swagger) trong `main.ts`.
- ✅ BUG-P1-09 — `RolesGuard` đăng ký **global** (`APP_GUARD`, sau JwtAuthGuard) → `@Roles` enforce toàn cục. Đã rà: chỉ `zalo-webhook` dùng cả `@Public`+`@Roles` nhưng `@Roles` ở method-level (`initToken`), route `@Public` an toàn.
- ✅ BUG-P4-01 — webhook Chatwoot: nới DTO (`event`→`@IsString`, conversation/inbox optional) + `ValidationPipe` cục bộ `forbidNonWhitelisted:false` → payload thật không còn bị 400.
- ✅ BUG-P4-05 (kèm) — service guard null sâu cho conversation/contact/inbox_id → ignore graceful (200) thay vì TypeError.
- ✅ BUG-P8-03/04 + P2-02/03 — migration `20260619120000_add_vector_indexes_and_vietnamese_fts`: HNSW (knowledge_base/chunks/learned_responses/problems) + config `vietnamese` (unaccent) + GIN FTS tiếng Việt; idempotent. DB mới qua `prisma migrate deploy` nay có đủ index/FTS.
- ✅ `.env.example` bổ sung BCRYPT_COST / ORCH_JOB_TIMEOUT_MS / SLA_POLICY_CACHE_TTL_MS / JIRA_COMPLETED_STATUSES.

### Đã sửa — Đợt 5 (refresh-token rotation, P1-04)
- ✅ BUG-P1-04 — refresh token nay có **rotation + revocation + reuse-detection**:
  - Model `RefreshToken` (id = JWT `jti`) + migration `20260619130000_add_refresh_tokens`.
  - `generateTokens` gắn `jti` + lưu row; `refreshToken()` xoay cặp token (revoke jti cũ, cấp mới); dùng lại token đã thu hồi → **revoke toàn bộ family** + 401.
  - Endpoint `POST /auth/logout` (revoke token hiện tại); đổi mật khẩu → revoke tất cả refresh token của user.
  - Frontend `api-client.ts` lưu refresh token mới sau mỗi lần refresh (đồng bộ với rotation).
  - Test `auth.service.spec.ts` (6 test: rotate / reuse / unknown / cross-user / expired / logout). **Full suite 128 pass.**
  - ⚠️ Cần chạy `prisma migrate deploy` để tạo bảng `refresh_tokens` trước khi deploy.

### Đã sửa — Đợt 6 (theo code-review high-effort)
Review (8 angle × ≤6 candidate → verify) tìm thêm lỗi do chính các fix trước tạo ra. Đã vá:
- ✅ **CR#1** — fallback single-job trong `chatwoot-webhook.service.ts` thiếu `timeout` → kế thừa 30s → retry nhân đôi side-effect (lỗ hổng còn sót của P3-02). Đã set `ORCH_JOB_TIMEOUT_MS` cho cả 2 site.
- ✅ **CR#2** — `knowledge-chunk.createMany` interactive tx 2N round-trip có thể vượt timeout 5s mặc định của Prisma → mất cả batch. Đã thêm `{ timeout: 120000, maxWait }` (env `KB_CHUNK_TX_TIMEOUT_MS`).
- ✅ **CR#3** — refresh token cũ (trước migration, không có `jti`) sẽ bị `revokeAllForUser` → **đăng xuất toàn bộ user khi deploy**. Đã thêm nhánh grace: token không `jti` được chấp nhận 1 lần + rotate (chữ ký đã xác thực), không revoke family. + test.
- ✅ **CR#12** — `UserPasswordService` đọc bcrypt cost qua `ConfigService` (thay `process.env` module-level) → nhất quán với `AuthService`, hết rủi ro lệch theo thứ tự load.
- ✅ **CR#8** — `handleConversationStatusChanged` guard `conversation?.id` (lenient validation có thể cho `conversation:{}`) → không còn dereference undefined.
- ✅ **CR#19** — `RolesGuard` nay honor `@Public()` (đọc `isPublic`) → hết landmine: class-level `@Roles` + method `@Public` không còn chặn nhầm route public.

Build ✅ · test ✅ **129 pass** (thêm 1 test grace jti-less).

### Đã sửa — Đợt 7 (re-review các fix)
Review lại toàn bộ fix đã commit, tìm tồn dư và vá:
- ✅ **RR#1** — rotation: bọc revoke+create trong `$transaction` (atomic) + **reuse-grace** (token vừa-bị-rotate trong `REFRESH_REUSE_GRACE_MS`=30s coi là race lành tính → re-rotate, KHÔNG revoke cả family). Hết cảnh đăng-xuất-toàn-bộ khi refresh đa tab/thiết bị hoặc mất response. +2 test.
- ✅ **RR#2** — `mapPriority` xử lý cả Jira priority dạng số (1=Highest…5=Lowest) + synonyms (urgent/blocker/minor) → không còn âm thầm gán 'medium'. +test.
- ✅ **RR#3** — hoàn thiện P1-05/06: `TenantContextMiddleware` nay **verify chữ ký** access token (`JwtService.verify`) thay vì decode thô; thêm `JwtModule` vào AppModule. Hết lỗ JWT giả set org/biến RLS.
- ✅ **RR#5** — `knowledge-chunk`: guard `Number.isFinite` trước khi ghi `::vector` → 1 chunk embedding lỗi (NaN/Inf) không abort cả transaction.
- ❌ REFUTED khi verify: webhook thiếu inbox_id → "400 retry" (thực tế controller trả 200), jira rawBody fallback (đã bật `rawBody:true`).

Build ✅ · test ✅ **130 pass**.

### Còn lại (cần quyết định / migration / DB)
- 🟡 Nhóm RLS (P1-01/02/03, P8-01/02) — **thiết kế xong** (`docs/rls-design.md`) + **Phase 0 (code prep, gated off) đã làm**: thống nhất GUC `app.current_org`, thêm `runWithOrg`, gate middleware sau `RLS_ENFORCED`, env scaffolding. **Phase 1 (enforce) chờ DB staging**: tạo role non-superuser + FORCE RLS + extension transaction-scoped + SystemPrismaService + refactor raw-query. *Lưu ý: P8-03/04 (index/FTS) đã xong ở Đợt 4.*
- ✅ **RR-ops (đã sửa)** — migration vector/FTS viết lại **idempotent + non-destructive**: dùng `CREATE INDEX IF NOT EXISTS` (bỏ DROP→không rebuild/khóa ghi index đang có), config `vietnamese` tạo qua `DO`-block chỉ khi thiếu (bỏ `DROP ... CASCADE`). Kèm ghi chú ops: với DB prod lớn chưa có index, tạo trước bằng `CREATE INDEX CONCURRENTLY` trong maintenance window rồi mới `migrate deploy` (Prisma chạy migration trong transaction nên không dùng CONCURRENTLY trực tiếp được).
- ⏳ **RR-sla** — `sla-pause` còn lệch đơn vị nếu businessHours đổi giữa pause↔resume (residual). 
- ✅ Test gap (đã đóng phần lớn): thêm test TTL cache hết hạn (P6-03) + `changePassword` revoke refresh token (+ ca sai mật khẩu). Còn lại: rotation→replay end-to-end (stateful mock) — bỏ qua vì 2 nửa (rotate-revoke / reuse-grace) đã được test riêng.
- ⏳ **CR#4** — rotation mất-response/đua → reuse-detection đăng xuất cả family (tradeoff cố hữu của rotation; FE đã lưu token mới nên chỉ xảy ra khi response thật sự mất). Cần grace-window ngắn nếu muốn triệt để.
- ⏳ Cleanup còn lại: CR#11 (gộp `safeEqual` 2 guard), TIER_* dual system, raw-vector-write trùng 3 nơi, sla-pause load policy uncached, orchestrator double-read.
- ⏳ P5-04 Jira webhook cross-tenant (cần map project→org khi nhiều org dùng chung Jira).
- ⏳ P5-12/13 orphan Jira issue (bù trừ khi DB fail sau createIssue).
- ⏳ P2-02/03 + P8-04 (FTS `vietnamese` + HNSW/GIN đóng gói vào migration).
- ⏳ P1-08 helmet, P1-09 RolesGuard global, P4-01 ValidationPipe webhook, Frontend P7.
