# Kế hoạch test toàn diện SLA — 2026-07-10

Mục tiêu: kiểm chứng (1) **tính giờ SLA đúng** theo bảng cam kết hợp đồng, (2) **cảnh báo/escalation đúng và đúng lúc**, (3) **đồng bộ Jira ↔ hệ thống ổn định**, bằng cách mô phỏng vòng đời ticket thật với nhiều ASM assignee.

---

## 0. Hiện trạng engine (đã khảo sát code)

| Thành phần | File | Vai trò |
|---|---|---|
| Policy | `apps/api/src/modules/sla-policies/*`, model `SlaPolicy` | 1 policy default/org; FRT & RT theo 4 bucket priority (critical/high/medium/low), `businessHours` JSON, `alertConfig` (threshold, `count247`), `escalateBufferMinutes` |
| Tính giờ | `modules/sla-risk/business-hours.util.ts` | `calculateBusinessMinutes` + `calculateBreachAt` — chỉ cộng phút trong giờ làm việc, skip holiday; config null → wall-clock 24/7 |
| Risk engine | `modules/sla-risk/sla-risk.service.ts` | `computeRisk` (RT còn lại, breachAt, state on_track/at_risk/breached), `wasSlaMet` (chốt `slaMet` khi close — **chỉ đo RT**) |
| Pause | `modules/sla-risk/sla-pause.service.ts` | auto pause khi status vào `on_hold` (waiting customer), cộng dồn `totalPausedMinutes` cùng đơn vị với budget |
| Cron cảnh báo | `sla-breach-updater.service.ts` (10 phút/lần) | cập nhật `slaRisk`/`slaBreachAt`, bắn Notification in-app `sla_at_risk`/`sla_breached` cho `asmId` |
| Auto-escalation | `escalations/auto-escalation.service.ts` (10 phút/lần) | breached → tạo `Escalation` + status `escalated`; pending >72h |
| Jira sync | `jira-webhook.service.ts` (realtime) + `jira-status-reconciler.service.ts` (2h sáng, cờ `SLA_RECONCILE_ENABLED`) | mirror status/assignee/priority/3 mốc thời gian (Raise `cf_12129`, Nhận `cf_12131`, Xong `cf_12130`), stamp `timeResponse`/`timeCompleted`/`slaMet`, write-back mốc lên Jira |
| ASM | `JiraTicket.asmId` → `User`; `GroupRouting` (zaloGroupId → jiraPicId + asmUserId) | attribution cho `/asm-workload/*` |
| Dashboard | `/sla-risk/*`, `/analytics/sla/*`, `/asm-workload/*`, `/notifications`, `/escalations` | bề mặt cần đối chiếu số liệu |

Mốc clock: `timeRaised` (start) → `timeResponse` (Nhận: assignee đổi sang người ≠ bot-PIC **hoặc** status rời To Do, cái nào trước) → `timeCompleted` (Xong: status vào done/closed) → `slaMet` chốt 1 lần.

---

## 1. Mapping bảng SLA hợp đồng → cấu hình `SlaPolicy` (phải chốt trước khi test)

Đề xuất mapping (giờ làm việc 08:30–18:00 T2–T7 = 570 phút/ngày, tz Asia/Ho_Chi_Minh):

| Hợp đồng | Bucket | FRT (phút) | RT (phút) | Ghi chú |
|---|---|---|---|---|
| Rất Khẩn cấp — 24/7 | `critical` | 5 (hotline "ngay lập tức" — hệ thống chỉ đo được từ lúc ticket tồn tại) | 240 (4h wall-clock) | **`alertConfig.count247 = ["critical"]`** để đo 24/7 |
| Khẩn cấp — trong giờ | `high` | 15 ("ngay lập tức") | 480 (8h) | giờ hành chính |
| Bình thường | `medium` | 240 (4h) | 2160 (36h) | |
| Thấp | `low` | 480 (8h) | 11400 (20 ngày × 570') | chọn cận trên 20 ngày |
| Yêu cầu / Request | — | 480 | thỏa thuận | **GAP G3 bên dưới** |

### GAP giữa hợp đồng và hệ thống — ĐÃ CHỐT 2026-07-10

> **Quyết định** (chi tiết triển khai: `docs/sla-implementation-plan-260710.md`): G1 **làm** (bộ target ngoài giờ, chọn theo thời điểm raise); G2+G6 **làm** (FRT compliance + cảnh báo FRT); G3 **skip**; G4 = **giờ lịch** (đồng hồ SLA wall-clock 24/7, lịch làm việc chỉ để phân loại raise + deadline "ngày tiếp theo"); G5 tạm thay bằng **tab "Cảnh báo quá hạn"**.
>
> ⚠️ Hệ quả cho test plan này: oracle nhóm A phải tính theo **giờ lịch** sau khi PR1 deploy (A1: Normal raise T2 09:00 → breach **T3 21:00**; A4: Urgent raise ngoài giờ → RT 960' → breach sau 16h wall-clock; A3/A5/A6 đổi thành test *phân loại raise-time* và *FRT next-business-day* thay vì test cộng dồn phút). Thêm nhóm H (tab cảnh báo) và các case FRT vào nhóm A2/D theo mục "Trình tự & liên kết" của implementation plan.

Danh sách GAP gốc (giữ để tham chiếu):

- **G1 — Ngoài giờ có target khác trong giờ** (Urgent: 8h trong giờ vs 16h ngoài giờ). Hệ thống chỉ có 1 target/bucket + đồng hồ ngừng ngoài giờ hành chính, **không** đổi target theo thời điểm raise. Ticket Urgent raise 20:00 → đồng hồ bắt đầu 08:30 hôm sau, đủ 8h business ≈ 16:30 — *xấp xỉ* tinh thần "16h/ngày tiếp theo" nhưng không đúng nghĩa đen. → test ghi nhận hành vi thực tế, đánh dấu "chấp nhận được / cần sửa".
- **G2 — `slaMet` chỉ đo Resolution Time, không đo Response Time.** Phản hồi trễ (FRT vượt 4h/8h) không làm rớt compliance. Hợp đồng có cột Response Time riêng → nếu cần compliance FRT, đây là feature gap.
- **G3 — Không có chiều "Sự cố vs Yêu cầu"** trong policy; chỉ có priority. Request phải "mượn" 1 bucket hoặc bỏ ngoài phạm vi đo RT (RT = thỏa thuận).
- **G4 — "36 giờ" là giờ lịch hay giờ làm việc?** Engine hiểu là *giờ làm việc* (trừ khi vào `count247`). 36h business ≈ 3.8 ngày lịch. Cần user chốt cách đọc hợp đồng.
- **G5 — Kênh cảnh báo:** chỉ in-app notification hoạt động; `alertConfig.channels.email/slack` chưa được breach-updater implement. Slack chỉ có noti *tạo ticket mới*.
- **G6 — FRT không có live-risk:** breach-updater chỉ theo dõi RT; không có cảnh báo "sắp trễ phản hồi".

---

## 2. Môi trường & công cụ

**Môi trường:** local WSL / máy dev + DB Postgres riêng (KHÔNG chạy trên prod; prod chỉ dùng đọc để đối chiếu cấu hình). Jira: dùng **1 project test riêng** (vd `AMTEST`) trên cùng Jira site để test sync thật; nếu không tạo được project test → dùng replay webhook payload giả lập (fixtures từ `jira-webhook.service.spec.ts`).

**Chuẩn bị (Phase 0):**
1. Seed org test + `SlaPolicy` theo bảng mapping §1 (POST `/sla-policies`, set default).
2. Tạo **3 user ASM** (role `agent`): `asm-a`, `asm-b`, `asm-c` + 3 dòng `GroupRouting` (3 zaloGroupId giả → 3 jiraPicId thật của Jira test + 3 asmUserId).
3. Bật `SLA_RECONCILE_ENABLED=true` trên env test; trỏ webhook Jira test project về API test (hoặc ngrok).
4. Viết 3 script hỗ trợ (mới, đặt tại `apps/api/src/scripts/`):
   - `sla-sim-seed.ts` — tạo ticket backdate (`timeRaised`/`timeResponse`/`timeCompleted`/`priority`/`asmId` tùy tham số) — vì test đa-giờ/đa-ngày **không thể chờ thật**, phải lùi giờ.
   - `sla-sim-tick.ts` — gọi tay `SlaBreachUpdaterService.run()` + `AutoEscalationService.run()` (không chờ cron 10').
   - `sla-sim-verify.ts` — in `slaRisk/slaBreachAt/slaMet/totalPausedMinutes` + Notification/Escalation của các ticket sim để đối chiếu oracle.

**Kỹ thuật time-control:** mọi kịch bản dài giờ đều tạo ticket với `timeRaised` lùi về quá khứ rồi chạy `sla-sim-tick.ts`; kịch bản cần webhook (stamp Nhận/Xong) thì thao tác thật trên Jira test *ngay bây giờ* nhưng trên ticket đã backdate.

---

## 3. Kịch bản test chi tiết

Ký hiệu verify: **DB** = query bảng `jira_tickets`/`notifications`/`escalations`; **API** = endpoint dashboard; **JIRA** = xem issue trên Jira.

### Nhóm A — Tính giờ business-hours (oracle tính tay)

| # | Kịch bản | Thiết lập | Kỳ vọng |
|---|---|---|---|
| A1 | Normal raise trong giờ | raise T2 09:00, RT 2160' | `breachAt` = **T5 16:30** (540' T2 + 570' T3 + 570' T4 + 480' T5) |
| A2 | FRT tham chiếu | raise T2 16:00, FRT 240' | deadline phản hồi = T3 10:30 (120' còn lại của T2 + 120' sáng T3) — đối chiếu qua `/sla-risk/tier-targets` + tính tay (G6: không có live-risk FRT) |
| A3 | Raise ngoài giờ | raise CN 14:00 (Normal) | đồng hồ = 0 tới T2 08:30; `breachAt` tính từ T2 08:30 |
| A4 | Raise sau 18:00 | raise T3 20:00 (Urgent, RT 480') | `breachAt` = T4 16:30 — ghi nhận cho GAP G1 |
| A5 | Qua cuối tuần | raise T7 17:00 (Normal) | chỉ 60' T7 được cộng, CN skip, tiếp T2 08:30 |
| A6 | Holiday | thêm 1 ngày lễ vào `businessHours.holidays`, raise trước lễ | ngày lễ không cộng phút |
| A7 | 24/7 critical | raise 23:00 (Rất Khẩn cấp, RT 240', count247) | `breachAt` = **03:00 sáng hôm sau** wall-clock, bất kể giờ hành chính |
| A8 | Low 20 ngày | raise, RT 11400' | breachAt ≈ 20 ngày làm việc sau |

Cách chạy: `sla-sim-seed.ts` tạo ticket đúng `timeRaised`, chạy `sla-sim-tick.ts`, so `slaBreachAt` với oracle. Đồng thời chạy `GET /sla-risk/countdowns` xem `minutesRemaining`.

### Nhóm B — Start/stop đồng hồ (mốc Nhận/Xong) — cần Jira test thật

| # | Kịch bản | Thao tác | Kỳ vọng |
|---|---|---|---|
| B1 | AI auto-reply | tạo ticket qua orchestrator path (hoặc `test-create-ticket-vision.ts`) | `timeResponse = timeRaised` |
| B2 | Human takeover | trên Jira: đổi assignee sang account ≠ bot-PIC | webhook stamp `timeResponse` = giờ đổi; field **Nhận** (`cf_12131`) được write-back lên Jira; `pendingAt` clear |
| B3 | Work started | không đổi assignee, kéo status To Do → INDEV | `timeResponse` stamp theo status-leave-to_do |
| B4 | Không ghi đè | B2 rồi B3 trên cùng ticket | `timeResponse` giữ giá trị lần đầu |
| B5 | Resolve | kéo status → Close/Done | `timeCompleted` stamp, **`slaMet` chốt đúng** (so oracle: elapsed business − paused ≤ RT?), field **Xong** write-back, echo-loop guard: webhook từ write-back không tạo update lặp |
| B6 | Sửa tay mốc trên Jira | admin sửa cf Raise/Nhận/Xong trên Jira | Jira overrides DB (giá trị mới về DB qua webhook) |
| B7 | Đổi priority giữa chừng | Jira đổi Medium → High | lần tick sau, risk tính theo bucket mới (RT 480') |

### Nhóm C — Pause (waiting customer)

| # | Kịch bản | Kỳ vọng |
|---|---|---|
| C1 | Status → ON HOLD | auto-pause: `isPaused=true`, dòng `SlaPause` reason `waiting_customer`; cron **skip** ticket, không bắn cảnh báo |
| C2 | Resume (rời on_hold) | `totalPausedMinutes` cộng đúng — pause qua đêm/cuối tuần chỉ tính phút *business* (với ticket thường); với `count247` tính wall-clock |
| C3 | Pause rồi resolve trong hạn+paused | `slaMet=true` dù wall-clock đã vượt RT (paused được trừ) |
| C4 | Pause/resume tay | `POST /sla-risk/pause/:id` + `resume` hoạt động, `GET /sla-risk/pauses/:id` liệt kê đủ |

### Nhóm D — Cảnh báo (breach-updater + notifications)

| # | Kịch bản | Kỳ vọng |
|---|---|---|
| D1 | At-risk | ticket còn ≤120' (threshold default) → sau tick: `slaRisk='at_risk'`, Notification `sla_at_risk` (warning, tiếng Việt) cho đúng `asmId`; `GET /notifications/unread-count` tăng |
| D2 | Breached | backdate quá RT → `slaRisk='breached'`, Notification `sla_breached` (critical) |
| D3 | Dedupe | chạy tick 3 lần liên tiếp | chỉ **1** notification/loại/ticket/user trong 24h |
| D4 | alertsEnabled=false | PATCH policy tắt → tick → risk vẫn update nhưng **không** có notification |
| D5 | notifyOn chỉ ["breached"] | at_risk không bắn, breached bắn |
| D6 | Threshold percent-mode | đặt `atRiskThreshold` kiểu percent cho medium → điểm chuyển at_risk đúng % budget |
| D7 | Ticket không có asmId | notification broadcast org (kiểm tra user khác cùng org thấy) |
| D8 | Kênh email/slack | bật `channels.email/slack` → **expected-fail (G5)**: không có gì gửi đi — ghi nhận |

### Nhóm E — Auto-escalation

| # | Kịch bản | Kỳ vọng |
|---|---|---|
| E1 | Breached → escalate | sau tick: `Escalation` reason SLA_BREACH tạo ra, ticket status `escalated`; `GET /escalations` thấy |
| E2 | Idempotent | tick lại → không tạo escalation trùng |
| E3 | Pending >72h | ticket `pendingAt` lùi 73h → escalation nhánh pending |
| E4 | Đã done thì thôi | ticket breached nhưng đã closed → không escalate |

### Nhóm F — Đồng bộ Jira ↔ hệ thống

| # | Kịch bản | Kỳ vọng |
|---|---|---|
| F1 | Tạo từ hệ thống → Jira | ticket sim tạo qua service: issue xuất hiện đúng project, PIC theo `GroupRouting.jiraPicId`, cf Raise được set |
| F2 | Mirror field | đổi trên Jira: summary, priority, Team PIC, Category, Phân loại → DB cập nhật đủ (cột tương ứng) |
| F3 | Webhook signature/idempotency | replay cùng payload 2 lần → 1 lần xử lý |
| F4 | Mất webhook | tắt webhook, kéo 2 ticket sang Close trên Jira, chạy tay reconciler (`SLA_RECONCILE_ENABLED=true`) → DB đóng ticket, backfill `timeCompleted` từ changelog, stamp `slaMet`; ticket đã có `slaMet` không bị ghi đè |
| F5 | Resync script | `resync-jira-status.ts` (dry-run rồi `--apply`) khớp với F4 |
| F6 | Echo-loop | quan sát log sau B5: write-back Nhận/Xong không gây vòng lặp webhook |

### Nhóm G — Mô phỏng đội ASM + đối chiếu số liệu dashboard

Kịch bản tổng hợp: seed **30 ticket** trải 14 ngày (backdate), phân bổ:
- `asm-a`: 12 ticket — 9 đúng hạn, 2 trễ RT, 1 đang pause
- `asm-b`: 10 ticket — 7 đúng hạn, 1 trễ, 2 đang mở (1 at_risk)
- `asm-c`: 8 ticket — 8 đúng hạn, trong đó 2 ticket 24/7 critical
- Trộn đủ 4 priority + 1 ticket escalated + 1 pending >72h.

Đối chiếu (tính tay trước bằng bảng oracle, sai số 0):

| Endpoint | Số cần khớp |
|---|---|
| `GET /asm-workload/sla-performance` | compliance %, breached, avgFrt, pendingTooLong, escalated **per ASM** |
| `GET /asm-workload/balance`, `/:asmId/detail`, `/:asmId/tickets` | đếm ticket đúng người |
| `GET /analytics/sla/kpi` | slaComplianceRate = 24/27 closed…, slaBreached, avgFrt/avgRt (giây, từ hiệu timestamp), escalated |
| `GET /analytics/sla/compliance-trend`, `by-asm`, `heatmap` | trend theo ngày khớp phân bố seed; heatmap ô giờ-raise đúng |
| `GET /sla-risk/counts`, `countdowns`, `pending-aging` | on_track/at_risk/breached/pending khớp trạng thái seed |
| `GET /analytics/export/sla` | file export khớp DB |

---

## 4. Trình tự thực thi & ước lượng

| Bước | Nội dung | Ước lượng |
|---|---|---|
| P0 | Chốt GAP G1–G6 + mapping §1 với user; dựng env test, seed org/ASM/policy, viết 3 script sim | 0.5–1 ngày |
| P1 | Chạy lại unit suite hiện có (`npm test` — 205 spec SLA/Jira đã có) làm baseline | 0.5h |
| P2 | Nhóm A (oracle tính giờ) — thuần DB + script, nhanh | 0.5 ngày |
| P3 | Nhóm B + F (cần Jira test project + webhook) | 1 ngày |
| P4 | Nhóm C + D + E (pause, cảnh báo, escalation) | 0.5 ngày |
| P5 | Nhóm G (30 ticket + đối chiếu dashboard) | 0.5 ngày |
| P6 | Báo cáo: bảng pass/fail per kịch bản + danh sách bug + quyết định G1–G6 | 0.5 ngày |

**Tiêu chí pass tổng thể:**
1. 100% kịch bản A/C khớp oracle tính tay (sai số 0 phút với breachAt, ±1' với elapsed).
2. B/F: mọi mốc stamp đúng ≤ độ trễ webhook; reconciler bắt được 100% case mất webhook; không echo-loop.
3. D/E: cảnh báo đúng người, đúng loại, không trùng; escalation idempotent.
4. G: mọi con số dashboard khớp oracle tuyệt đối.
5. GAP G1–G6 có kết luận rõ (chấp nhận / cần sửa) — riêng G2 (FRT không tính vào compliance) nhiều khả năng phải sửa nếu hợp đồng audit cả Response Time.

## 5. Rủi ro & lưu ý

- **Không test trên prod**: cron thật trên prod đang chạy 10'/lần — ticket sim trên prod sẽ bắn notification thật + escalation thật. Nếu buộc phải dùng prod DB, phải tạo **org test riêng** và tắt Slack webhook env.
- Backdate là kỹ thuật chính — `Date.now()` trong service là thời điểm chạy, nên oracle phải tính theo *thời điểm chạy tick*, không phải thời điểm viết plan.
- Jira test project cần đủ: 3 cf datetime (12129/12130/12131), cf Team PIC/Category/Phân loại, workflow có To Do → INDEV → Close/Done, và webhook trỏ về env test.
