# Spec — Phase B (P1): Draft Quality Gate (eval-driven)

> Nền: [01-plan.md](./01-plan.md), [00-research-findings.md](./00-research-findings.md). Làm sau khi Phase A ([02](./02-spec-phaseA-retrieval-core.md)) ổn.
> Nguyên tắc: không fine-tune · **không auto-approve** (index vẫn cần người) · judge sai → không chặn, chỉ hạ ưu tiên · cờ default OFF + shadow trước.
>
> **Trạng thái (2026-07-12): SHADOW-SLICE ĐÃ CODE** — W1 `DraftJudgeService` ✅ · W2 hook `capture()` async ✅ · W3 `listPending` xếp theo score + trả `judge` ✅ · W5 script `backfill-draft-judge.ts` ✅ · test ✅ (8 pass). Wiring: `LlmChainService` provide cục bộ trong `KnowledgeBaseModule` (tránh cycle KnowledgeBase→AiEngine→Chatwoot→KnowledgeBase). Judge lưu ở `metadata.judge` (không migration).
> **CHƯA code:** W4 auto-drop gate (chờ shadow thu nhãn), W6 endpoint apply-gate + `align-draft-judge.ts`. Cờ `KB_DRAFT_JUDGE_ENABLED` default OFF → deploy là no-op tới khi bật.

## Mục tiêu
Giảm tải triage 400+ KB `learned` draft bằng **một LLM-judge đã căn chỉnh**: chấm điểm mỗi draft → **xếp hàng ưu tiên** + **tự dọn draft rác** (recoverable), giữ người ở bước duyệt cuối.

---

## ⚠️ Đính chính nền tảng (đọc trước khi thiết kế)

### 1. Hai "draft" khác nhau — đừng nhầm nguồn gold-label
| Đối tượng | Là gì | Ai chấm | Bảng |
|---|---|---|---|
| **AI reply draft** | câu trả lời AI đề xuất cho khách | ASM chấm `dung/sua_nhe/sai` (shadow-eval) | `AiDraftReview` |
| **KB learned draft** | cặp Q/A ASM đã trả lời, chờ index vào RAG | admin **approve / reject** | `KnowledgeBase` (sourceType=`learned`) |

→ Judge của Phase B chấm **KB learned draft**. **Gold-label đúng = quyết định approve/reject của người** (`KnowledgeLearningService.approve` vs `reject/rejectMany`), **KHÔNG phải `AiDraftReview`**.
`AiDraftReview` (adoption/sửa/bỏ của câu trả lời AI) là gold-set cho **cổng auto-reply / hiệu chỉnh CRAG (Phase A)** — dùng ở B3 như tín hiệu phụ, không phải nhãn chính.

### 2. Cold-start: gần như KHÔNG có nhãn gold nào
Thực trạng prod (DB probe **2026-07-12**): **432 learned draft đều ở `processingStatus='draft'`** — **0 approved, 0 rejected** (chỉ 2 combo: `learned/draft/f/432` và `notion/indexed/t/101`). `triage-learned-drafts.ts` chưa chạy prod → chưa có nhãn reject; approve chưa từng dùng.
- **Relearning GIỜ ĐANG CHẠY** (`RELEARNING_ENABLED=true` + LLM `nine` sống): `knowledge_gaps` = **28 open / 11 resolved / 5 no_answer**, draft tăng dần (423→432 trong ~2 ngày). → hàng tồn **đang phình**, càng cần judge; và draft mới (từ relearning pairing, trích Q/A sạch của ASM) chất lượng cao hơn capture cũ → judge chính là công cụ **tách tín hiệu khỏi nhiễu**.
→ Nghĩa là **gần như 0 gold-label cả hai phía**. **Không thể "căn chỉnh rồi bật gate" ngay.** Bắt buộc vòng eval-driven: judge bootstrap thuần **rubric**, chạy **shadow + trợ lý xếp hàng trước** để ASM duyệt tay sinh nhãn từ số 0, **rồi mới** đo alignment và cho gate hành động.

### 3. Stack là NestJS/TS — không nhúng DeepEval/Ragas (Python)
Mượn **rubric G-Eval** (chấm theo tiêu chí + chain-of-thought) và **quy trình align của Ragas** (đo agreement với người, cải thiện bằng sửa prompt), **triển khai bằng `LlmChainService` sẵn có**. Không thêm phụ thuộc Python.

---

## Hiện trạng (path:line)
- `apps/api/src/modules/knowledge-base/knowledge-learning.service.ts`
  - `capture()` `:39` — tạo draft `sourceType='learned'`, `processingStatus='draft'`, `isActive=false`; `metadata` chứa `{question, answer, system, agentName, ...}` (`:86-93`).
  - `listPending()` `:101` — `orderBy createdAt desc` (chưa có ưu tiên theo chất lượng).
  - `approve()` `:142` — index rồi `isActive=true` (POSITIVE label khi người bấm).
  - `reject()` `:169` / `rejectMany()` `:125` — `processingStatus='rejected'` (NEGATIVE label; recoverable).
- `apps/api/src/orchestrator/services/draft-review.service.ts` — `AiDraftReview` (reply-draft grades) — **nguồn phụ**, không phải gold chính.
- Controller: `knowledge-learning.controller.ts` (`/knowledge-learning/pending|approve|reject|bulk-reject`).

---

## Quyết định thiết kế

### D1 — Judge chấm learned draft theo rubric (G-Eval style)
Service mới `DraftJudgeService` (module knowledge-base), 1 LLM call qua `LlmChainService`, chấm mỗi draft trên rubric:
- **hasAnswer** — có nội dung trả lời thực (không phải chào/ack/hỏi ngược).
- **selfContained** — hiểu được không cần ngữ cảnh hội thoại.
- **reusable** — tổng quát hóa được cho khách khác (không phải one-off riêng 1 đơn).
- **systemTagOk** — tag system (STM/SWM/COS) khớp nội dung.
- **notDuplicate** — không trùng KB đã indexed (tái dùng `normalizedTitleKey` từ `low-value.util.ts` + optional vector similarity vs indexed).

Output: `{ score: 0..1, verdict: 'keep'|'review'|'drop', reasons: string[] }`. Deterministic-ish (temperature thấp).

### D2 — Lưu kết quả judge vào `metadata` (không migration)
Ghi `metadata.judge = { score, verdict, reasons, model, at }` trên `KnowledgeBase`. Tránh đổi schema; đủ để sort + hiển thị. (Nếu sau cần query/aggregate nhiều → cân nhắc cột riêng ở lần sau.)

### D3 — Vòng eval-driven 3 nấc (khớp cold-start)
1. **Shadow** (`KB_DRAFT_JUDGE_ENABLED=true`, `KB_DRAFT_JUDGE_SHADOW=true`): judge chấm mọi draft mới (và backfill draft cũ qua script), **chỉ ghi metadata + xếp `listPending` theo score**, không tự dọn. Người vẫn duyệt tay → mỗi approve/reject là 1 nhãn gold.
2. **Đo alignment**: script so verdict judge vs quyết định người trên tập đã có nhãn → precision của `drop` (quan trọng nhất: judge nói drop mà người cũng reject) và recall của `keep`. Cải thiện **bằng sửa prompt** (Ragas-style error analysis), lặp.
3. **Gate** (`KB_DRAFT_JUDGE_SHADOW=false`) khi đạt ngưỡng: verdict `drop` + score < ngưỡng → **auto `processingStatus='rejected'`** (recoverable, log lý do); `keep` → fast-track lên đầu hàng. **`approve` vẫn 100% do người.**

### D4 — Ngưỡng bật gate (an toàn nghiêng về giữ tri thức)
Chỉ cho auto-drop khi **precision của `drop` ≥ ~0.9** trên tập nhãn (đề xuất ≥ N=50 nhãn người, gồm ≥15 approve thật). Ưu tiên **không false-drop tri thức tốt** hơn là dọn sạch. Auto-drop luôn recoverable + có audit.

### D5 — Fail-safe & chi phí
- Judge lỗi/timeout → draft giữ nguyên `draft` (không mất, không tự dọn) — như `capture` hiện tại.
- 1 LLM call/draft; chạy **async sau capture** (không chặn luồng orchestrator/relearning). Backfill ~432 draft (số 2026-07-12, còn tăng) = batch có delay như `batchGenerate`.

### D6 — B3: tín hiệu adoption từ `AiDraftReview` (phụ)
Draft AI bị `sua_nhe/sai` nhiều ở một chủ đề = KB/gate yếu chủ đề đó → gom làm tín hiệu "cần bổ sung/soát KB". Đây là **read-only analytics feed**, không đổi luồng duyệt. (Trùng ý missing-knowledge của Phase C → có thể gộp báo cáo ở C2.)

---

## Hạng mục công việc

### W1 — `DraftJudgeService` (mới)
`apps/api/src/modules/knowledge-base/draft-judge.service.ts`
- `judge(draft): Promise<JudgeResult>` — build prompt rubric (D1), gọi `LlmChainService.completeMessages`, parse JSON `{score, verdict, reasons}`. Fail-safe → trả `null` (không hạ cấp draft).
- Dedup check: `normalizedTitleKey` + (optional) vector similarity vs KB indexed active.

### W2 — Cắm vào `capture()` (async, sau ghi draft)
`knowledge-learning.service.ts:97` — sau khi tạo row, nếu `KB_DRAFT_JUDGE_ENABLED` → gọi `draftJudge.judge` (fire-and-forget hoặc queue) → cập nhật `metadata.judge`. Không chặn `capture` trả về.

### W3 — `listPending` xếp theo score + trả judge
`:101-118` — khi judge ON: `orderBy` theo `metadata.judge.score` desc (hoặc sort in-memory sau khi lấy), trả kèm `judge` để UI hiển thị. Giữ `createdAt` fallback.

### W4 — Gate auto-drop (sau shadow)
`knowledge-learning.service.ts` — hàm `applyJudgeGate(orgId)` hoặc trong capture: nếu `!SHADOW` và `verdict='drop'` và `score<ngưỡng` → `processingStatus='rejected'` + `metadata.autoDropReason`. Recoverable.

### W5 — Script align + backfill
`apps/api/src/scripts/`
- `backfill-draft-judge.ts` — chấm toàn bộ draft `draft` hiện có (dry-run/`--apply`), ghi metadata.
- `align-draft-judge.ts` — so verdict judge vs approve/reject người → in precision(drop)/recall(keep), confusion, các ca lệch (để sửa prompt).

### W6 — Controller/UI
`knowledge-learning.controller.ts` — `pending` trả thêm `judge`; (optional) endpoint `POST /knowledge-learning/apply-judge-gate` (admin) chạy W4 thủ công. Web `/knowledge-learning` hiển thị score/verdict + lý do.

---

## Cờ env mới (default OFF/safe)
| Cờ | Default | Ý nghĩa |
|---|---|---|
| `KB_DRAFT_JUDGE_ENABLED` | `false` | bật judge chấm learned draft |
| `KB_DRAFT_JUDGE_SHADOW` | `true` | chỉ chấm + xếp hàng, KHÔNG auto-drop |
| `KB_DRAFT_JUDGE_DROP_THRESHOLD` | `0.35` | score dưới ngưỡng + verdict drop → auto-reject (khi hết shadow) |
| `KB_DRAFT_JUDGE_MODEL` | (dùng default chain) | model riêng cho judge nếu cần |

---

## Rollout
1. Deploy (cờ OFF) → không đổi hành vi.
2. `KB_DRAFT_JUDGE_ENABLED=true` + `SHADOW=true` → chạy `backfill-draft-judge.ts --apply` → `listPending` xếp theo chất lượng ngay (đã có giá trị dù chưa gate).
3. ASM duyệt tay như thường vài tuần → tích nhãn approve/reject.
4. `align-draft-judge.ts` → sửa prompt tới khi precision(drop) ≥ ~0.9 (≥50 nhãn, ≥15 approve).
5. `SHADOW=false` → bật auto-drop. **Rollback = bật lại SHADOW hoặc OFF** (không redeploy); draft auto-dropped recoverable.

## Test plan
- **Unit:** parser JudgeResult (thiếu field/JSON hỏng → null, fail-safe); dedup `normalizedTitleKey`.
- **Integration:** `verify-*` script chấm bộ draft mẫu có nhãn tay → confusion matrix; kiểm auto-drop chỉ chạy khi `!SHADOW` và recoverable.
- **Không chặn:** judge timeout → capture vẫn trả `created:true`, draft nguyên trạng.
- **Tenant:** judge + gate scope đúng `organizationId`.

## Metric chấp nhận
- Precision(`drop`) ≥ ~0.9 trước khi bật gate.
- Thời gian triage/draft giảm (đo qua nhịp reject/approve của ASM).
- False-drop tri thức tốt = 0 trong tập kiểm (ưu tiên tuyệt đối).

## Open decisions còn lại
1. Chấm judge **đồng bộ trong capture** hay **qua Bull queue** (đề xuất queue: tránh chậm relearning; nhưng capture đã nhẹ → fire-and-forget cũng được).
2. Dedup có cần **vector similarity vs indexed** (thêm 1 embed call) hay chỉ `normalizedTitleKey` là đủ ở giai đoạn đầu (đề xuất title-key trước, vector sau).
3. Ngưỡng N nhãn tối thiểu + ai (ASM nào) tạo seed approve-set để thoát cold-start.
