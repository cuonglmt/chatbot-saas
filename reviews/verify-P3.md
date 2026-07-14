# Verify P3 — Orchestrator, Problem Store & Queue

> Đối chiếu từng bug P3 với code thật (đọc `file:line`). Verdict: ✅ CONFIRMED / ✏️ ADJUSTED / ❌ REFUTED.
> Ngày verify: 2026-06-18. Không sửa code.

## Bảng verdict

| Bug | Mức | Verdict | Bằng chứng (file:line) |
|-----|-----|---------|------------------------|
| BUG-P3-01 | CRITICAL | ✅ CONFIRMED | `orchestrator.service.ts:88-112` |
| BUG-P3-02 | HIGH | ✅ CONFIRMED | `queue-config.service.ts:59` vs `router-agent.service.ts:112` + `message-buffer.processor.ts:48-66` |
| BUG-P3-03 | HIGH | ✅ CONFIRMED | `orchestrator.service.ts:195-213` |
| BUG-P3-04 | HIGH | ✏️ ADJUSTED | `orchestrator.service.ts:99-112` |
| BUG-P3-05 | HIGH | ✅ CONFIRMED | `orchestrator.service.ts:231-238` + `163-169` |
| BUG-P3-06 | MEDIUM | ✅ CONFIRMED | `orchestrator.service.ts:255-256` |
| BUG-P3-08 | MEDIUM | ✏️ ADJUSTED | `message-buffer.service.ts:248-258` + `processor.ts:43` |
| BUG-P3-09 | MEDIUM | ✅ CONFIRMED | `reference-code.util.ts:8` |
| BUG-P3-10 | MEDIUM | ✅ CONFIRMED | `ticket-agent.service.ts:139` |

---

## Chi tiết

### BUG-P3-01 [CRITICAL] — ✅ CONFIRMED
Segmentation chạy trên TOÀN cửa sổ, không idempotency.
- `orchestrator.service.ts:88-92`: `recent` = `findMany({ where:{ conversationId }, orderBy:desc, take: contextMessages(15) })` — **toàn cửa sổ 15 tin gần nhất của conversation**, KHÔNG phải `ids` của batch vừa flush.
- `:99-112`: `analyzer.analyzeConversation({ messages: recent.map(...) })` → chạy LLM extraction trên cả 15 tin mỗi lần flush.
- `ids` (batch thật) chỉ được dùng ở nhánh `issues.length===0` (`:120-124`), KHÔNG dùng cho segmentation/handleIssue.
- Không có cờ idempotency: `grep ticketCreated|idempot|processedAt` trong `orchestrator/**` → **0 match**. `handleIssue` (`:195-213`) cho mọi issue `action==='new'` → `createTicket` + `store.create`. Dedup vùng xám phụ thuộc `problem-decision.ts:48` (`top.similarity >= simHigh=0.85`); dưới ngưỡng + không refcode ⇒ `action='new'` (`:53`) ⇒ tạo Problem + Jira ticket trùng ở flush sau. **Đúng như mô tả.**

### BUG-P3-02 [HIGH] — ✅ CONFIRMED
Job timeout < LLM router timeout.
- `queue-config.service.ts:59`: `timeout: 30000` trong `defaultJobOptions`.
- `router-agent.service.ts:112`: `this.timeoutMs = parseInt(LLM_ROUTER_TIMEOUT_MS, '60000') || 60000` → router tự cho phép 60s.
- `message-buffer.processor.ts:48-66`: job `process-message` add với `attempts/backoff/removeOn*` nhưng **KHÔNG override `timeout`** → kế thừa 30s global. Router (60s) + chat RAG + Jira có thể vượt 30s → Bull giết job → retry (`attempts:3`) chạy lại side-effect đã persist (ticket/problem) → double-create. **Đúng.**

### BUG-P3-03 [HIGH] — ✅ CONFIRMED
createTicket + store.create + linkTicket không nguyên tử.
- `orchestrator.service.ts:196`: `createTicket(ctx, issue)` (gọi Jira, persist `jira_tickets`).
- `:197-212`: `store.create(...)` (Problem riêng, `$transaction` riêng tại `problem-store.service.ts:93-117`).
- `:213`: `linkTicket(problem.id, created.ticketId)`.
Ba bước ở 3 transaction tách rời. Nếu lỗi giữa chừng (vd `store.create` ném sau khi Jira ticket đã tạo), `handleIssue` được bọc try/catch ở `:164-168` nuốt lỗi → Jira ticket mồ côi, không Problem để dedup → flush sau tạo ticket mới. Thứ tự hiện tại là **ticket trước, Problem sau** — ngược với đề xuất (Problem trước). **Đúng.**

### BUG-P3-04 [HIGH] — ✏️ ADJUSTED
Segmentation chạy mọi flush, không gate. Phần lõi đúng, nhưng cần chỉnh chi tiết:
- ✅ Đúng: `orchestrator.service.ts:99-112` gọi `analyzer.analyzeConversation` (LLM tốn kém) MỌI flush; không có guard `isEnabled()` cho analyzer (khác router có `isEnabled()` ở `:127`).
- ✏️ Chỉnh: KHÔNG có chỗ chặn batch chỉ chứa tin agent/bot. Đáng lưu ý `:94-97` & `:102` truyền `senderType` cho analyzer; nhưng buffer chỉ buffer khi... cần xác nhận webhook chỉ buffer `senderType=contact`. Trong orchestrator KHÔNG có `return` sớm khi batch không có tin `contact`. Mô tả "không chặn batch chỉ chứa tin agent/bot" → **đúng về thiếu guard**, nhưng "không gate `isEnabled()`" áp cho analyzer (analyzer không expose `isEnabled()`), không phải router. Mức HIGH hợp lý nhưng nội dung lẫn analyzer/router → ADJUSTED.

### BUG-P3-05 [HIGH] — ✅ CONFIRMED
Reply RAG mỗi issue không bọc try/catch riêng.
- `handleIssue` (`:231-238`): sau khi tạo ticket (`:195-213`), gọi `await this.chat.chat(...)` KHÔNG try/catch riêng. Nếu RAG ném, ngoại lệ truyền lên `:164-168` (try/catch của vòng `for`) → toàn bộ issue bị bỏ (không `parts.push`), `jiraIssueKey` đã có (ticket đã tạo) bị mất khỏi reply. Khách không nhận được mã ticket dù ticket đã tạo thật. **Đúng.** Lưu ý: nhánh fallback `issues.length===0` (`:147-158`) CÓ try/catch — nhưng đó là nhánh khác.

### BUG-P3-06 [MEDIUM] — ✅ CONFIRMED
Gating dùng `Math.min(confidences)`.
- `deliver` (`:255`): `const minConfidence = confidences.length ? Math.min(...confidences) : 0`.
- `:256`: `meetsBar = bypassThreshold || minConfidence >= threshold`. 1 issue confidence thấp kéo cả batch dưới ngưỡng → escalate cả batch. **Đúng** (per-batch min, không per-issue).

### BUG-P3-08 [MEDIUM] — ✏️ ADJUSTED
`drainIfReady` ready nhưng meta null.
- ✅ Có path `meta=null`: `message-buffer.service.ts:248-258` đặt `meta=null` khi `parsed.meta` falsy; `processor.ts:43` `if (result.messageIds.length===0 || !result.meta) return { drained: 0 }` → **batch bị bỏ im lặng, không enqueue, không log warn**. Mất tin về mặt xử lý AI (tin vẫn đã persist DB).
- ✏️ Chỉnh nguyên nhân: mô tả nói "TTL hết". Thực tế Lua (`:185-188`) trả `ready=0` nếu `EXISTS(meta)==0` → khi TTL hết, ready=false (không phải ready+meta-null). Nhánh `ready=1` LUÔN kèm `meta=m` (`:204`). Vậy `ready && meta==null` về lý thuyết khó xảy ra qua Lua bình thường — chỉ khi `parsed.meta` thiếu key/parse lệch. Nguyên nhân "TTL hết" → **không chính xác**; nhưng defensive-gap (silent drop, no warn) là **có thật**. → ADJUSTED (giữ MEDIUM, sửa lý do).

### BUG-P3-09 [MEDIUM] — ✅ CONFIRMED
Regex refcode bắt mọi số ≥6 chữ số.
- `reference-code.util.ts:8`: `/(?:DI|DO|ST|THP|PO)[:\s]*\d+|\b\d{6,}\b/gi`. Nhánh `\b\d{6,}\b` bắt mọi số ≥6 chữ số (SĐT, mã đơn nội bộ). Refcode mạnh này dùng ở `problem-decision.ts:34-40` như tín hiệu mạnh nhất (vượt cả vector) → false-positive append/reopen sai problem. **Đúng.** (Cùng regex trùng lặp tại `ticket-scheduler.service.ts:276` → liên quan BUG-P3-16.)

### BUG-P3-10 [MEDIUM] — ✅ CONFIRMED
`conversationId=null` né `@@unique`.
- `ticket-agent.service.ts:139`: `conversationId: undefined, // null link — avoids unique([org,conversationId]) + Conversation FK`. Comment xác nhận chủ đích né `@@unique([org,conversationId])`. → orchestrator KHÔNG còn unique-guard DB cho ticket; phòng trùng dồn hết về tầng Problem (vốn cũng có lỗ hổng theo P3-01/03). **Đúng.**

---

## Ghi chú phụ (INFO trong báo cáo — kiểm nhanh, đúng)
- Vector write raw `::vector`: `problem-store.service.ts:110-114` — đúng (`UPDATE ... SET embedding=$1::vector`).
- `findSimilar` scope customerId/conversationId, trả `[]` nếu không có scope: `problem-store.service.ts:46-48` — đúng (không dedup org-wide).
- `decide()` đúng spec (refcode > vector≥simHigh > new): `problem-decision.ts:29-54` — đúng.
- Lua atomic append/drain + unique jobId reschedule: `message-buffer.service.ts:103-117, 160-174, 185-210` — đúng.
