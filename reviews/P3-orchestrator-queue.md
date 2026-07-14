# Review P3 — Orchestrator, Problem Store & Queue

> Phạm vi: `apps/api/src/orchestrator/**`, `apps/api/src/modules/problems/**`, `apps/api/src/queue/**`, `apps/api/src/scheduler/**`
> Chuẩn đối chiếu: `docs/REVIEW-PRD.md` (mục 3, 4.3, 6) + `docs/agent-orchestrator-design.md`
> Ngày: 2026-06-18 — Review READ-ONLY (không sửa code)

## 1. Tóm tắt tình trạng

Kiến trúc 2-tier được hiện thực **đúng ý đồ thiết kế và khá chắc tay**: debounce buffer dùng Redis LIST làm source-of-truth + Bull delayed wakeup (Lua atomic append/drain), `decide()` đúng ưu tiên refcode > vector ≥ simHigh và vùng xám → new, các action new/append/reopen ánh xạ đúng, vector ghi qua raw `::vector`, reopen graceful no-op khi Jira thiếu transition, scheduler bỏ qua `AI_ENABLED_INBOXES` để tránh double-create. Các điểm nóng race/loop trong PRD phần lớn đã được xử lý có chủ đích và có comment giải thích.

Tuy vậy vẫn còn một số **lỗ hổng logic thật trong code** (không phải config): segmentation chạy trên *toàn cửa sổ hội thoại* mỗi lần flush nên có thể **tạo trùng Problem/ticket qua nhiều lần flush** khi dedup trượt; `findUnique` với khóa hợp lệ-một-trường nhưng dùng kèm `organizationId` ở `jiraTicket.update` (where compound) và một số khe race nhỏ; queue `timeout` 30s ngắn hơn `LLM_ROUTER_TIMEOUT_MS` 60s gây job chết oan. Test có nhưng mỏng ở các nhánh rủi ro cao (reopen e2e, double-flush, fallback).

Tổng: **1 CRITICAL, 4 HIGH, 6 MEDIUM, 5 LOW, 3 INFO.**

---

## 2. Findings

### CRITICAL

**[CRITICAL] orchestrator.service.ts:88-112 (cùng 195-213) — Segmentation chạy trên TOÀN cửa sổ hội thoại → double-create Problem/ticket qua các lần flush.**
`process()` lấy `recent` = `ORCH_CONTEXT_MESSAGES` (15) tin gần nhất và đưa **toàn bộ** vào `analyzer.analyzeConversation`, rồi với mỗi issue có action `new` sẽ `ticketAgent.createTicket` + `store.create`. Batch buffer (`ids`) chỉ được dùng cho nhánh 0-issue (dòng 120). Hệ quả: nếu khách nhắn → flush #1 tạo ticket cho issue A; vài chục giây sau nhắn tiếp → flush #2 segmentation vẫn "thấy" issue A trong 15 tin gần nhất và **re-extract lại issue A**. Lúc đó dedup là phòng tuyến duy nhất chống tạo trùng, nhưng:
- dedup chỉ chặn được khi embedding/vector hoặc refcode khớp; issue diễn đạt hơi khác (cosine < `PROBLEM_SIM_HIGH` 0.85, không có refcode) → rơi vào vùng xám → **`action='new'` → tạo Problem + ticket Jira mới lần nữa**.
- khác hẳn ticket-scheduler vốn có cờ `ticketCreated` ở conversation để dừng. Orchestrator **không có cờ idempotency theo conversation/issue**.

PRD mục 4.3 + tiêu chí "không double-create ticket" áp dụng cho cả nội bộ orchestrator, không chỉ orchestrator-vs-scheduler. Đây là rủi ro tạo ticket trùng thực tế cao trong luồng chat nhiều lượt.
**Đề xuất:** segmentation chỉ nên chạy trên **batch vừa flush (`ids`)** (vẫn nạp `recent` làm history cho ngữ cảnh, nhưng issue mới chỉ trích từ tin trong batch); hoặc thêm guard idempotency: lưu fingerprint issue đã xử lý cho conversation và bỏ qua nếu đã có Problem `open/reopened` khớp trong cùng conversation (mở rộng `findSimilar` scope theo `conversationId` đã có sẵn — hạ ngưỡng khi cùng conversation).

---

### HIGH

**[HIGH] queue-config.service.ts:59 vs router-agent.service.ts:112 — Job timeout (30s) < LLM router timeout (60s) → job bị Bull giết giữa chừng rồi retry, gây side-effect trùng.**
`defaultJobOptions.timeout = 30000`. Nhưng `LLM_ROUTER_TIMEOUT_MS` mặc định 60000, và một batch nhiều issue gọi `chat.chat` (RAG+LLM) tuần tự còn lâu hơn. Khi Bull timeout, job fail → retry (attempts=3). Vì ticket/problem **đã được persist trước khi gửi Chatwoot**, lần retry sẽ chạy lại `handleIssue` → tạo thêm ticket/problem (lại dính vấn đề CRITICAL ở trên). Lưu ý job `process-message` enqueue từ buffer-processor (dòng 60-65) **không set `timeout`** nên kế thừa 30s từ default.
**Đề xuất:** nâng `timeout` của job `process-message` lên > tổng thời gian xử lý kỳ vọng (vd 120s, hoặc bằng `LLM_ROUTER_TIMEOUT_MS * maxRounds + lề`), hoặc tắt timeout cho queue này và dựa vào timeout nội bộ của từng lời gọi LLM.

**[HIGH] orchestrator.service.ts:195-213 — `createTicket` + `store.create` + `linkTicket` không nguyên tử; lỗi giữa chừng để lại Problem mồ côi hoặc ticket không gắn Problem.**
Trình tự: tạo ticket Jira (side-effect ngoài DB) → `store.create` (Problem) → `linkTicket`. Nếu `store.create` ném lỗi sau khi ticket Jira đã tạo → ticket Jira tồn tại nhưng không có Problem → lần flush sau lại tạo ticket mới (vì dedup dựa trên Problem store, mà Problem chưa được tạo). Toàn bộ `handleIssue` nằm trong try/catch chỉ log (dòng 163-168), nên lỗi bị nuốt và vòng lặp tiếp tục.
**Đề xuất:** tạo Problem **trước** (kèm ticketId=null), rồi tạo ticket Jira, rồi link — để dedup luôn thấy Problem ngay cả khi Jira fail; hoặc bọc create+link trong cùng đơn vị bù trừ (compensating). Tối thiểu: ghi log mức error rõ ràng + metric khi nhánh này lỗi.

**[HIGH] orchestrator.service.ts:99-112 — Segmentation (LLM tốn kém) chạy MỌI flush, không gate theo `analyzer.isEnabled()` và không chặn batch chỉ chứa tin của agent/bot.**
`analyzeConversation` được gọi vô điều kiện. Nếu LLM segmentation chưa cấu hình, hành vi phụ thuộc implementation của analyzer (có thể trả 0 issue → rơi xuống Tier-2/fallback — chấp nhận được, nhưng tốn 1 lời gọi). Nghiêm trọng hơn: buffer **chỉ reset timer cho tin contact** theo thiết kế (design §6), nhưng processor flush rồi orchestrator nạp `recent` gồm cả tin agent/bot; không có kiểm tra "batch này có tin khách không" trước khi chạy segmentation + tạo ticket. Một flush kích bởi cap/maxWait khi tin cuối là bot vẫn chạy full pipeline.
**Đề xuất:** sớm return nếu batch (`ids`) không có tin `senderType='contact'`; cân nhắc `if (!this.analyzer.isEnabled()) → bỏ qua segmentation, đi thẳng nhánh router/fallback`.

**[HIGH] orchestrator.service.ts:231-236 — Reply RAG gọi `chat.chat` mỗi issue và KHÔNG bọc try/catch riêng; một issue lỗi RAG làm hỏng cả issue đó (mất ticket khỏi reply tổng hợp dù ticket đã tạo).**
Nếu `chat.chat` ném (LLM/embedding lỗi tạm thời) sau khi đã `createTicket`/`recordOccurrence`/`markReopened`, exception thoát lên loop try/catch (dòng 164) → issue bị bỏ, **không push vào `parts`** → reply gửi khách thiếu thông tin về ticket vừa tạo; còn side-effect Jira/Problem thì đã xảy ra. Vùng xám giữa "đã làm việc" và "không báo cho khách".
**Đề xuất:** tách try/catch quanh `chat.chat`; nếu lỗi vẫn push `parts` với reply mặc định ("đã ghi nhận, bộ phận sẽ liên hệ") + ticket key để khách vẫn nhận được mã.

---

### MEDIUM

**[MEDIUM] orchestrator.service.ts:255-281 — Gating confidence dùng `Math.min(...confidences)` → một issue confidence thấp kéo cả batch xuống escalate, kể cả khi các issue khác trả lời tốt.**
Với batch N issue, chỉ cần 1 issue RAG confidence thấp (no_match=0.1) là `minConfidence < threshold` → toàn bộ reply gộp không gửi, gắn `needs-agent`. Có thể hợp lý (thận trọng) nhưng lệch kỳ vọng "auto-resolve 70%". Không thấy tài liệu/PRD chốt là min hay trung bình.
**Đề xuất:** xác nhận chủ đích; cân nhắc gửi phần trả lời tự tin + escalate riêng phần thấp, hoặc dùng ngưỡng theo trung bình có trọng số.

**[MEDIUM] orchestrator.service.ts:57 vs .env — `AI_CONFIDENCE_THRESHOLD` mặc định `0.70`, trùng giá trị `CONFIDENCE_SCORE.medium=0.7`; so sánh `>=` → reply "medium" vừa khít ngưỡng.**
`res.confidence='medium'` → 0.7 ≥ 0.7 = true → gửi. Nếu ý đồ là chỉ "high" mới auto-reply thì đây là off-by-design. Magic numbers `CONFIDENCE_SCORE` hard-code (dòng 25-30) không cấu hình được, lệch tiêu chí PRD 4.2 "confidence threshold cấu hình được".
**Đề xuất:** làm rõ ngưỡng mong muốn; cân nhắc đưa map confidence ra config.

**[MEDIUM] message-buffer.service.ts:248-258 + processor:43 — Khi `drainIfReady` trả ready nhưng `meta` null (key meta hết TTL giữa chừng) → batch bị bỏ im lặng (`return { drained: 0 }`), tin trong list coi như mất.**
Lua `drainIfReady` chỉ trả `meta` khi `EXISTS(meta)`. Nếu list còn nhưng meta đã EXPIRE (TTL 300s, edge), nhánh ready bị bỏ qua ở processor dòng 43-45 mà không re-enqueue. Hiếm nhưng là mất tin im lặng — vi phạm "không mất tin" (PRD 4.4).
**Đề xuất:** nếu `messageIds.length>0` mà thiếu meta, fallback enqueue single job theo messageId cuối, hoặc log warn rõ ràng.

**[MEDIUM] reference-code.util.ts:8 — Regex refcode `\b\d{6,}\b` bắt mọi số ≥6 chữ số → số điện thoại/mã đơn vô tình trùng giữa 2 vấn đề khác nhau bị coi là cùng problem (false-positive append/reopen).**
`decide()` coi refcode-overlap là tín hiệu mạnh nhất, độc lập similarity. Hai issue khác nhau cùng chứa "0901234567" (SĐT) → ép append/reopen sai. Cùng regex đang dùng ở scheduler nên hành vi nhất quán nhưng cùng rủi ro.
**Đề xuất:** loại số thuần ≥6 chữ số khỏi nhóm "definite match", hoặc chỉ coi prefix có tiền tố (DO/DI/ST/THP/PO) là refcode mạnh; số trần để vào tín hiệu phụ.

**[MEDIUM] ticket-agent.service.ts:139 (conversationId=null) — Orchestrator cố ý tạo ticket với `conversationId=null` để né `@@unique([org,conversationId])`, làm MẤT lớp chống trùng cấp DB cho ticket do orchestrator tạo.**
Comment giải thích rõ chủ đích (1 conversation nhiều issue → nhiều ticket). Đánh đổi: orchestrator mất hoàn toàn unique-guard DB, chỉ còn dựa vào Problem-store dedup (vốn có lỗ vùng xám ở CRITICAL). Hai luồng (scheduler có unique, orchestrator không) không đồng nhất về bảo vệ.
**Đề xuất:** bổ sung guard ở tầng Problem (unique theo `(org, conversationId, normalized-issue-key)` hoặc theo refcode) để bù phần unique DB đã bỏ.

**[MEDIUM] router-agent.service.ts:188 — `messages.push({role:'tool',...})` nhưng nếu trong cùng vòng có cả `escalateToHuman`/`smalltalk` (return sớm) lẫn tool khác, các tool_call còn lại không được trả `tool` message; model ở vòng sau có thể nhận tool_calls thiếu phản hồi.**
Khi `tool_choice:'auto'` trả nhiều tool_calls, vòng for return ngay khi gặp smalltalk/escalate → các tool_call_id khác không có message `tool` tương ứng. Với return sớm thì không chạy vòng tiếp nên thường vô hại, nhưng nếu provider trả mix tool đòi tiếp tục thì state messages không hợp lệ. Edge thấp xác suất.
**Đề xuất:** xử lý 1 tool_call/lần (lấy `toolCalls[0]`) hoặc đảm bảo mọi tool_call được trả lời trước khi push vòng kế.

---

### LOW

**[LOW] orchestrator.service.ts:296-310 `updateMetrics` — read-modify-write không nguyên tử trên `aiConfidenceAvg`; hai job song song cùng conversation có thể ghi đè trung bình.**
Tính trung bình bằng đọc rồi update; race nhẹ làm lệch metric (không ảnh hưởng nghiệp vụ). Có thể chuyển sang biểu thức increment thuần SQL hoặc chấp nhận.

**[LOW] ticket-scheduler.service.ts:222-230 — Nhánh `else if (analysis.issues.length===0)` không bao giờ đạt tới** (đã `continue` ở dòng 161-165 khi 0 issue). Dead code; gây hiểu nhầm logic markProcessed.
**Đề xuất:** xóa nhánh chết.

**[LOW] queue-config.service.ts:86-88 — Bull Board password mặc định `'change-me'` + username `'admin'`; nếu `BULL_BOARD_ENABLED` mặc định true mà không đổi pass → lộ dashboard queue.**
Config-ops nhưng default nguy hiểm. Đề xuất default `enabled=false` hoặc bắt buộc env.

**[LOW] orchestrator.service.ts:74 — `customerName` fallback 'Khách hàng' rồi dùng làm `userMessage` cho router khi batch rỗng (dòng 133 `combined || customerName`)** → router nhận tên người làm "tin nhắn". Edge hiếm (batch rỗng) nhưng vô nghĩa ngữ nghĩa.

**[LOW] reference-code.util.ts vs ticket-scheduler.service.ts:276 — Regex refcode bị trùng lặp ở 2 nơi** (util đã có comment "mirrors"). Scheduler nên import `extractReferenceCodes` thay vì giữ regex riêng để tránh phân kỳ. Maintainability.

---

### INFO

**[INFO] Các điểm PRD nêu đã được xử lý đúng — ghi nhận:**
- Vector write raw `::vector`: đúng (`problem-store.service.ts:110-114`, transaction tạo row rồi UPDATE embedding).
- `findSimilar` scope bắt buộc `customerId` hoặc `conversationId`, trả `[]` nếu thiếu (dòng 46-48) → không dedup org-wide cross-customer. Tốt cho multi-tenancy.
- `decide()` đúng spec §8: refcode > vector ≥ simHigh; vùng xám → new; open/reopened → append; resolved/closed → reopen (`problem-decision.ts`). Có unit test.
- Reopen graceful no-op khi Jira thiếu transition: `jira-ticket.service.ts:137-152` log warn + vẫn update DB. Đúng tiêu chí PRD.
- Scheduler bỏ qua `AI_ENABLED_INBOXES`: `ticket-scheduler.service.ts:114-118` `notIn`. **Kiểu dữ liệu khớp** — `chatwoot_inbox_id` là `String` trong `schema.prisma:600`, allowlist cũng `string[]` → so sánh đúng (không phải bug).
- Race debounce flush: Lua atomic LRANGE+DEL (drain) và reschedule dùng jobId UNIQUE khi re-arm từ trong job đang chạy (`message-buffer.service.ts:160-174`, processor:37-40) → không strand buffer, không reschedule delay=0 vô hạn (processor:34). Xử lý tốt, có comment.
- Fail-open buffer → single job, và `addMessage` KHÔNG rethrow lỗi schedule wakeup để tránh double-process (`message-buffer.service.ts:140-148`). Lý luận đúng.
- Router timeout dùng `Promise.race` + `unref()` timer, `maxRounds` có `|| default` chống NaN. Xử lý cẩn thận.

**[INFO] `OrchestratorJob.chatwootInboxId: number` (orchestrator.service.ts:20) vs `chatwoot_inbox_id: String` ở DB.** Orchestrator không query DB bằng field này (chỉ truyền vào metadata/inboxSystem.resolve qua `String(...)` ở ticket-agent:124) nên không gây bug, nhưng kiểu không nhất quán xuyên hệ thống — dễ gây nhầm sau này.

**[INFO] Test coverage mỏng ở nhánh rủi ro cao.** Có spec cho `decide()`, `aggregateReply`, router, và orchestrator happy-path (new/append). **Thiếu test**: double-flush tạo trùng (CRITICAL), reopen end-to-end qua orchestrator, nhánh `chat.chat` lỗi giữa pipeline, drainIfReady khi meta null, job timeout/retry idempotency. PRD mục tiêu ≥80% service layer.

---

## 3. Top 3 rủi ro lớn nhất

1. **Double-create Problem/ticket trong chính orchestrator** (CRITICAL, orchestrator.service.ts:88-112/195-213): segmentation chạy trên cả cửa sổ hội thoại mỗi flush + không có cờ idempotency theo conversation → flush lặp lại re-extract issue cũ, dedup vùng xám trượt → tạo ticket Jira trùng. Đây là lỗi code thật, không phải config.
2. **Job timeout 30s < router/LLM timeout 60s** (HIGH, queue-config.service.ts:59): Bull giết job giữa pipeline → retry chạy lại side-effect đã persist → nhân đôi ticket/problem. Khuếch đại rủi ro #1.
3. **Create ticket + create Problem + link không nguyên tử / reply RAG lỗi nuốt im lặng** (HIGH, orchestrator.service.ts:195-236): lỗi giữa chừng để lại ticket mồ côi (không có Problem để dedup lần sau) hoặc gửi khách reply thiếu mã ticket dù đã tạo.

## 4. Câu hỏi mở cho chủ dự án

- Segmentation **chủ đích** chạy trên toàn cửa sổ 15 tin hay chỉ trên batch vừa flush? Nếu toàn cửa sổ, cơ chế nào chống re-create ngoài Problem-dedup?
- Gating confidence dùng **min** của các issue là cố ý (thận trọng) hay nên theo từng issue?
- Ngưỡng auto-reply mong muốn là "medium" (0.70) hay chỉ "high"? `CONFIDENCE_SCORE` có nên cấu hình được?
- Có chấp nhận bỏ unique-guard DB cho ticket orchestrator (conversationId=null) không, hay cần guard bù ở tầng Problem?
