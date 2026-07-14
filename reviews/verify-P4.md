# Verify P4 — Chatwoot & Zalo Integrations

Kiểm chứng đối chiếu CODE THẬT (không tin báo cáo mù quáng). Mỗi bug: mở `file:line`, đọc code, đưa verdict.

Ngày: 2026-06-18 · Verifier · Phạm vi: HIGH (01,02,02b,03,04) + MEDIUM quan trọng (06,07,11,14) + các bug liên quan đã chạm tới.

## Cấu hình nền (dùng chung)

- `apps/api/src/main.ts:17-26` — Global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions:{enableImplicitConversion:true} })`. **rawBody: true** ở dòng 10. → ValidationPipe **forbidNonWhitelisted toàn cục** = CONFIRMED.
- `apps/api/prisma/schema.prisma:599` `chatwootConversationId String @unique` (GLOBAL), `:649` `chatwootMessageId String @unique` (GLOBAL). Không có `@@unique([organizationId, chatwootConversationId])`. (Dòng 297/341 là model Conversation nội bộ, khác model ChatwootConversation/ChatwootMessage.)

## Bảng verdict

| Bug | Mức | file:line thật | Verdict | Lý do (trích code) |
|-----|-----|----------------|---------|--------------------|
| P4-01 | HIGH | `dto/chatwoot-webhook-event.dto.ts:11-16,143-159` + `chatwoot-webhook.controller.ts:22` + `main.ts:20` | **CONFIRMED** | `@IsEnum(ChatwootEventType)` chỉ 4 giá trị; DTO bắt buộc top-level `conversation`/`account_id`/`inbox_id`. Controller `@Body() event: ChatwootWebhookEventDto` chịu global `forbidNonWhitelisted`. Payload Chatwoot (cả dạng doc `{event,data}` lẫn dạng flat thật) mang nhiều field top-level ngoài DTO (`id`,`content`,`sender`,`created_at`,`data`,...) → **400 trước handler → mất tin**. Xem mục "Phân tích payload" bên dưới. |
| P4-02 | HIGH | `chatwoot-webhook.service.ts:112-123` | **CONFIRMED** | `extractOrganizationId` ném `BadRequestException('Unknown inbox_id...')` khi thiếu mapping (116-119). Controller (`controller.ts:28-36`) bắt mọi error → trả **200** `{success:false}`. Inbox chưa map → bỏ tin im lặng, không metric/alert. |
| P4-02b | HIGH | `chatwoot-conversation.service.ts:28,89` + `chatwoot-message.service.ts:33,38` + `schema.prisma:599,649` | **CONFIRMED** | upsert `where:{ chatwootConversationId }` (28) và `findUnique({where:{chatwootConversationId}})` (89); message `findUnique({where:{chatwootMessageId}})` (38). Unique GLOBAL, không kèm `organizationId`. Nhiều account Chatwoot trùng numeric id → đọc/ghi đè cross-tenant. |
| P4-03 | HIGH | `chatwoot-sync.controller.ts:23-66` | **CONFIRMED** | Endpoint HTTP `POST /admin/chatwoot/sync` **không** gọi `acquireLock`/`releaseLock`. `chatwoot-sync.service.ts`: grep `acquireLock` → no match. Lock CHỈ được dùng trong `scripts/run-sync.ts:43,119` (CLI) và `sync-status.controller.ts` (chỉ đọc). 2 request đồng thời qua HTTP chạy song song. |
| P4-04 | HIGH | `chatwoot/**`, `zalo/**` | **CONFIRMED** | Không có `*.spec.ts`/`*.test.ts` trong hai thư mục (xác nhận bằng glob). Vùng HMAC/idempotency/fail-open/Lua không có test. |
| P4-05 | MED | `chatwoot-webhook.service.ts:130-160` | **ADJUSTED** | `handleMessageCreated` có guard `if(!message) throw` (133). Nhưng `conversation.contact` (146,149,156) truy cập không guard sâu; nếu `contact` thiếu → TypeError → controller nuốt 200. Risk thật nhưng "không guard null sâu" chính xác hơn là "hoàn toàn không guard". |
| P4-06 | MED | `zalo-webhook.controller.ts:59-65` | **CONFIRMED** | `if (this.oaSecret) { const signature=...; if (signature && !verifySignature(...)) ... }`. Khi thiếu header `x-zevent-signature` → bỏ qua verify hoàn toàn → **fail-open**, chấp nhận request giả dù `oaSecret` đã cấu hình. |
| P4-07 | MED | `zalo-webhook.controller.ts:232-241` | **CONFIRMED** | `baseString = (app_id) + JSON.stringify(body) + timestamp + oaSecret` (235) — dùng `JSON.stringify(body)` chứ không `req.rawBody`; thứ tự key/khoảng trắng không tái lập byte gốc → chữ ký hợp lệ vẫn fail. `timingSafeEqual` (237) ném nếu khác độ dài, dựa `try/catch` (238) trả false thay vì so độ dài trước. |
| P4-09 | MED | `chatwoot-message.service.ts:124-133` + `controllers/conversations.controller.ts:74-78` | **ADJUSTED** | `getConversationMessages` (124) query chỉ `where:{conversationId}` không org — đúng. NHƯNG controller `getOne` đã verify conversation org-scoped trước (`findFirst where:{id,organizationId:orgId}` 63-64); nếu không tồn tại trả 404. Nên IDOR thực tế được chặn ở tầng controller; service vẫn thiếu defense-in-depth. Giảm mức nghiêm trọng. |
| P4-10 | MED | `chatwoot-sync-all.service.ts:43,99` | **CONFIRMED** | `const totalMessages = 0` (43) không bao giờ cộng dồn; truyền `messagesSync: totalMessages` (99) → luôn 0. |
| P4-11 | MED | `chatwoot-sync-all.service.ts:64,88-101` | **CONFIRMED** | `totalConversations` cộng dồn TẤT CẢ inbox/org (64). Vòng `for [orgId,execId]` ghi `conversationsSync: totalConversations` (98) cho MỖI execution per-org → mỗi org nhận tổng toàn cục, sai số liệu. |
| P4-12 | MED | `chatwoot-webhook.service.ts:79-96` | **CONFIRMED** | `switch(event.event)` không có nhánh `contact_updated`; rơi vào `default` → `{success:true, message:'Event ignored'}` (95). PRD 4.4 (REVIEW-PRD.md:106) yêu cầu xử lý `contact_updated`. (Lưu ý: enum DTO cũng không có giá trị này → thực tế bị chặn 400 từ P4-01 trước cả khi tới switch.) |
| P4-13 | MED | `chatwoot-webhook.controller.ts:22-27` | **CONFIRMED** | `await this.webhookService.handleWebhook(event)` → service `await` tuần tự contact→conversation→message upsert (service:146,153,160) trước khi trả 200. Rủi ro NFR <100ms. |
| P4-14 | MED | `chatwoot-api-query.service.ts:109-143` | **CONFIRMED** | `for (const s of statuses)` (124) gọi 4 request **tuần tự** (không Promise.all); `page` là scalar truyền vào, **không vòng lặp phân trang**; `return allConversations.slice(0,limit)` (142) cắt sau khi chỉ lấy trang đầu mỗi status → sót dữ liệu. |
| P4-22 | INFO | `guards/chatwoot-signature.guard.ts:41-44` | **CONFIRMED** | `request.rawBody ? rawBody.toString('utf8') : JSON.stringify(request.body)` — vì `main.ts:10 rawBody:true`, nhánh `JSON.stringify` là dead path. An toàn. Guard này fail-closed đúng (production thiếu secret → 401; thiếu header → 401). |

## Phân tích payload BUG-P4-01 (điểm reviewer còn lưỡng lự)

Câu hỏi: payload Chatwoot THẬT có bị 400 không?

1. **forbidNonWhitelisted toàn cục** đã xác nhận (`main.ts:20`). Bất kỳ property top-level KHÔNG khai báo trong `ChatwootWebhookEventDto` → ValidationPipe ném `BadRequestException` 400 (trước khi vào handler).

2. DTO `ChatwootWebhookEventDto` (143-159) chỉ whitelist top-level: `event`, `message?`, `conversation`, `account_id`, `inbox_id`.

3. Doc tích hợp của chính dự án (`apps/api/docs/integrations/chatwoot-integration.md:73-99`) mô tả payload dạng `{ "event": "...", "data": { id, content, account_id, conversation_id, inbox_id, message_type, ... } }` — tức **mọi field nằm dưới `data`**, KHÔNG có `conversation`/`message`/`account_id`/`inbox_id` ở top-level như DTO mong đợi. Field `data` là non-whitelisted → 400 ngay. (Đồng thời `conversation`/`account_id`/`inbox_id` bắt buộc bị thiếu → cũng 400.)

4. Payload Chatwoot dạng flat thật (message_created) cũng mang nhiều field top-level (`id`,`content`,`created_at`,`message_type`,`sender`,`source_id`,`content_attributes`,`private`,...) → tất cả non-whitelisted → 400.

5. `@IsEnum(ChatwootEventType)` (144) chỉ 4 giá trị; event như `contact_updated`/`message_updated` → 400 ở tầng enum.

→ **Kết luận: CONFIRMED.** Với cấu hình ValidationPipe hiện tại + DTO chặt, payload Chatwoot thật (cả dạng doc lẫn dạng flat) bị reject 400 trước handler ⇒ mất tin. Ghi chú phụ: code handler đọc `event.inbox_id`/`event.conversation` ở top-level, không khớp shape `{event,data}` trong doc — bất nhất nội tại, củng cố rằng luồng này chưa từng chạy với payload thật.

## Tóm tắt HIGH

- **BUG-P4-01: CONFIRMED** — ValidationPipe `forbidNonWhitelisted` toàn cục + DTO `@IsEnum` 4 giá trị/top-level bắt buộc → payload Chatwoot thật (field thừa hoặc bọc `data`, event ngoài enum) bị 400 trước handler → mất tin.
- **BUG-P4-02: CONFIRMED** — `extractOrganizationId` ném khi inbox chưa map; controller nuốt thành 200 → bỏ tin im lặng.
- **BUG-P4-02b: CONFIRMED** — `chatwootConversationId`/`chatwootMessageId` unique GLOBAL (schema:599,649); find/upsert không lọc org → cross-tenant.
- **BUG-P4-03: CONFIRMED** — Endpoint HTTP sync không gọi acquireLock; lock chỉ dùng trong CLI script + status controller → chạy trùng song song.
- **BUG-P4-04: CONFIRMED** — Không có test trong chatwoot/** và zalo/**.

REFUTED: không có.
ADJUSTED: **P4-05** (có guard `!message`, chỉ thiếu guard null sâu cho `contact`), **P4-09** (controller `getOne` đã org-scope conversation trước nên IDOR thực tế bị chặn; service vẫn thiếu defense-in-depth).
