# Plan triển khai SLA theo hợp đồng — 2026-07-10

Quyết định đã chốt với chủ dự án (2026-07-10), giải quyết GAP trong `docs/sla-test-plan-260710.md`:

| GAP | Quyết định |
|---|---|
| G1 (target trong giờ ≠ ngoài giờ) | **Làm** — thêm bộ target ngoài giờ, chọn theo thời điểm raise |
| G2 (FRT không tính compliance) + G6 (không cảnh báo FRT) | **Làm** — feature FRT compliance + live-risk |
| G3 (không phân biệt Sự cố / Yêu cầu) | **Skip** tạm thời — Request nằm ngoài scope đo RT |
| G4 (36h là giờ gì) | **Giờ lịch (calendar/wall-clock)** — đồng hồ SLA chạy 24/7; lịch làm việc chỉ dùng để phân loại raise trong/ngoài giờ và tính deadline "trong ngày tiếp theo" |
| G5 (email/slack chưa có) | Tạm thời làm **tab "Cảnh báo quá hạn"** trên dashboard |

Chia 3 workstream = 3 PR tuần tự. Tổng ước lượng: **~3 ngày dev + test theo test plan**.

---

## WS1 — Engine: target trong giờ / ngoài giờ + đo theo giờ lịch (PR1)

### Ngữ nghĩa mới

1. **Đồng hồ SLA chạy theo giờ lịch** (wall-clock), trừ phút pause. `businessHours` KHÔNG còn dùng để cộng dồn phút nữa, chỉ còn 2 vai trò:
   - Phân loại ticket **raise trong giờ hay ngoài giờ** → chọn bộ target.
   - Tính deadline FRT dạng **"trong ngày tiếp theo"** (= 18:00 ngày làm việc kế tiếp).
2. **Hai bộ target** trên mỗi policy. Bộ đang có (`frt*/rt*`) = trong giờ; thêm bộ ngoài giờ. Mapping hợp đồng (phút):

| Bucket | FRT trong giờ | RT trong giờ | FRT ngoài giờ | RT ngoài giờ |
|---|---|---|---|---|
| critical (Rất Khẩn cấp, 24/7) | 5 | 240 | 5 | 240 (như trong giờ — hợp đồng ghi 24/7) |
| high (Khẩn cấp) | 15 | 480 | 15 | **960** (16h) |
| medium (Bình thường) | 240 | 2160 | `next_business_day` | 2160 |
| low (Thấp) | 480 | **28800** (20 ngày lịch) | `next_business_day` | 28800 |

3. `count247` trong `alertConfig` trở thành **no-op** ở chế độ giờ lịch (mọi thứ đã 24/7); giữ nguyên cho chế độ business (backward-compat).

### Thay đổi schema (`apps/api/prisma/schema.prisma`, model `SlaPolicy` ~:563)

```prisma
clockMode         String  @default("business") @map("clock_mode")   // "business" | "calendar"
afterHoursTargets Json?   @map("after_hours_targets")
```

`afterHoursTargets` JSON (validate bằng util mới, pattern như `alert-config.util.ts`):
```json
{ "critical": {"frt": 5, "rt": 240},
  "high":     {"frt": 15, "rt": 960},
  "medium":   {"frt": "next_business_day", "rt": 2160},
  "low":      {"frt": "next_business_day", "rt": 28800} }
```
`null` → dùng bộ trong giờ cho mọi ticket (hành vi cũ). Migration kèm **data migration**: set `clockMode='calendar'` + `afterHoursTargets` theo bảng trên + update `frt*/rt*` (rtLow 2880→28800, rtMedium giữ 2160, rtHigh 480, rtCritical 240) cho policy default của org SLG.

### Thay đổi code

| File | Việc |
|---|---|
| `modules/sla-risk/business-hours.util.ts` | Thêm `isWithinBusinessHours(date, config): boolean` và `endOfNextBusinessDay(date, config): Date` (18:00 ngày làm việc kế tiếp, skip holiday/ngày disabled). Giữ nguyên 2 hàm cũ cho business mode. |
| `modules/sla-risk/after-hours.util.ts` (mới) | `parseAfterHoursTargets(json)` + `resolveTargets(policy, bucket, raisedAt): {frtMinutes: number \| 'next_business_day', rtMinutes: number, raisedInHours: boolean}` — critical luôn lấy bộ trong giờ. |
| `modules/sla-risk/sla-risk.service.ts` | `computeRisk`/`calculateRisk`/`wasSlaMet`: khi `clockMode='calendar'` → `elapsed = (now − timeRaised)/60000 − totalPausedMinutes`, `breachAt = timeRaised + (rt + paused) phút`; chọn RT qua `resolveTargets`. Business mode giữ nguyên đường cũ. |
| `modules/sla-risk/sla-pause.service.ts` | `resume()`: cộng `totalPausedMinutes` theo wall-clock khi calendar mode (hiện đã có nhánh wall-clock cho count247 — tái dùng). |
| `modules/sla-policies/sla-policies.service.ts` + `dto/*` | DTO thêm `clockMode`, `afterHoursTargets`; `validateTargets` kiểm cả bộ ngoài giờ (FRT<RT, `next_business_day` chỉ hợp lệ cho FRT). |
| `apps/web/src/components/sla/settings/` | `sla-settings-tab.tsx` + `sla-defaults.ts`: bảng target 2 cột **Trong giờ / Ngoài giờ** × 4 priority, select clockMode, ô `next_business_day` = checkbox "Trong ngày tiếp theo". |
| Specs | `business-hours.util.spec.ts` (+2 hàm mới, case cuối tuần/lễ), `sla-risk.service.spec.ts` (calendar mode, chọn bộ target theo raise time, ranh giới 18:00/08:30), `sla-pause.service.spec.ts`, `sla-policies.service.spec` validate. |

**Không recompute `slaMet` của ticket đã đóng** (đã chốt một lần, đổi ngữ nghĩa sẽ làm lệch báo cáo cũ). Nếu muốn quy đổi lịch sử → chạy lại `backfill-sla-met.ts --apply` *sau khi* user xác nhận riêng.

Ước lượng: **1 ngày** (gồm spec).

---## WS2 — FRT compliance + cảnh báo FRT (PR2, phụ thuộc WS1)

### Schema (`JiraTicket` ~:1075)

```prisma
frtDeadline DateTime? @map("frt_deadline")   // chốt tại thời điểm tạo ticket
frtMet      Boolean?  @map("frt_met")        // chốt khi có timeResponse (hoặc close mà chưa response → false)
frtRisk     String?   @map("frt_risk")       // on_track | at_risk | breached | responded
```

### Luồng stamp

| Điểm | Logic |
|---|---|
| Tạo ticket (`ticket-agent.service.ts`, `scheduler/ticket-scheduler.service.ts`, `jira-ticket.service.ts`) | tính `frtDeadline` = `timeRaised + frtMinutes` (calendar) hoặc `endOfNextBusinessDay(timeRaised)` nếu target = `next_business_day`. Fallback: breach-updater tự tính nếu null (ticket cũ). |
| AI auto-reply (`timeResponse = timeRaised`) | `frtMet = true`, `frtRisk = 'responded'` |
| Webhook stamp `timeResponse` (`jira-webhook.service.ts:215-234`) | `frtMet = timeResponse ≤ frtDeadline` (trừ pause nếu đang pause trước khi response — dùng cùng đơn vị wall-clock) |
| Close mà `timeResponse` vẫn null (`jira-webhook.service.ts:186-199`, cạnh chỗ stamp `slaMet`) | `frtMet = false` |
| Reconciler (`jira-status-reconciler.service.ts`) | backfill `frtMet` khi backfill milestones, không ghi đè giá trị đã có |
| Script mới `scripts/backfill-frt-met.ts` | backfill lịch sử (dry-run mặc định, `--apply`), theo mẫu `backfill-sla-met.ts` |

### Cảnh báo FRT (live)

- `sla-breach-updater.service.ts`: với ticket mở **chưa có `timeResponse`** → tính FRT risk song song RT risk; update `frtRisk`; bắn Notification types mới `frt_at_risk` (warning "Sắp trễ phản hồi") / `frt_breached` (critical "Đã trễ phản hồi") cho `asmId`, dedupe 24h sẵn có.
- `alert-config.util.ts`: `notifyOn` mở rộng nhận `frt_at_risk`/`frt_breached` (default bật); threshold at-risk FRT dùng chung config hiện có (min(120', 50% budget FRT) — vì FRT ngắn, cap bằng 50% budget để tránh at_risk ngay khi tạo).

### Bề mặt API/analytics

- `GET /sla-risk/countdowns`: thêm `frtMinutesRemaining`, `frtDeadline`, `frtRisk` mỗi ticket; `GET /sla-risk/counts`: thêm nhóm đếm FRT.
- `analytics-sla.service.ts` → `GET /analytics/sla/kpi`: thêm `frtComplianceRate` (từ `frtMet`, tách khỏi avgFrt hiện có); `by-asm` + `asm-workload-sla.service.ts` (`/asm-workload/sla-performance`): thêm cột `frtCompliance`, `frtBreached`; export CSV thêm cột.
- Specs: webhook (4 case stamp), breach-updater (FRT risk + notify), analytics/asm-workload (tỉ lệ FRT), reconciler backfill.

Ước lượng: **1 ngày**.

---

## WS3 — Tab "Cảnh báo quá hạn" trên dashboard (PR3 — RT-only có thể ship ngay sau WS1, đầy đủ FRT sau WS2)

### API

Endpoint mới trong `modules/sla-risk/sla-risk.controller.ts`:
```
GET /sla-risk/overdue?type=frt|rt|all&asmId=&priority=&state=at_risk|breached&page=&limit=
```
Service: query ticket mở (`slaRisk in ('at_risk','breached')` **hoặc** `frtRisk in (...)`), join asm/user, trả: jiraKey, summary, priority, asmName, timeRaised, deadline (frtDeadline/slaBreachAt), minutesOverdue/minutesRemaining, isPaused, loại vi phạm. Sort: breached trước, quá hạn lâu nhất trước. Tái dùng dữ liệu `slaRisk`/`slaBreachAt` do cron stamp (không recompute mỗi request).

### Web (`apps/web`)

| File | Việc |
|---|---|
| `src/routes/_authenticated/sla-alerts.tsx` (mới) | Trang "Cảnh báo quá hạn". **Lưu ý build**: route mới → chạy `npx vite build` một lần để regenerate `routeTree.gen.ts` trước `npm run web:build`. |
| `src/components/sla/overdue-alerts-table.tsx` (mới) | Bảng: mã Jira (link sang Jira), tiêu đề, khách/nhóm, priority badge, **loại vi phạm** (Phản hồi / Xử lý), ASM, thời điểm raise, deadline, cột "Quá hạn/Còn lại" (đỏ khi breached, vàng khi at_risk, format "2h 15m"), badge Đang pause. Filter: tabs Tất cả / Trễ phản hồi / Trễ xử lý + select ASM + select trạng thái. |
| `src/components/app-sidebar.tsx` | Mục sidebar "Cảnh báo quá hạn" (icon AlertTriangle) + **badge số ticket breached** từ `GET /sla-risk/counts`. |
| Data | TanStack Query, `refetchInterval: 60_000` (cron backend 10'/lần nên 60s poll là đủ). Nút "Pause/Resume" từng dòng gọi `POST /sla-risk/pause|resume/:id` (đã có sẵn). |

Ước lượng: **0.5–1 ngày**.

---

## Trình tự & liên kết với test plan

1. **PR1 (WS1)** → chạy lại nhóm A của test plan với **oracle giờ lịch mới** (A1: Normal raise T2 09:00 + RT 36h → breach **T3 21:00** wall-clock; A4: Urgent raise T3 20:00 ngoài giờ → RT 960' → breach T4 12:00; A7 giữ nguyên).
2. **PR2 (WS2)** → nhóm A2/D bổ sung case FRT (FRT next_business_day: raise CN 14:00 → frtDeadline T2 18:00).
3. **PR3 (WS3)** → thêm nhóm kịch bản H vào test plan: tab hiển thị đúng danh sách/badge/filter, pause từ tab hoạt động.
4. Sau cả 3 PR → chạy full test plan `docs/sla-test-plan-260710.md` (đã cập nhật quyết định GAP ở đầu file đó).

Deploy: theo quy trình chuẩn CLAUDE.md (push master → pull trên Mac mini → `prisma migrate deploy` → build API + web → pm2 restart). Có migration DB (2 bảng) → backup `pg_dump` trước khi migrate trên prod.
