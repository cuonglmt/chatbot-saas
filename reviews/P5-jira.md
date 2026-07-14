# P5 — Jira Integration — Review Report

> Reviewer scope: `apps/api/src/integrations/jira/**`
> Chuẩn áp dụng: `docs/REVIEW-PRD.md` (mục 3, 4.5, 5, 6, 8)
> Mode: READ-ONLY (không sửa code)
> Ngày: 2026-06-18

## Tóm tắt tình trạng

Module Jira khá hoàn chỉnh và tách lớp tốt (api / ticket / query / trigger / webhook / batch). Ticket CRUD qua Jira REST v3 với Basic Auth, RBAC đầy đủ trên controller (admin/agent/viewer), tenant isolation hiện diện ở hầu hết query, audit log có, graceful no-op khi thiếu transition đã được xử lý đúng (jira-ticket.service.ts:145-152). Tuy nhiên có **lỗ hổng bảo mật nghiêm trọng nhất ở webhook**: signature guard mặc dù timing-safe nhưng có **nhánh bypass khi `x-atlassian-webhook-identifier` được dùng làm "signature"** (đó là một UUID, không phải HMAC), và **không kiểm tra timestamp/idempotency** → webhook có thể replay và sync trùng. Ngoài ra: dùng endpoint Jira Search v3 `GET /search` (đã deprecated/removed trên Jira Cloud), thiếu propagate `organizationId` ở vài chỗ update/sync, và một số gap về tenant trong webhook (tìm ticket theo `jiraIssueKey` không scope org). Test có 2 file nhưng coverage hẹp và có **test sai logic** (getStats mock 4 count nhưng code gọi 9).

Findings: **2 CRITICAL, 5 HIGH, 7 MEDIUM, 5 LOW, 3 INFO**.

---

## Findings

### CRITICAL

**[CRITICAL] guards/jira-signature.guard.ts:40-52 — Nhánh bypass HMAC qua header `x-atlassian-webhook-identifier`**
Guard chấp nhận signature từ `x-hub-signature` **HOẶC** `x-atlassian-webhook-identifier`. Header thứ hai là một **UUID định danh webhook của Atlassian, KHÔNG phải HMAC** của payload. Nếu request không gửi `x-hub-signature` mà gửi `x-atlassian-webhook-identifier`, guard sẽ lấy UUID đó làm "signature", so sánh với HMAC tính được → luôn fail length-check và ném 401 (may mắn không pass), NHƯNG ý đồ code rõ ràng coi header này là một dạng auth hợp lệ → dễ bị hiểu nhầm là "đã verify". Thực chất Jira Cloud webhook **không ký HMAC mặc định** trừ khi cấu hình "Secret" trong Automation/Connect; `x-atlassian-webhook-identifier` chỉ là id. Đề xuất: bỏ hoàn toàn fallback sang `x-atlassian-webhook-identifier`; chỉ verify HMAC qua header đã thỏa thuận; nếu Jira không ký, dùng cơ chế khác (IP allowlist / shared secret trong path / Atlassian Connect JWT). Tài liệu hóa rõ cơ chế verify thực tế.

**[CRITICAL] jira-webhook.service.ts:52-98 + controller:29-43 — Webhook không idempotent, không chống replay**
PRD 4.5 và mục 3 (event-driven & idempotent) yêu cầu webhook chống xử lý trùng. Hiện tại không có dedup theo event id / `timestamp`, không kiểm tra `event.timestamp` so với `updated` đã lưu. Một event replay (hoặc Jira retry) sẽ ghi đè status/assignee, push lại comment vào `metadata.comments` (jira-webhook.service.ts:200-219 — mảng comment **append vô giới hạn**, không dedup theo comment id), và có thể set `timeResponse`/`timeCompleted` sai. Kết hợp với guard yếu ở trên → nguy cơ tampering/replay thật. Đề xuất: dedup bằng `changelog`/comment id + so sánh `issue.fields.updated` với mốc đã lưu; bỏ qua event cũ hơn; lưu comment theo id (set/upsert) thay vì push.

### HIGH

**[HIGH] jira-api.service.ts:165-179 — Dùng `GET /rest/api/3/search` đã bị Jira Cloud gỡ bỏ**
Endpoint `/search` (GET, offset-based) đã deprecated và **đã bị remove trên Jira Cloud (thay bằng `/search/jql` + token-based pagination)**. `searchIssues` sẽ trả 410/404 trên tenant Cloud hiện tại. Ngoài ra không truyền `maxResults` → PRD yêu cầu pagination ≤100 không được đảm bảo (mặc định Jira 50, có thể đổi). Đề xuất: chuyển sang `POST /rest/api/3/search/jql` với `maxResults<=100` và xử lý `nextPageToken`. (Lưu ý: `searchIssues` hiện không được gọi ở đâu trong module — xem INFO — nhưng vẫn là API public lỗi.)

**[HIGH] jira-webhook.service.ts:59-61 — Tìm ticket theo `jiraIssueKey` KHÔNG scope `organizationId` (cross-tenant)**
`prisma.jiraTicket.findFirst({ where: { jiraIssueKey: issue.key } })` không có `organizationId`. Jira issue key (vd `AM-123`) là duy nhất trong **một Jira instance**, nhưng nếu nhiều org dùng chung 1 Jira project (hoặc key trùng giữa các project được map khác org), webhook của org A có thể cập nhật ticket org B. Vi phạm "Zero cross-tenant access" (NFR mục 5). Webhook payload không mang organizationId nên cần map qua cấu hình project→org hoặc unique global trên `jiraIssueKey`. Đề xuất: thêm `@@unique([jiraIssueKey])` global HOẶC resolve org từ project key trong payload và scope query.

**[HIGH] jira-ticket-query.service.ts:127-133 — `syncFromJira` update thiếu `organizationId` trong where**
`prisma.jiraTicket.update({ where: { id: ticketId } })` chỉ dùng `id`, không có `organizationId`. Tuy `findOne` ở trên đã scope org (an toàn về logic), nhưng update bằng PK-only là anti-pattern tenant và sẽ sai nếu refactor. So sánh với `update()`/`delete()` trong jira-ticket.service.ts dùng `where: { id, organizationId }` (đúng). Đề xuất: thêm `organizationId` vào where cho nhất quán & phòng thủ.

**[HIGH] jira-webhook.service.ts:114-121 — Track timeCompleted chỉ nhận đúng "done", bỏ "closed"/"resolved"**
`getStats` coi cả `done` và `closed` là completed (query.service:160), nhưng webhook chỉ set `timeCompleted` khi `status === 'done'`. Ticket chuyển thẳng sang `closed`/`resolved` (workflow Jira phổ biến) sẽ không bao giờ có `timeCompleted` → sai SLA/analytics. Tương tự `timeResponse` chỉ bắt khi `toString` chứa "progress" — workflow dùng "Investigating"/"Waiting" sẽ trượt. Đề xuất: dùng tập trạng thái cấu hình được (done/closed/resolved) cho completed; cân nhắc set `timeResponse` ở lần status-change đầu tiên ra khỏi open.

**[HIGH] jira-ticket.service.ts:155-176 — `update()` không persist `module`/`issueCategory`/`issueSubCategory`/`customerId`/`asmId`**
`UpdateJiraTicketDto` cho phép `customerId`, `asmId`, `module`, `issueCategory`, `issueSubCategory` (update dto:86-109) nhưng khối `prisma.update.data` (jira-ticket.service.ts:158-175) **không map các field này** → API nhận nhưng âm thầm bỏ qua (silent data loss). Đề xuất: map đầy đủ hoặc loại khỏi DTO; thêm test.

### MEDIUM

**[MEDIUM] jira-webhook.service.ts:90-97 + controller:35-42 — Webhook nuốt lỗi, luôn trả success-ish, nhưng `success:false` trên 200**
Webhook trả HTTP 200 (chống retry — đúng PRD), nhưng body trả `{ success:false, error: <message> }` khi lỗi. Việc đưa `error.message` ra response có thể leak chi tiết nội bộ; và vì luôn 200, lỗi thật bị nuốt → không có cơ chế alert/retry chủ động. Đề xuất: log lỗi + metric/alert; không trả message lỗi chi tiết ra ngoài; cân nhắc đẩy event lỗi vào DLQ để xử lý lại.

**[MEDIUM] jira-trigger-config.service.ts:33-36 — Merge config nông (shallow) làm mất nhánh `conditions`**
`{ ...defaultConfig, ...(org.jiraConfig as any) }` là shallow merge. Nếu org lưu `jiraConfig` chỉ có `{ enabled:false }` hoặc `conditions: { escalatedStatus:false }` (thiếu các sub-key), toàn bộ `conditions`/`ticketDefaults` default bị ghi đè/mất → `shouldCreateTicket` đọc `conditions.lowConfidence?.threshold` undefined. Đề xuất: deep-merge theo từng nhánh (`conditions`, `ticketDefaults`).

**[MEDIUM] jira-trigger.service.ts:154-164 — `batchCreateTickets` query không giới hạn theo điều kiện trigger ở DB, lọc trong app + N+1**
Lấy tối đa `limit||50` conversation rồi gọi `shouldCreateTicket` từng cái (vòng lặp), mỗi `createFromConversation` lại query lại conversation + checkDuplicate + tạo ticket tuần tự (N+1, network đồng bộ với Jira trong vòng lặp). Với batch lớn dễ chạm rate limit Jira và chậm. PRD NFR không đặt mục tiêu cho batch nền nhưng nên đưa vào queue. Đề xuất: đẩy qua Bull queue, hoặc ít nhất giới hạn + backoff; tránh re-fetch conversation trong `createFromConversation` khi đã có.

**[MEDIUM] jira-trigger.service.ts:46-53 — `force:true` bỏ qua duplicate check → có thể tạo ticket trùng Jira nhưng vỡ ở DB**
Khi `options.force`, code bỏ qua `existingTicket` và đi thẳng tạo ticket. `jiraTicketService.create` vẫn check duplicate (jira-ticket.service.ts:32-39) → sẽ ném ConflictException **sau khi đã không tạo Jira** (vì check trước createIssue), nên Jira không bị trùng — OK. Nhưng hành vi `force` thực chất KHÔNG force được (vẫn bị chặn ở service). Mâu thuẫn ngữ nghĩa: controller hứa "force" nhưng service chặn. Đề xuất: thống nhất — hoặc force thật (truyền cờ xuống create để bỏ check), hoặc bỏ tham số force gây hiểu nhầm.

**[MEDIUM] jira-ticket.service.ts:32-39 + schema unique — Duplicate check vs unique constraint không khớp về `isDuplicate`**
`checkDuplicate` lọc `isDuplicate:false` (query.service:109-116) nhưng DB unique là `@@unique([organizationId, conversationId])` (schema:883) — không tính `isDuplicate`. Nếu một ticket cũ bị đánh dấu `isDuplicate:true`, `checkDuplicate` trả null (tưởng chưa có) → `createIssue` tạo Jira issue mới thành công, rồi `prisma.create` **vỡ vì unique constraint** → đã tạo issue Jira mồ côi (orphan) không có bản ghi DB. Đề xuất: bắt lỗi P2002 sau createIssue (rollback/comment), hoặc thêm `isDuplicate` vào unique, hoặc check duplicate không lọc isDuplicate.

**[MEDIUM] jira-ticket.service.ts:41-84 — createIssue (network) trước prisma.create: không có bù trừ khi DB fail → orphan Jira issue**
Issue được tạo trên Jira trước; nếu `prisma.jiraTicket.create` lỗi (unique, DB down), Jira issue đã tồn tại nhưng DB không có → orphan, và lần sau tạo lại sẽ trùng trên Jira. Đề xuất: try/catch quanh prisma.create, nếu fail thì xóa/đánh dấu Jira issue vừa tạo, hoặc lưu DB (pending) trước rồi gọi Jira.

**[MEDIUM] jira-trigger.service.ts:126 — `customerIdJira: conversation.customerId || 'unknown'` gửi giá trị rác lên Jira**
`customerId` nội bộ (UUID) bị nhồi vào `customerIdJira` (field account Jira), fallback `'unknown'`. Không phải account id Jira hợp lệ; nếu sau này map vào custom field reporter/customer sẽ lỗi. Hiện chỉ lưu DB nên ít hại, nhưng sai ngữ nghĩa. Đề xuất: tách rõ customerId nội bộ vs customerIdJira; không dùng UUID làm Jira id.

### LOW

**[LOW] jira-webhook.service.ts:225-238 — `validateSignature` dead code, lặp logic với guard**
Hàm này không được controller/guard gọi (guard tự verify). Dùng `require('crypto')` inline thay vì import. Đề xuất: xóa hoặc gộp vào guard để 1 nguồn sự thật.

**[LOW] jira-api.service.ts:74, 86 — Log "initialized successfully" ngay cả khi chưa cấu hình**
Constructor warn nếu thiếu config nhưng vẫn log "initialized successfully" (line 86) và vẫn build Basic auth từ chuỗi rỗng (`:`). Gây nhầm lẫn vận hành. Đề xuất: chỉ log success khi đủ config; hoặc đánh dấu `configured=false`.

**[LOW] jira-field-mapper.ts:141 — Magic string custom field id `customfield_10823` hardcode**
Trong khi các custom field khác đọc từ config, `startDate` hardcode `customfield_10823`. Không cấu hình được cho tenant/instance khác. Đề xuất: đưa vào config như các field còn lại.

**[LOW] jira-batch.service.ts:76-88 — `getBatchStats` trả placeholder cứng (0,0,0)**
Hàm trả giá trị giả; controller không expose nhưng vẫn là dead/misleading code. Đề xuất: implement thật hoặc xóa.

**[LOW] jira-trigger-config.service.ts:17-31 + jira-api.service.ts — Đọc `process.env` trực tiếp thay vì ConfigService**
`getTriggerConfig` dùng `process.env.JIRA_DEFAULT_PRIORITY` v.v. trực tiếp, lệch convention NestJS ConfigService dùng ở nơi khác. Đề xuất: tiêm ConfigService cho nhất quán/testable.

### INFO

**[INFO] jira-api.service.ts — Basic Auth email+token đúng PRD; không log token.** `Authorization` header build từ env, không xuất hiện trong log. `handleApiError` log `JSON.stringify(data)` của response lỗi Jira — thường không chứa credential, nhưng nên rà soát để chắc chắn không log payload nhạy cảm. (Đáp ứng "không leak credential".)

**[INFO] searchIssues / addComment / getIssue được export nhưng `searchIssues`/`addComment` không có caller trong module Jira.** `addComment` có thể được orchestrator (P3) dùng — xem cross-module. Nếu không dùng, là dead surface.

**[INFO] RBAC & tenant decorator đầy đủ trên 3 controller (ticket/trigger/batch); webhook controller public + guard.** Phân quyền khớp PRD: viewer read-only, agent CRUD trừ delete, admin delete + config + batch-trigger. Tốt.

---

## Đánh giá Test (2 spec files)

- `jira-api.service.spec.ts`: cover createIssue (cơ bản, assignee, labels, error), getIssue, updateIssue, search, addComment, transition, getTransitions. **Tốt ở mức happy-path**, nhưng:
  - Không test `validateCreateIssueParams` (summary rỗng/quá dài, priority/issuetype/projectKey invalid).
  - Không test `mapCustomFields`/`formatDescription` (ADF, URL/label bold) — phần logic field-mapper hoàn toàn **chưa có test**.
  - Không test `handleApiError` mapping theo status (401/403/429/5xx → message).
- `jira-ticket.service.spec.ts`:
  - **Test sai/lỏng**: `getStats` test (line 351-367) chỉ mock 4 lần `count` và assert object 4 key, nhưng code thực gọi **9 count** và trả 9 key (query.service:144-183). Test pass do `toEqual` so với object rút gọn + các count thừa trả `undefined`/mock mặc định — **không phản ánh hành vi thật**, dễ che lỗi.
  - `update` test không cover nhánh "no transition found" (graceful no-op) — đây là yêu cầu PRD trọng tâm, **chưa được test**.
  - Không test cross-tenant (findOne của org khác), không test `force`/`isDuplicate` edge.
- **Hoàn toàn thiếu test**: `jira-webhook.service` (idempotency, timeCompleted, SLA pause), `jira-signature.guard` (timing-safe, fail-closed prod, bypass header), `jira-trigger.service`/`config` (shouldCreateTicket, shallow-merge), `jira-batch.service`.
- Coverage thực tế xa mục tiêu PRD ≥80% service layer (NFR mục 5).

---

## Top 3 rủi ro lớn nhất

1. **Webhook auth yếu + không idempotent (CRITICAL x2)** — fallback `x-atlassian-webhook-identifier` không phải HMAC, không chống replay/dedup; comment append vô hạn vào metadata. Kẻ tấn công/replay có thể sửa status/assignee/time của ticket.
2. **Cross-tenant trên webhook + endpoint Search v3 đã bị Jira Cloud gỡ (HIGH)** — `findFirst by jiraIssueKey` thiếu org scope → rò rỉ cross-tenant nếu dùng chung Jira; `GET /search` sẽ 404/410 trên Cloud.
3. **Data integrity: orphan Jira issue + silent data loss khi update + duplicate/isDuplicate mismatch (MEDIUM nhóm)** — createIssue trước DB create không có bù trừ; update bỏ qua nhiều field DTO; checkDuplicate lệch unique constraint.

---

## Câu hỏi mở / cần chủ dự án xác nhận

1. Jira Cloud của các bạn có **cấu hình HMAC secret** cho webhook không (Automation/Connect)? Nếu không, cơ chế verify thực tế là gì — phải xác định lại guard.
2. Một Jira project có dùng chung cho nhiều org không? Nếu có, cần map project→org để webhook scope đúng tenant (hiện đang giả định `jiraIssueKey` global-unique nhưng schema không ép unique global).
3. Workflow Jira thực tế: trạng thái "completed" gồm những status nào (done/closed/resolved)? Để sửa logic `timeCompleted`/`getStats` cho khớp.
4. Việc dùng `GET /rest/api/3/search` — instance hiện tại còn chạy được không, hay cần migrate sang `/search/jql` ngay? (Phân biệt thiếu-code thật vs sẽ vỡ runtime theo mục 8.)
5. Tham số `force` ở trigger có nên thực sự bypass duplicate check (tạo nhiều ticket cho 1 conversation) không — hiện bị service chặn nên `force` vô nghĩa.
