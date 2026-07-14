# Review P4 — Chatwoot & Zalo Integrations

> Phạm vi: `apps/api/src/integrations/chatwoot/**`, `integrations/zalo/**`, `integrations/n8n/**`
> Chuẩn đối chiếu: `docs/REVIEW-PRD.md` (mục 3, 4.4, 5, rubric mục 6)
> Ngày: 2026-06-18 — READ-ONLY review

## Tóm tắt tình trạng

Phần Chatwoot/Zalo nhìn chung **được thiết kế cẩn thận** ở các điểm khó: HMAC-SHA256 verify dùng `timingSafeEqual` + fail-closed trong production; idempotency message theo `chatwootMessageId` (unique); message-buffer dùng Redis LIST làm nguồn sự thật + Lua atomic append/drain + Bull delayed wakeup self-revalidate, có xử lý reschedule unique-jobId để tránh Bull nuốt job; fail-open về single job; upload attachment thật (multipart) cho cả Chatwoot inbound lẫn Zalo bridge với timeout + giới hạn dung lượng; sync-lock distributed (SET NX + Lua release an toàn).

Tuy nhiên có **một số lỗ hổng thật trong code (không phải ops)**: (1) DTO webhook + `ValidationPipe({forbidNonWhitelisted:true})` nhiều khả năng **làm rớt webhook thật thành 400** và bỏ sót `contact_updated`; (2) **rò rỉ cross-tenant** do `chatwootConversationId`/`chatwootMessageId` là unique GLOBAL, không scope theo `organizationId`; (3) sync-lock **không được gắn vào luồng sync** (controller không acquire lock) → vẫn chạy trùng được; (4) verify chữ ký Zalo dùng `JSON.stringify(body)` thay vì raw body và **bỏ qua khi thiếu header chữ ký**; (5) một số chỗ trả 200 nhưng việc nặng `await` đồng bộ trong webhook (rủi ro NFR <100ms). Không có test cho toàn bộ phần này.

---

## Findings

### Correctness / Bugs

- **[HIGH]** `chatwoot/dto/chatwoot-webhook-event.dto.ts:11-16,143-159` + `main.ts:18-25` — `event` là `@IsEnum(ChatwootEventType)` chỉ gồm 4 event; `conversation` là `@IsObject()` **bắt buộc** và `inbox_id`/`account_id` `@IsNumber()` bắt buộc. Với `ValidationPipe({ whitelist:true, forbidNonWhitelisted:true })` toàn cục: (a) payload Chatwoot thật chứa nhiều field top-level (`id`, `created_at`, `additional_attributes`, `content_attributes`, `sender`, ...) → `forbidNonWhitelisted` **ném 400 trước khi vào handler** → webhook bị Chatwoot retry/bỏ, mất tin; (b) các event ngoài enum (vd `contact_updated` mà PRD 4.4 yêu cầu xử lý, `conversation_resolved`, `webwidget_*`) bị reject 400 thay vì 200-ignore. PRD yêu cầu trả 200 và idempotent. **Đề xuất:** nới DTO (cho phép field thừa: bỏ `forbidNonWhitelisted` cho riêng route webhook qua `@UsePipes` cục bộ; đổi `event` sang `@IsString()` + map nội bộ; để `conversation`/`inbox_id` optional và validate trong service).
- **[HIGH]** `chatwoot/chatwoot-webhook.service.ts:112-123` — `extractOrganizationId` **ném `BadRequestException`** khi `inbox_id` không có trong mapping. Exception này lan tới controller `handleWebhook` (`chatwoot-webhook.controller.ts:25-36`) vốn bắt và trả 200 — OK cho mất tin nhưng nghĩa là **mọi inbox chưa map đều bị bỏ tin im lặng** (chỉ log error). Với multi-tenant 85+ org/180+ nhóm, dễ rớt tin khi map thiếu một dòng. **Đề xuất:** phân biệt "inbox lạ" (cảnh báo + 200 ignore có chủ đích) vs lỗi thật; thêm metric/alert.
- **[MEDIUM]** `chatwoot/chatwoot-webhook.service.ts:130-160` — `handleMessageCreated` truy cập `event.message` và `conversation.contact`/`conversation.id` không guard null sâu; nếu `conversation` thiếu (event message không kèm conversation) sẽ ném TypeError. Được controller nuốt thành 200 nhưng mất tin. **Đề xuất:** validate sớm và log rõ.
- **[MEDIUM]** `zalo/zalo-webhook.controller.ts:232-240` `verifySignature` — `timingSafeEqual(Buffer.from(signature), Buffer.from(expected))` **ném khi độ dài khác nhau**; được `catch` trả `false` nên không crash, nhưng phụ thuộc try/catch cho luồng so sánh là anti-pattern. Quan trọng hơn: dùng `JSON.stringify(body)` (đã qua parse, **không phải raw body**) — thứ tự key/escape có thể khác bytes gốc Zalo ký → chữ ký hợp lệ vẫn fail. **Đề xuất:** dùng raw body (`req.rawBody`) như guard Chatwoot; so sánh độ dài trước `timingSafeEqual`.
- **[LOW]** `zalo/zalo-token.service.ts:94` — `expiresAt = now + (data.expires_in || 90000)*1000`. Default 90000 **giây** (~25h) là hợp lý, nhưng nếu Zalo trả `expires_in` đã tính theo giây thì đúng; cần xác nhận đơn vị (Zalo trả giây — OK). Comment `initializeToken` giả định 24h có thể lệch nếu access token truyền vào sắp hết hạn. **Đề xuất:** không tin access token init, ép refresh ở lần dùng đầu.
- **[LOW]** `chatwoot/chatwoot-conversation.service.ts:33,50` — `lastMessageAt`/`firstMessageAt` luôn set `new Date()` (thời điểm xử lý webhook), không dùng `created_at` thật của tin/hội thoại → lệch khi sync lịch sử hoặc webhook trễ. Ảnh hưởng SLA/FRT (sla-metrics dựa vào `first_message_at`). **Đề xuất:** dùng timestamp thật từ payload.

### Security

- **[MEDIUM]** `zalo/zalo-webhook.controller.ts:59-65` — verify chữ ký **chỉ chạy khi `this.oaSecret` được set VÀ header có signature**. Thiếu header `x-zevent-signature` ⇒ bỏ qua verify, **chấp nhận request giả mạo**. Khác với guard Chatwoot (fail-closed). PRD 4.4/3.4 yêu cầu MAC verify webhook Zalo. **Đề xuất:** khi `oaSecret` đã cấu hình thì thiếu signature phải reject (fail-closed); fail-open chỉ khi chưa cấu hình secret (dev).
- **[MEDIUM]** `chatwoot/controllers/sla-metrics.controller.ts:24-26` — `inboxId` được nội suy trực tiếp vào SQL raw (`AND cc.chatwoot_inbox_id = '${inboxId.replace(/[^0-9]/g,'')}'`). Đã sanitize về chữ số nên injection bị chặn, nhưng pattern nội suy chuỗi vào `$queryRawUnsafe` là rủi ro nếu sau này nới regex. **Đề xuất:** dùng tham số bind (`$4`) thay vì nội suy.
- **[LOW]** `zalo/zalo-token.service.ts:76` — `secret_key: this.appSecret` đặt trong header; không bị log (tốt). Nhưng `refresh()`/`saveToDb` ghi token vào `Organization.settings` (JSON, không mã hóa). Access/refresh token là secret nhạy cảm. **Đề xuất:** cân nhắc mã hóa at-rest hoặc bảng riêng có RLS.
- **[INFO]** `chatwoot/guards/chatwoot-signature.guard.ts:41-44` — fallback `JSON.stringify(request.body)` khi không có rawBody sẽ luôn fail HMAC (Chatwoot ký raw). Vì `main.ts` bật `rawBody:true` nên thực tế dùng rawBody — OK, fallback chỉ là dead path an toàn.

### Multi-tenancy

- **[HIGH]** `chatwoot/chatwoot-conversation.service.ts:27,88` & `chatwoot-message.service.ts:37,138` — upsert/find theo `chatwootConversationId` và `chatwootMessageId` là **unique GLOBAL (không kèm `organizationId`)**. Trong môi trường nhiều account Chatwoot, ID có thể trùng giữa account/org → một org có thể đọc/ghi đè conversation/message của org khác (`findByChatwootId` trong `handleConversationStatusChanged` không lọc org). PRD nguyên tắc 1: "Không được rò rỉ cross-tenant". **Đề xuất:** unique composite `(organizationId, chatwootConversationId)`; mọi `findUnique`/`upsert` kèm `organizationId`; kiểm tra schema Prisma + migration.
- **[MEDIUM]** `chatwoot/chatwoot-message.service.ts:124-145` `getConversationMessages`/`findByChatwootId` và `conversations.controller.ts:74-78` — query message **chỉ theo `conversationId`, không kèm `organizationId`**. An toàn nếu `conversationId` đã được xác thực thuộc org (controller có check ở `getOne`), nhưng service công khai không tự bảo vệ. **Đề xuất:** thêm filter org hoặc tài liệu hóa ràng buộc gọi.

### Alignment với PRD

- **[HIGH]** `chatwoot/chatwoot-sync.controller.ts:23-66` — luồng sync (`syncConversations`/`syncAllInboxes`) **KHÔNG gọi `SyncLockService.acquireLock`**. `SyncLockService` tồn tại + được provide nhưng không nơi nào trong P4 acquire/release nó (chỉ `sync-status.controller` đọc trạng thái). PRD 4.4: "lock chống chạy trùng (sync-lock)". Hai admin bấm sync đồng thời ⇒ chạy song song, nhân đôi tải Chatwoot API (dữ liệu không nhân đôi nhờ idempotency, nhưng vi phạm yêu cầu lock + lãng phí rate-limit). **Đề xuất:** bọc sync trong acquireLock/releaseLock (try/finally).
- **[MEDIUM]** `chatwoot/chatwoot-sync-all.service.ts:43,97-101` — `totalMessages` khai báo `const ... = 0` và không bao giờ cộng dồn (`syncSingleConversation` trả `messagesSynced` nhưng `syncConversationsForOrg` không tổng hợp lên). `completeSyncExecution` luôn ghi `messagesSync: 0`. **Đề xuất:** tổng hợp messagesSynced thật.
- **[MEDIUM]** `chatwoot/chatwoot-sync-all.service.ts:88-101` — `completeSyncExecution` ghi `conversationsSync: totalConversations` (tổng TẤT CẢ org) cho **mỗi** execution của từng org → số liệu sai per-org. **Đề xuất:** tổng hợp theo từng org.
- **[MEDIUM]** `chatwoot-webhook.service.ts:84-91` — DTO enum không có `CONVERSATION_RESOLVED`/`contact_updated`; PRD 4.4 nêu cần xử lý `contact_updated`. Hiện không có handler. **Đề xuất:** bổ sung handler hoặc xác nhận với chủ dự án rằng không cần.
- **[INFO]** `n8n/` — chỉ có `modified-jira-workflow.md`, **không có code NestJS**. PRD liệt kê `integrations/n8n` trong P4 nhưng thực tế là tài liệu workflow. Không có gì để review về mặt code (xác nhận đây là chủ đích).
- **[INFO]** Window/cap buffer khớp PRD: debounce 20000ms, maxWait 60000ms, maxMsgs 15, TTL 300s (`message-buffer.service.ts:76-80`). Cap-flush dùng delay=0 + xử lý stale wakeup (`processor:31-41`, `service:140-142`) tránh vòng lặp reschedule vô hạn — tốt.

### Performance

- **[MEDIUM]** `chatwoot-webhook.controller.ts:22-27` + `chatwoot-webhook.service.ts:69-101` — webhook `await` đồng bộ chuỗi DB upsert contact→conversation→message **trước khi trả 200**. PRD NFR <100ms. Dưới tải/độ trễ DB cao có thể vượt. Việc nặng (AI) đã async qua buffer (tốt), nhưng 3 upsert + buffer add vẫn nằm trong request. **Đề xuất:** cân nhắc enqueue toàn bộ persist vào queue và trả 200 ngay (hoặc đo p95 thực tế).
- **[MEDIUM]** `chatwoot-api-query.service.ts:109-143` `fetchAllStatusConversations` — với `status='all'` gọi 4 request tuần tự (open/resolved/pending/snoozed), mỗi cái `page=1` cố định, rồi `.slice(0,limit)`. Không phân trang thật → **chỉ lấy được trang đầu mỗi status**, sync sót dữ liệu khi >1 trang; và tuần tự (chậm). **Đề xuất:** phân trang vòng lặp; `Promise.all` 4 status.
- **[LOW]** `sla-metrics.controller.ts:34-48` — các subquery tương quan (`min/max/count` message per conversation) chạy với mỗi hàng conversation; trên data lớn dễ chậm. **Đề xuất:** dùng `LEFT JOIN ... GROUP BY` hoặc lateral; đảm bảo index `(conversation_id, message_type, created_at)`.

### Maintainability / Reuse / Simplify

- **[LOW]** Mapping inbox→org được parse 2 nơi độc lập: `chatwoot-webhook.service.ts:51-64` và `chatwoot-sync.service.ts:25-27`. **Đề xuất:** tách thành provider dùng chung (đã có `ChatwootInboxSystemService` cho system map — gộp tương tự).
- **[LOW]** `chatwoot-webhook.service.ts:130` dùng `event.message`/`conversation` kiểu lỏng (`conversation: any` qua DTO `@IsObject`); mất type-safety. **Đề xuất:** type hóa DTO con đầy đủ.
- **[LOW]** `zalo-chatwoot-bridge.service.ts:153` placeholder fallback `[Hinh anh]`/`[File]` — đúng tinh thần PRD (chỉ fallback khi upload thật fail), nhưng `zalo-webhook.controller.ts:105,114` vẫn tạo placeholder `[Hinh anh]`/`[File]` khi không có URL từ payload — chấp nhận được. INFO.
- **[INFO]** `getFileType`, `mapMessageType`, `determinePriority` rõ ràng, không magic numbers ẩn.

### Tests

- **[HIGH]** Không có file test nào trong `integrations/chatwoot/**` và `integrations/zalo/**` (chỉ Jira có spec). PRD NFR coverage ≥80% service layer. Các vùng rủi ro cao **chưa được test**: Lua append/drain race, reschedule wakeup (unique jobId), HMAC verify (Chatwoot + Zalo), idempotency, fail-open buffer→single job, attachment upload fallback. **Đề xuất:** ưu tiên test cho message-buffer (race/cap/stale), signature guard, idempotency.

---

## Top 3 rủi ro lớn nhất

1. **[HIGH] DTO + `forbidNonWhitelisted` làm rớt webhook thật thành 400** (`dto/chatwoot-webhook-event.dto.ts` + `main.ts:18-25`): payload Chatwoot thực tế có field thừa và event ngoài enum → ValidationPipe reject 400 trước handler ⇒ mất tin, vi phạm yêu cầu "trả 200 + idempotent". Cần kiểm chứng ngay trên payload thật.
2. **[HIGH] Rò rỉ cross-tenant do unique key global** (`chatwoot-conversation.service.ts:27,88`, `chatwoot-message.service.ts:37`): `chatwootConversationId`/`chatwootMessageId` không scope `organizationId`; nhiều account Chatwoot ⇒ ghi đè/đọc nhầm org khác. Vi phạm nguyên tắc kiến trúc số 1.
3. **[HIGH] Sync-lock không được gắn vào luồng sync** (`chatwoot-sync.controller.ts`): service lock tồn tại nhưng không acquire khi chạy sync ⇒ vẫn chạy trùng song song. Đi kèm: verify chữ ký Zalo fail-open khi thiếu header + dùng `JSON.stringify` thay raw body (`zalo-webhook.controller.ts:59-65,232-240`).

---

## Câu hỏi mở / cần chủ dự án xác nhận

- Payload Chatwoot thật khi đến endpoint có vượt qua được `ValidationPipe({forbidNonWhitelisted:true})` không? (Đề nghị test với payload mẫu — đây là rủi ro #1.)
- `chatwootConversationId`/`chatwootMessageId` trong `schema.prisma` hiện là unique global hay composite với `organizationId`? (Quyết định mức độ của finding cross-tenant — cần đối chiếu P8.)
- Hệ thống dùng **một** account Chatwoot duy nhất (nhiều inbox) hay nhiều account? Nếu một account, rủi ro trùng ID giữa org giảm nhưng vẫn nên scope.
- Có cần xử lý `contact_updated` như PRD 4.4 nêu, hay đã bỏ chủ đích?
- `integrations/n8n` chỉ là tài liệu `.md` — xác nhận không có code NestJS cần review.
- Đo p95 webhook thực tế đã đạt <100ms chưa (3 upsert đồng bộ trong request)?
