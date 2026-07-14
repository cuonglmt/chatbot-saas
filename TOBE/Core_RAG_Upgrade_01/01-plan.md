# Core RAG Upgrade 01 — Implementation Plan (P0–P2)

> Plan cấp cao. Duyệt hướng + chốt các "Open decisions" trước khi viết spec chi tiết (path:line, DTO, migration).
> Nền: [00-research-findings.md](./00-research-findings.md). Áp cho: Zalo→Chatwoot→orchestrator→Jira, RAG pgvector+bge-m3(1024d), orchestrator 2 tầng.

## Nguyên tắc xuyên suốt
1. **Không fine-tune.** Mọi "trí thông minh" thêm vào = prompted LLM gate + eval-driven loop.
2. **Không bỏ người.** Mọi tự động hóa là gate phụ trợ; HITL approval KB draft giữ nguyên.
3. **Fail-safe cho CSKH realtime.** Gate lỗi → fallback về hành vi cũ (không chặn delivery). Ưu tiên latency/token thấp; thêm tối đa 1 LLM call/luồng.
4. **Đo trước khi tin.** Mỗi giai đoạn có metric + shadow-mode trước khi bật thật; con số nghiên cứu (tiếng Anh) không bảo chứng tiếng Việt.
5. **Multi-tenant an toàn.** Mọi thay đổi tôn trọng org scope + system tag (STM/SWM/COS) hiện có.

---

## Giai đoạn A (P0) — Retrieval Core  ✅ ĐÃ CODE + DEPLOY + LIVE (2026-07-12, commit `46c760a`; A1 hybrid + A2 CRAG active + A3 escalate — validate live)
**Mục tiêu:** trả lời đúng hơn, và khi không chắc thì **không bịa** — escalate thay vì trả lời sai.

### A1. Bật Hybrid retrieval trên đường answer
- Hiện `ChatService.chat` dùng vector thuần (`VectorSearchService`); `HybridSearchService` (RRF vector+FTS) đã có nhưng **chưa dùng trên đường answer**.
- Đổi đường answer sang hybrid → bắt được truy vấn có từ khóa/mã đơn/tên hệ thống mà vector miss (tiếng Việt + mã kỹ thuật).
- **Quyết định:** giữ RRF k=60 hiện có; hybrid phải tôn trọng filter system tag + org như vector đang làm.
- **Đánh đổi:** thêm 1 truy vấn FTS song song (rẻ, cùng DB); không thêm LLM call.

### A2. Nâng LLM-gate 2 nhãn → 3 nhãn kiểu CRAG
- Hiện `chat.service.ts` có gate `RELEVANCE: yes|no` + confidence band (KB_CONF_HIGH/MEDIUM/LOW theo cosine).
- Nâng thành **Correct / Ambiguous / Incorrect** + rubric Self-RAG (isRel/isSup/isUse) trong cùng 1 LLM call:
  - **Correct** → trả lời bình thường.
  - **Ambiguous** → re-query 1 lần (reformulate câu hỏi) rồi search lại; vẫn ambiguous → hạ confidence.
  - **Incorrect** → **không sinh câu trả lời từ KB**; đề xuất `escalateToHuman` + ghi `knowledge-gap` (feed relearning).
- **Bỏ so với CRAG gốc:** T5-large evaluator (thay bằng prompt), web-search (thay bằng re-query/escalate — KB nội bộ).
- **Đánh đổi:** re-query = +1 LLM call *chỉ khi* Ambiguous (không phải mọi luồng).

### A3. Kết nối với deliver()
- Nhãn Incorrect/Ambiguous-sau-requery ánh xạ vào `meetsBar=false` → đi nhánh private-note + `needs-agent` sẵn có (không cần đường escalate mới).

**Metric A:** tỉ lệ "trả lời sai/bịa" (đo qua shadow-eval grade `sai`) giảm; tỉ lệ escalate đúng lúc tăng; recall@k trên bộ truy vấn mẫu tiếng Việt.
**Cờ env mới (dự kiến):** `RAG_HYBRID_ON_ANSWER`, `RAG_CRAG_GATE_ENABLED`, `RAG_CRAG_REQUERY_MAX` (=1). Tất cả default OFF → bật dần.

---

## Giai đoạn B (P1) — Draft Quality Gate (eval-driven)
**Mục tiêu:** giảm tải triage 400+ KB draft bằng 1 LLM-judge **đã căn chỉnh**, giữ người ở vòng cuối.

### B1. Judge chấm learned draft + căn chỉnh (ĐÍNH CHÍNH — xem spec 03)
- **Gold-label = quyết định approve/reject của NGƯỜI trên learned draft** (`KnowledgeLearningService`), **KHÔNG phải `AiDraftReview`** (cái đó chấm *câu trả lời AI cho khách*, đối tượng khác).
- **Cold-start:** prod ~0 nhãn (432 draft chưa duyệt) → judge bootstrap thuần **rubric** (relevance/groundedness/reusable…), chạy **shadow** để thu nhãn approve/reject từ 0, **rồi mới** đo alignment.
- Xây judge kiểu G-Eval qua `LlmChainService` (không fine-tune), cải thiện bằng **sửa prompt**. Ngưỡng bật gate: precision(drop) ≥ ~0.9.

### B2. Gate tự động cho KB draft trước hàng người duyệt
- `KnowledgeLearningService.capture` → thêm bước judge chấm draft:
  - Điểm cao → xếp lên đầu hàng duyệt (fast-track), không auto-approve.
  - Điểm thấp → auto-đưa vào `rejected` (khôi phục được) hoặc "cần sửa", giảm nhiễu.
- **Giữ nguyên:** `approve` vẫn do người (admin) bấm → mới `indexContent`.

### B3. Bắt tín hiệu "adoption" (Airbnb AITL #1)
- Từ shadow-eval: agent **nhận/sửa/bỏ** draft AI — feed ngược làm tín hiệu học (draft bị sửa nhiều = KB/gate yếu ở chủ đề đó).

**Metric B:** % draft judge-reject mà người cũng reject (precision của gate); thời gian triage/draft giảm; không tăng false-reject tri thức tốt.
**Cờ env:** `KB_DRAFT_JUDGE_ENABLED` (default OFF, shadow-mode trước: judge chấm nhưng không hành động, chỉ log để so với người).

---

## Giai đoạn C (P2) — Relearning enrichment
**Mục tiêu:** làm giàu tín hiệu học; đây là phần **phụ thuộc dữ liệu**, rủi ro cao nhất.

### C1. Khôi phục nguồn câu trả lời người (oa_send Zalo) — CHẶN then chốt
- Ràng buộc đã biết: câu trả lời người thật ở **oa_send Zalo events (đang bị drop)**, không ở Chatwoot → relearning hiện thiếu nguồn giàu nhất.
- Việc: persist oa_send events → nối vào `RelearningPairingService` làm nguồn cặp Q/A.
- **Đây là tiền đề** cho C2/C3 có ý nghĩa; nếu không làm, C2/C3 nghèo tín hiệu.

### C2. Missing-knowledge signal (Airbnb AITL #4)
- Từ `knowledge-gap`: câu hỏi khách hỏi mà KB không có → gom cụm → tạo "yêu cầu bổ sung tri thức" cho đội (chủ động vá KB thay vì chờ).

### C3. (Tùy chọn, tham khảo) Experience memory cho orchestrator
- Kiểu Reflexion/CER: nhớ pattern hội thoại đã giải quyết để tái dùng — **bổ sung**, không thay vòng duyệt KB. Đánh giá lại sau B nếu còn nhu cầu.

**Metric C:** số cặp Q/A chất lượng thu được/tuần sau khi có oa_send; % gap được vá chủ động.

---

## Trình tự & phụ thuộc
```
A1 (hybrid) ─┐
A2 (CRAG gate) ─┴─► A3 (deliver) ──► [đo shadow] ──► bật P0
                                          │
B1 (align judge) ──► B2 (draft gate) ──► B3 (adoption)   ◄── gold = approve/reject của NGƯỜI trên learned draft (cold-start ~0 nhãn → shadow trước)
                                          
C1 (oa_send) ──► C2 (missing-knowledge) ; C3 optional
```
- **A độc lập, làm trước** (giá trị cao, rủi ro thấp, không chờ dữ liệu mới). — ✅ **ĐÃ LIVE**.
- **B**: ĐÍNH CHÍNH (xem spec 03) — gold-label = **approve/reject của người trên learned draft**, KHÔNG phải `AiDraftReview`. Prod ~0 nhãn (432 draft chưa duyệt) → phải **shadow + thu nhãn từ 0**. `AiDraftReview` chỉ là tín hiệu phụ (B3 adoption).
- **C1 là nút thắt** của cả nhóm C; ưu tiên thấp hơn vì đụng Zalo pipeline + rủi ro dữ liệu → **tách Upgrade_02**.

## Open decisions
**Đã chốt (Phase A đã triển khai theo đó):**
1. ✅ **Ánh xạ nhãn CRAG:** dựa **chủ yếu vào LLM-judge**, cosine chỉ guard phụ (bằng chứng: câu ERP topSim 0.561 vẫn `correct`). 
2. ✅ **Re-query ở Ambiguous:** CÓ, `RAG_CRAG_REQUERY_MAX=1` (đang bật prod).
5. ✅ **C1 oa_send:** tách Upgrade_02.

**Còn mở (cho Phase B):**
3. **Ngưỡng alignment judge** tối thiểu để bật gate B (đề xuất precision(drop) ≥ ~0.9, shadow trước).
4. **Ai giữ bộ nhãn vàng** cho judge (ASM nào duyệt seed, bao nhiêu mẫu — cần vì prod đang 0 nhãn approve).

## Cách đo thành công (tổng)
- **Chất lượng:** shadow-eval grade `sai` giảm; `dung` tăng.
- **An toàn:** tỉ lệ bịa (trả lời khi Incorrect) → ~0.
- **Vận hành:** thời gian triage draft giảm; số gap vá chủ động tăng.
- **Không hồi quy:** latency P95 luồng answer tăng không quá X ms (chốt ở spec).

---

## Phạm vi thực thi Upgrade_01 — tiến độ (2026-07-12)
Ship theo lát: **A (P0)** ✅ **ĐÃ LIVE** → **B (P1)** ⬜ next (spec `03` xong) → **C2 (P2)** ⬜ (spec `04` xong) → C3 exploratory → **C1 oa_send tách Upgrade_02**. Chi tiết tiến độ: [README.md](./README.md).
