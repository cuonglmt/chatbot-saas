# Spec — Phase C (P2): Missing-Knowledge Signal + Experience Memory

> Nền: [01-plan.md](./01-plan.md), [00-research-findings.md](./00-research-findings.md). Làm sau A ([02](./02-spec-phaseA-retrieval-core.md)) & B ([03](./03-spec-phaseB-draft-judge-gate.md)).
> **C1 (khôi phục oa_send Zalo) đã TÁCH sang Upgrade_02** — spec này chỉ gồm **C2 (missing-knowledge, làm được ngay)** + **C3 (experience memory, exploratory/optional)**.

## Mục tiêu
- **C2** — Biến `knowledge_gaps` (đang ghi nhưng **vô hình**) thành **tín hiệu missing-knowledge có thể hành động**: surface + gom cụm + xếp hạng → team **chủ động vá KB** thay vì chờ. Khớp Airbnb AITL #4 (missing-knowledge) + #1 (adoption từ Phase B3).
- **C3 (tùy chọn)** — Experience memory kiểu Reflexion/CER cho orchestrator: nhớ pattern hội thoại đã giải quyết để tái dùng. **Chỉ đánh giá sau khi A/B đo xong**; ROI chưa chắc.

## Non-goals
- **KHÔNG** làm oa_send (C1 → Upgrade_02).
- Không auto-tạo KB từ gap (vẫn qua vòng relearning + duyệt người của B).
- Không thay `ProblemStore` (kho sự cố lặp — khác mục đích).

---

## Hiện trạng (path:line)

### Gap đang được ghi nhưng không ai thấy
- `apps/api/src/modules/relearning/knowledge-gap.service.ts:31` `recordMiss()` — ghi `knowledge_gaps` khi orchestrator escalate; dedup 1 open-gap/conversation, `occurrences++`, refresh `question`.
- Gọi từ `orchestrator.service.ts:670` (trong `deliver()`, gating `(forceEscalate || !meetsBar) && !infraFailure` ở `:669` — escalate `low_confidence`/`human_requested`, KHÔNG phải infra). *(Trước ghi `:559`, dịch do commit `4f7938c`.)*
- Model `KnowledgeGap` (`schema.prisma`): `question`, `system`, `topScore`, `occurrences`, `status` = `open|resolved|dismissed|no_answer`, `resolvedKbId`, `zaloGroupId`, `detectedBy`, `detectedAt`. Index `[organizationId, status]`, `[zaloGroupId, detectedAt]`.
- **Số liệu thật (2026-07-12):** `knowledge_gaps` = **28 open / 11 resolved / 5 no_answer** → relearning đang hoạt động, đã có data để C2 surface ngay.
- Vòng đời: `open` → (`relearning-pairing.service.ts:128`) `resolved` (đã pair thành KB draft) / `not_resolved`; (`relearning-scheduler.service.ts:81`) `no_answer` (quá hạn, không có câu trả lời ASM / **hoặc câu trả lời nằm ở oa_send đã drop** → C1).
- **KHÔNG có controller/endpoint nào cho `KnowledgeGap`** (grep xác nhận) → dashboard mù hoàn toàn về nhu cầu tri thức còn thiếu.

### Adoption signal (từ Phase B3)
- `AiDraftReview` (draft-review.service.ts) — câu trả lời AI bị `sua_nhe/sai` theo chủ đề = tín hiệu KB yếu chủ đề đó. Hiện chỉ dùng cho stats auto-reply, chưa nối vào "KB health".

---

## Quyết định thiết kế

### D1 — C2 chủ yếu là surface + cluster + report (rủi ro code thấp, data đã có)
Không cần pipeline mới; dữ liệu `knowledge_gaps` đã tích. Việc là: (a) endpoint đọc; (b) gom cụm gap tương tự; (c) xếp hạng theo `occurrences × recency × topScore thấp`; (d) hiển thị + cho phép người **dismiss** / **đánh dấu cần bổ sung**.

### D2 — Gom cụm gap theo ngữ nghĩa (tái dùng embedding sẵn có)
Nhiều gap là cùng một câu hỏi diễn đạt khác nhau. Gom bằng:
- Rẻ trước: `normalizedTitleKey` (từ `low-value.util.ts`) trên `question`.
- Ngữ nghĩa (tùy chọn): embed `question` (bge-m3 sẵn có) → cluster cosine ngưỡng ~0.75 (giống `PROBLEM_SIM_SAME_CONV`). Chạy theo lô, không realtime.
- Kết quả: "chủ đề thiếu tri thức" + số lần hỏi + hệ thống (STM/SWM/COS) + gap `no_answer` nổi bật (ứng viên số 1 cần người bổ sung).

### D3 — Ưu tiên `no_answer` như "nợ tri thức" chờ Upgrade_02
Gap `no_answer` = orchestrator không trả lời được **và** relearning cũng không pair được (thường vì oa_send drop). Đây là danh sách vàng cho C1. C2 chỉ **liệt kê + đếm** để định lượng giá trị của Upgrade_02, chưa xử lý.

### D4 — Nối adoption signal (B3) vào cùng báo cáo "KB health"
Gộp 2 nguồn thành một bảng điều khiển sức khỏe KB:
- **Gaps** (câu hỏi không có tri thức) — từ `knowledge_gaps`.
- **Weak topics** (câu trả lời AI hay bị sửa/sai) — từ `AiDraftReview` group theo system/chủ đề.
→ Team thấy "vá gì trước".

### D5 — C3 (experience memory) là exploratory, cổng quyết định rõ ràng
- **Chỉ làm nếu** sau A/B: (a) vẫn còn lớp lỗi mà RAG + CRAG gate không bắt được; và (b) có pattern hội thoại lặp mà KB tĩnh không diễn đạt tốt.
- Nếu làm: memory buffer per-org lưu "tình huống → cách giải quyết đã được xác nhận" (nguồn: gap `resolved` + trace `replied` được ASM chấm `dung`), retrieve như một nguồn phụ cho orchestrator prompt (KHÔNG thay KB/RAG).
- **Rủi ro:** trùng lặp với KB/ProblemStore, tăng phức tạp, dễ nhiễm nếu nguồn không sạch → **mặc định HOÃN**, chỉ mở khi có bằng chứng nhu cầu.

### D6 — Fail-safe & scope
Mọi thứ read-only trên dữ liệu có sẵn; không đụng luồng delivery. Scope chặt `organizationId`. Cluster/embed chạy lô (script/cron), không chặn realtime.

---

## Hạng mục công việc

### C2 (làm ngay)

**W1 — Gap read service + endpoints**
- `KnowledgeGapService`: thêm `listGaps(orgId, {status, system, limit})`, `statsGaps(orgId, {days})` (đếm theo status/system/tuần), `dismiss(orgId, id)`.
- Controller mới (hoặc mở rộng relearning controller): `GET /knowledge-gaps`, `GET /knowledge-gaps/stats`, `POST /knowledge-gaps/:id/dismiss`. Guard `admin/agent`.

**W2 — Clustering (lô)**
- Script `apps/api/src/scripts/cluster-knowledge-gaps.ts`: gom gap `open`/`no_answer` theo `normalizedTitleKey` (+ optional embedding cosine ~0.75) → ghi `metadata`/bảng phụ hoặc trả report. Dry-run mặc định.
- (Tùy chọn) cron gom định kỳ.

**W3 — KB health report (gộp adoption)**
- Endpoint `GET /kb-health`: gộp top gaps (theo occurrences) + weak topics (từ `AiDraftReview` group system/chủ đề, tỉ lệ `sai+sua_nhe`). Read-only.
- Web `/knowledge-learning` (hoặc trang mới): hiển thị "Nhu cầu tri thức" — cụm gap + weak topics + nút dismiss/đánh dấu.

**W4 — `no_answer` backlog view**
- Lọc + đếm gap `no_answer` (định lượng giá trị Upgrade_02/oa_send). Chỉ hiển thị, không xử lý.

### C3 (exploratory — chỉ khi qua cổng D5)

**W5 — Experience memory (nếu duyệt)**
- Bảng `agent_experience` (situation, resolution, sourceGapId/traceId, embedding) + service ghi từ gap `resolved` + trace `replied` chấm `dung`.
- Retrieve top-k làm nguồn phụ trong `chat.service`/orchestrator prompt, sau CRAG gate. Sau cờ `EXPERIENCE_MEMORY_ENABLED` (default OFF).

---

## Cờ env mới
| Cờ | Default | Ý nghĩa |
|---|---|---|
| `KB_HEALTH_ENABLED` | `false` | bật endpoint gaps/kb-health |
| `GAP_CLUSTER_EMBED` | `false` | gom cụm gap dùng embedding (tắt = chỉ title-key) |
| `EXPERIENCE_MEMORY_ENABLED` | `false` | (C3) bật nguồn experience memory — chỉ sau khi duyệt D5 |

---

## Rollout
1. C2 W1–W4 (read-only) → bật `KB_HEALTH_ENABLED` → team bắt đầu thấy nhu cầu tri thức, không rủi ro.
2. Đo: bao nhiêu gap/tuần, bao nhiêu `no_answer` (→ business case cho Upgrade_02 oa_send).
3. C3 chỉ mở nếu qua cổng D5 sau khi A/B ổn.
**Rollback:** tắt cờ.

## Test plan
- **Unit:** `listGaps`/`statsGaps` scope org đúng; clustering gom đúng câu hỏi đồng nghĩa (title-key + embedding); dismiss chỉ đổi status.
- **Integration:** seed gaps đa system/status → report gộp đúng; weak-topics tính đúng từ `AiDraftReview`.
- **Không chặn:** mọi thứ read-only, không đụng `deliver()`/`recordMiss`.

## Metric chấp nhận
- Team có danh sách top missing-knowledge theo tuần (định tính: dùng được để giao việc vá KB).
- Đếm được `no_answer` → định lượng ROI của Upgrade_02.
- (C3 nếu làm) đo được giảm escalate ở lớp lỗi lặp mà không tăng bịa.

## Open decisions còn lại
1. C2 W2 clustering: title-key đủ chưa, hay cần embedding ngay? (đề xuất title-key trước).
2. `kb-health` là trang web mới hay tab trong `/knowledge-learning`? (đề xuất tab, tái dùng auth/layout).
3. **C3 làm hay bỏ:** chốt sau khi có số liệu A/B (mặc định HOÃN).
4. Định nghĩa "chủ đề/weak topic" để group `AiDraftReview` — theo `system` là đủ hay cần phân cụm câu hỏi?
