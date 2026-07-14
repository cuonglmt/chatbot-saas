# Spec — Upgrade_02: Relearning mở rộng (full-conversation, chắt lọc)

> Mục tiêu (user 2026-07-12): học từ **MỌI câu trả lời staff** đáng học — nhưng **(a) chắt lọc chỉ cái thật sự đáng**, và **(b) học từ FULL conversation** (cả luồng vấn đề→giải quyết), KHÔNG chỉ 1 tin reply.
> Nền: [[Core_RAG_Upgrade_01]] (relearning hiện tại chỉ gap-triggered, ~12 draft). Phase B `DraftJudgeService` (đã có) dùng làm cổng chắt lọc.
> Nguyên tắc: không fine-tune · không auto-approve (người vẫn duyệt) · cờ default OFF · bám dữ liệu thật, không đoán.

## Hiện trạng đã VERIFY (2026-07-12, DB probe)
- Relearning hiện tại (`relearning-pairing.service.ts`): **chỉ chạy khi có RAG-miss gap** → 11 gap resolved → ~12 draft. ĐÃ đọc transcript (khách + ASM sau miss, ≤`RELEARNING_MAX_MESSAGES`=40, cắt 4000 ký tự) và trích **1 cặp Q/A** (LLM, gate `isResolved`+confidence ≥ `RELEARNING_MIN_CONFIDENCE`=0.6).
- **Raw staff answers có sẵn, phần lớn CHƯA học:**
  - `chatwoot_messages`: **966 `outgoing/user`** = staff trả lời khách THẬT (verify: 0 cái là `🤖` AI-draft; mẫu là hội thoại xử lý qua lại). **Có `conversation_id`** → thread sạch.
  - `zalo_group_messages`: **361 `is_oa=true`** (ASM/OA reply, sạch) — nhưng **KHÔNG có thread/reply-to id** → cắt hội thoại trong nhóm đông rất khó.
- `chatwoot_conversations` **CÓ `status`** (`resolved` **148** / `pending` 578 / `open` 47) + `resolved_at` + `last_message_at`. **196 conversation có ≥1 staff reply** → tập ứng viên học rõ ràng.
- 421 draft cũ (bot AI-draft) đã bulk-reject; queue còn 12 draft staff-thật.

## Non-goals
- Không fine-tune, không đổi embedding.
- Không auto-approve KB (vẫn qua `/knowledge-learning` người duyệt).
- Chưa làm oa_send group persistence khác (đã có `zalo_group_messages`).

---

## Quyết định thiết kế

### D1 — Nguồn "full conversation" CHÍNH = Chatwoot conversation (không phải Zalo group)
Lý do (grounded): `chatwoot_messages` có `conversation_id` → ranh giới hội thoại **rõ ràng** (incoming của khách + outgoing/user của staff trong 1 thread). Zalo group KHÔNG có thread id → không cắt được hội thoại đáng tin trong nhóm đông → **giữ Zalo group ở đường gap-anchored hiện tại**, đường mở rộng dùng Chatwoot conversation.

### D2 — Học từ FULL conversation, tổng hợp cả luồng
Feed **toàn bộ transcript của 1 conversation** (mọi incoming+outgoing theo thứ tự thời gian) cho LLM → **tổng hợp** thành 1 mục tri thức tự-đủ-nghĩa: *vấn đề (chuẩn hoá) → nguyên nhân gốc → các bước xử lý*. KHÔNG trích 1 câu reply đơn lẻ (nguyên nhân/gốc thường lộ ra giữa hội thoại). Output vẫn là `{question, answer}` để tái dùng `capture()`, nhưng `answer` là bản tổng hợp của cả luồng.

### D3 — Chắt lọc NHIỀU LỚP (điểm mấu chốt user yêu cầu)
1. **Điều kiện vào**: conversation phải có ≥1 tin khách + ≥1 tin staff (`outgoing/user`) + đã "kết thúc" (xem Open Q1).
2. **Cổng trích (LLM)**: đặt `isResolved` (có giải pháp thực) + **`isGeneralizable`** (kiến thức dùng lại được, KHÔNG phải xử lý cá biệt 1 đơn/1 khách — đây là lý do 421 draft cũ bị drop) + confidence ≥ ngưỡng.
3. **Cổng `DraftJudgeService` (Phase B, đã có + validate)**: chấm cặp trích được → **chỉ `keep`/`review` mới capture**, `drop` bỏ ngay (KHÔNG tạo draft). Đây là bộ chắt lọc đã chứng minh (drop đúng 416/433 rác).
4. **Dedup**: vs KB đã indexed (title-key + tuỳ chọn vector) — đã có trong DraftJudge.

### D4 — Không xử lý lại + không flood
- Đánh dấu conversation đã quét (Open Q2) để không lặp.
- Judge + isGeneralizable tự giới hạn số lượng (đa số hội thoại vận hành vụn vặt → bị loại), nên KB chỉ nhận cái tinh.

### D5 — An toàn/chi phí
- Batch cron, gate `RELEARNING_CONV_SCAN_ENABLED` (default OFF). Mỗi conversation tốn 1 LLM (trích) + 1 LLM (judge, qua `nine`). Rate-limit + `--limit` như backfill.
- Reuse `capture(trusted:true)` → vào đúng vòng `/knowledge-learning` (người duyệt cuối).

---

## Hạng mục công việc (dự kiến)

- **W1 — `ConversationLearningService`** (module relearning): `scanClosedConversations(orgId, opts)` → chọn conversation ứng viên chưa học → dựng full transcript từ `chatwoot_messages` (order theo `created_at`) → LLM trích (D2) → gate isResolved+isGeneralizable+confidence → `DraftJudgeService.judge` → chỉ keep/review thì `learning.capture`.
- **W2 — Đánh dấu đã-quét** (Open Q2): cột/bảng mark conversation đã xử lý (vd `chatwoot_conversations.learned_at` hoặc bảng `relearning_processed`).
- **W3 — Cron/scheduler**: `@Cron` quét định kỳ conversation "đã đóng" trong cửa sổ thời gian, gated cờ.
- **W4 — Prompt tổng hợp full-conversation** (D2): khác prompt gap hiện tại (đó là "trích 1 Q/A từ thread sau miss"); prompt mới tổng hợp cả luồng + bắt buộc `isGeneralizable`.
- **W5 — Script `backfill-conversation-learning.ts`** (dry-run/apply, giống backfill-draft-judge) để học từ backlog conversation đã có.
- **W6 — Test**: unit (parse, gate isGeneralizable, judge-drop→skip capture); integration mẫu conversation.

## Cờ env (default OFF)
| Cờ | Ý nghĩa |
|---|---|
| `RELEARNING_CONV_SCAN_ENABLED` | bật quét học từ Chatwoot conversation |
| `RELEARNING_CONV_MIN_CONFIDENCE` | ngưỡng confidence trích (mặc định 0.6) |
| `RELEARNING_CONV_MAX_MESSAGES` | cap số tin/transcript |
| (reuse) `KB_DRAFT_JUDGE_*` | cổng chắt lọc Phase B |

---

## Open questions
**✅ Đã verify (2026-07-12):**
1. **"Conversation đã kết thúc"**: `chatwoot_conversations.status='resolved'` (**148** cái) + `resolved_at`/`last_message_at` có sẵn → dùng làm bộ lọc chính (ứng viên = resolved & có staff reply; hoặc heuristic im lặng ≥N giờ cho pending). KHÔNG cần đoán.
2. **Đánh dấu đã-quét**: KHÔNG có cột sẵn → đề xuất **`chatwoot_conversations.metadata.learnedAt`** (JSON, KHÔNG migration — mirror pattern `metadata.judge` của Phase B). Chốt khi code.

**Còn cần quyết:**
3. **1 hay nhiều Q/A mỗi conversation?** — 1 hội thoại có thể nhiều vấn đề. Đề xuất: LLM trả 0..n cặp, mỗi cặp qua judge riêng.
4. **Chatwoot conversation có phải luôn là 1 khách 1 vấn đề?** — bridge tạo contact theo Zalo userId; 1 conversation có thể dài nhiều ngày/nhiều vấn đề. → ảnh hưởng cách cắt "đơn vị học".
5. **Zalo group (361 ASM)**: có cố học không, hay chỉ Chatwoot? — group thiếu thread id; đề xuất giai đoạn 1 CHỈ Chatwoot, group để sau (hoặc giữ gap-anchored).
6. **Chồng lấn với gap-pairing hiện tại**: một conversation vừa có gap vừa được conv-scan → tránh tạo trùng (dedup theo conversationId + title-key).

## Đề xuất thứ tự
Q1/Q2 đã verify (status='resolved' 148 + metadata.learnedAt) → viết spec chi tiết path:line + chốt Q3 (multi Q/A) → code W1/W4 + judge gate → dry-run `backfill-conversation-learning.ts` trên 148 resolved conversation (xem tỉ lệ keep/review + đọc mẫu Q/A tổng hợp) → bật cờ shadow → mở rộng. **Chưa code — chờ user duyệt spec.**
