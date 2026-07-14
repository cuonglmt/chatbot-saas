# Thiết kế Hệ thống Setup SLA — TMS Smartlog

> **Mục tiêu:** Cho phép admin tự cấu hình SLA (chỉ tiêu, ngưỡng báo động theo từng mức ưu tiên), tự động cảnh báo **in-app** khi sắp/đã vi phạm SLA, với UI/UX chỉn chu.
> **Nguyên tắc:** Bám sát tài liệu *SLA STM-STD* và **tái sử dụng tối đa** code đã có (`SlaPolicy`, `SlaRiskService`, `SlaBreachUpdaterService`, `AlertService`, `Escalation`). Không phá vỡ API/UI hiện hành.
>
> **Phạm vi lần này (đã chốt với người dùng):** Thiết kế chi tiết → chờ duyệt → mới code. Kênh cảnh báo: **In-app**. Ngưỡng customize: **theo từng mức ưu tiên**.

---

## 1. Đối chiếu Tài liệu ↔ Code hiện tại (Gap Analysis)

| Hạng mục | Tài liệu SLA STM-STD | Code hiện tại | Khoảng trống cần lấp |
|---|---|---|---|
| **4 mức ưu tiên** | 1 Very Urgent · 2 Urgent · 3 Normal · 4 Low | `critical / high / medium / low` + `mapPriority()` đã map cả số Jira (1–5) lẫn tên | ✅ Khớp — giữ nguyên |
| **Chỉ tiêu thời gian** | Response Time + Resolution Time | `frt*` (response) + `rt*` (resolution) theo phút, mỗi priority | ✅ Khớp cấu trúc |
| **Giờ hành chính** | 8h30–18h00, T2–T7 | `businessHours` JSON (mặc định Asia/Ho_Chi_Minh 9–18 T2–T6, 9–13 T7) | ⚠️ Cần sửa default đúng tài liệu (8h30–18h00 T2→T7) + UI sửa |
| **Khung giờ khác nhau** | RT khác nhau: trong giờ HC / ngoài giờ / ngày lễ (vd Urgent 8h vs 16h) | `businessHours` chỉ đếm phút làm việc → ngầm xử lý "ngoài giờ" | ⚠️ Cần làm rõ: chế độ tính (xem §4.4) |
| **Ngưỡng "sắp breach"** | — (ngầm hiểu) | **Hardcode `< 120 phút` = at_risk** (`sla-risk.service.ts:191`) | ❌ Phải customize **theo priority** (Feature #1) |
| **Trạng thái báo động** | — | 3 mức `on_track / at_risk / breached` cố định | ❌ Cho customize label + màu + ngưỡng (Feature #1) |
| **Cảnh báo khi vi phạm** | Kênh Zalo / Email / Chatwoot | `AlertService` (Slack+Email) **chưa nối vào SLA** | ❌ Phải bắn **in-app** khi đổi trạng thái (Feature #2) |
| **Ma trận liên hệ escalation** | Bảng liên hệ theo mức độ (Head of Op / ASM Mgr / ASM Staff) | `Escalation` log có nhưng **không có bảng định tuyến người nhận** | ⚠️ Thêm bảng routing (tùy chọn, §4.3) |
| **UI cấu hình SLA** | — | `settings.tsx` có Tabs, **chưa có tab SLA** | ❌ Thêm tab SLA + editor (Feature #3) |
| **Thông báo in-app** | — | **Không tồn tại** | ❌ Thiết kế mới `Notification` (Feature #2) |

**Kết luận:** Khung dữ liệu SLA đã vững. Cần bổ sung 4 mảnh: (1) ngưỡng báo động customize theo priority, (2) hạ tầng notification in-app + nối vào cron, (3) UI setup, (4) chỉnh default business hours đúng tài liệu.

---

## 2. Kiến trúc tổng thể

```
┌────────────────────────────────────────────────────────────────────┐
│  FRONTEND (React + TanStack + shadcn)                                │
│                                                                      │
│  /settings  ──► Tab "SLA"  ─────────────┐    NotificationBell (🔔)    │
│     ├─ PolicyEditor (FRT/RT/priority)   │       ▲ poll 30s            │
│     ├─ AlertStateEditor (ngưỡng+màu)    │       │                     │
│     ├─ BusinessHoursEditor              │   GET /notifications        │
│     ├─ LivePreview (gauge + timeline)   │                             │
│     └─ ChannelConfig (in-app on/off)    │                             │
└──────────┬─────────────────────────────┴─────────────────────────────┘
           │ REST (JWT + RLS theo org)
┌──────────▼─────────────────────────────────────────────────────────┐
│  BACKEND (NestJS + Prisma + Postgres RLS)                           │
│                                                                     │
│  SlaPoliciesModule  ──(+alertThresholds, +alertStates JSON)         │
│  SlaRiskService     ──resolveState(): thay hardcode 120             │
│  SlaBreachUpdater (cron 10') ──► phát hiện đổi trạng thái            │
│        │                                                            │
│        ├──► NotificationService.emit()  (in-app, ghi DB)            │
│        └──► AlertService (email/slack — đã có, bật sau)             │
│  AutoEscalationService ──► (đã có) tạo Escalation khi breached      │
└─────────────────────────────────────────────────────────────────── ┘
```

---

## 3. Mô hình khái niệm: "SLA Alert State"

Một ticket đang chạy có một **state** suy ra từ % ngân sách thời gian đã tiêu (RT budget). Giữ 3 state để **không phá vỡ** `slaRisk` hiện hành (`on_track / at_risk / breached`), nhưng cho admin customize **ngưỡng + nhãn + màu** theo **từng priority**.

```
elapsed%  0 ─────────── warningAt% ──────────── 100% ────────►
state     │  on_track   │      at_risk         │  breached
màu       │  🟢 xanh     │      🟡 cam          │  🔴 đỏ
```

- `warningAt%` mặc định: **critical 50% · high 65% · medium 75% · low 85%** (priority càng cao càng cảnh báo sớm). Admin chỉnh được từng dòng.
- Hỗ trợ **2 chế độ ngưỡng** cho mỗi priority:
  - `percent` — cảnh báo khi đã tiêu ≥ X% ngân sách RT (khuyến nghị, scale theo mọi priority).
  - `minutes` — cảnh báo khi còn ≤ X phút (tương thích logic cũ "< 120 phút").
- Nhãn + màu mỗi state customize được (vd đổi "at_risk" → "Cần chú ý", màu `#f59e0b`).

> Giữ đúng tên 3 state ở DB/`slaRisk` để các bảng/chart analytics hiện có không phải đổi. Phần customize chỉ là **lớp trình bày + ngưỡng**.

---

## 4. Thay đổi Data Model (Prisma)

### 4.1. Mở rộng `SlaPolicy` (thêm cột, không phá vỡ)

```prisma
model SlaPolicy {
  // ... giữ nguyên toàn bộ field cũ (frt*, rt*, businessHours, ...) ...

  // MỚI: ngưỡng báo động theo priority + định nghĩa state (label/màu)
  alertConfig Json @default("{}") @map("alert_config")
  // MỚI: bật/tắt cảnh báo in-app cho policy này
  alertsEnabled Boolean @default(true) @map("alerts_enabled")
}
```

**Cấu trúc `alertConfig`** (validate bằng Zod/class-validator, parse an toàn giống `parseBusinessHoursConfig`):

```jsonc
{
  "thresholds": {
    "critical": { "mode": "percent", "warnAt": 50 },
    "high":     { "mode": "percent", "warnAt": 65 },
    "medium":   { "mode": "percent", "warnAt": 75 },
    "low":      { "mode": "minutes", "warnAt": 120 }   // còn ≤120' thì cảnh báo
  },
  "states": {
    "on_track": { "label": "Đúng hạn",   "color": "#22c55e" },
    "at_risk":  { "label": "Sắp vi phạm", "color": "#f59e0b" },
    "breached": { "label": "Đã vi phạm",  "color": "#ef4444" }
  },
  "notifyOn": ["at_risk", "breached"],   // state nào thì bắn notification
  "channels": { "inApp": true, "email": false, "slack": false }
}
```

> Để trong JSON (thay vì nhiều cột) vì: (a) số chiều = priority × thuộc tính lớn, (b) đồng nhất pattern với `businessHours` đã có, (c) dễ thêm state/kênh sau này không cần migration.

### 4.2. Bảng mới `Notification` (in-app)

```prisma
model Notification {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  userId         String?  @map("user_id") @db.Uuid   // null = broadcast cả org

  type     String                                    // 'sla_at_risk' | 'sla_breached' | 'escalation'
  severity String  @default("warning")               // 'info' | 'warning' | 'critical'
  title    String
  body     String?
  // liên kết nguồn để click mở thẳng ticket
  entityType String? @map("entity_type")             // 'ticket'
  entityId   String? @map("entity_id") @db.Uuid
  metadata   Json    @default("{}")

  readAt    DateTime? @map("read_at") @db.Timestamptz
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId, userId, readAt])
  @@index([entityType, entityId])
  @@map("notifications")
}
```

- **Idempotency:** trước khi tạo notification cho 1 ticket+state, kiểm tra đã có notification cùng `entityId` + `type` trong cửa sổ thời gian (vd 24h) chưa → tránh spam mỗi 10 phút. (Giống cách `autoEscalate` chống trùng.)
- **RLS:** thêm policy `notifications_org_isolation` theo `current_setting('app.current_organization_id')` — giống các bảng khác.
- Người nhận: nếu ticket có `asmId` → gửi cho ASM đó; nếu không → broadcast (`userId = null`) cho admin/agent của org.

### 4.3. (Tùy chọn) Bảng `SlaContactRoute` — ma trận liên hệ theo tài liệu

Mô hình hóa bảng liên hệ trong tài liệu (Head of Operation / ASM Manager / ASM Staff theo mức độ). **Đề xuất Phase 2** — không bắt buộc cho 3 feature chính.

```prisma
model SlaContactRoute {
  id             String @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String @map("organization_id") @db.Uuid
  priority       String                       // critical|high|medium|low
  userId         String @map("user_id") @db.Uuid   // người nhận escalation
  order          Int    @default(0)           // thứ tự leo thang
  @@map("sla_contact_routes")
}
```

### 4.4. Chỉnh default Business Hours đúng tài liệu

Sửa `getDefaultBusinessHoursConfig()` → **8h30–18h00, T2→T7** (tài liệu), `sunday.enabled=false`, `timezone: Asia/Ho_Chi_Minh`.

> **Lưu ý chế độ tính RT theo khung giờ:** Tài liệu cho RT khác nhau giữa "trong giờ HC / ngoài giờ / ngày lễ". Cách tiếp cận hiện tại (đếm *business minutes*) tự nhiên xử lý việc này: thời gian ngoài giờ không bị tính, nên một ticket Urgent mở lúc 22h chỉ bắt đầu "đếm" từ 8h30 hôm sau. Đề xuất **giữ mô hình business-minutes** cho Normal/Low/High; với **Very Urgent (critical) → tính 24/7** (đặt cờ `count247: true` per-priority trong `alertConfig` hoặc business hours bật cả tuần). Sẽ làm rõ khi implement.

---

## 5. Thiết kế Backend

### 5.1. `SlaRiskService` — thay ngưỡng hardcode bằng ngưỡng customize

Hiện tại (`sla-risk.service.ts:189-192`):
```ts
if (minutesRemaining < 0) risk = 'breached';
else if (minutesRemaining < 120) risk = 'at_risk';   // ❌ hardcode
else risk = 'on_track';
```

Thiết kế mới — thêm ngưỡng vào `ResolvedSlaPolicy` và một hàm thuần `resolveState`:

```ts
export interface ResolvedSlaPolicy {
  businessHours: BusinessHoursConfig | null;
  rt: Record<SlaPriority, number>;
  frt: Record<SlaPriority, number>;
  thresholds: Record<SlaPriority, { mode: 'percent' | 'minutes'; warnAt: number }>; // MỚI
}

/** Xác định state dựa trên ngưỡng customize của priority. */
private resolveState(
  minutesRemaining: number,
  rtBudget: number,
  th: { mode: 'percent' | 'minutes'; warnAt: number },
): 'on_track' | 'at_risk' | 'breached' {
  if (minutesRemaining < 0) return 'breached';
  const warnMinutes = th.mode === 'percent'
    ? rtBudget * (1 - th.warnAt / 100)   // còn lại (100-warnAt)% ngân sách
    : th.warnAt;
  return minutesRemaining <= warnMinutes ? 'at_risk' : 'on_track';
}
```

- `loadPolicy()` đọc thêm `alertConfig.thresholds`, fallback về default (critical 50/high 65/medium 75/low: 120') khi org chưa cấu hình → **giữ tương thích ngược** (low 120' = đúng hành vi cũ).
- `calculateRisk` gọi `resolveState` thay cho khối if hardcode. `at_risk` cũ (`<120`) trở thành trường hợp riêng của ngưỡng mặc định → không đổi kết quả cho org chưa cấu hình.

### 5.2. `NotificationService` (module mới `modules/notifications`)

```
modules/notifications/
├── notifications.controller.ts   GET / · PATCH /:id/read · POST /read-all · GET /unread-count
├── notifications.service.ts      emit() · list() · markRead() · unreadCount()
├── dto/
└── notifications.module.ts
```

API (JWT + RLS, scope theo org & user):
| Method | Path | Mô tả |
|---|---|---|
| `GET` | `/notifications?unread=true&limit=20` | Danh sách cho user hiện tại (của org) |
| `GET` | `/notifications/unread-count` | Số chưa đọc (cho badge 🔔) |
| `PATCH` | `/notifications/:id/read` | Đánh dấu đã đọc |
| `POST` | `/notifications/read-all` | Đọc tất cả |

`emit(orgId, { userId?, type, severity, title, body, entityType, entityId })` — có chống trùng (idempotency window).

### 5.3. Nối cảnh báo vào `SlaBreachUpdaterService`

Đây là điểm hook lý tưởng: cron 10' **đã** so sánh `riskChanged`. Chỉ cần khi state chuyển sang `at_risk`/`breached` thì `emit`:

```ts
if (riskChanged) {
  updates.push({ id: ticket.id, slaRisk: risk, slaBreachAt: breachAt });

  const policy = policyMap.get(ticket.organizationId)!;
  if (policy.alertsEnabled && policy.notifyOn.includes(risk)) {
    await this.notifications.emit(ticket.organizationId, {
      userId: ticket.asmId ?? undefined,
      type: risk === 'breached' ? 'sla_breached' : 'sla_at_risk',
      severity: risk === 'breached' ? 'critical' : 'warning',
      title: risk === 'breached'
        ? `🔴 Ticket ${ticket.jiraIssueKey} đã vi phạm SLA`
        : `🟡 Ticket ${ticket.jiraIssueKey} sắp vi phạm SLA`,
      body: ticket.summary,
      entityType: 'ticket',
      entityId: ticket.id,
      metadata: { priority: this.mapPriority(ticket.priority), breachAt },
    });
  }
}
```

> Chỉ bắn khi **đổi trạng thái** (riskChanged) ⇒ tự nhiên không spam mỗi 10 phút. `AlertService` (email/slack) có thể gọi song song ở đây khi bật kênh — hạ tầng đã sẵn, chỉ cần `notifyOn`/`channels`.

### 5.4. Tái sử dụng — KHÔNG động vào

- `SlaPoliciesService` CRUD đã validate `frt<rt` → chỉ thêm validate `alertConfig` (warnAt 0–100 cho percent, >0 cho minutes).
- `AutoEscalationService` giữ nguyên (tạo `Escalation` khi breached) → notification và escalation độc lập, bổ trợ nhau.
- Analytics SLA, các chart, `getRiskCounts` → không đổi.

---

## 6. Thiết kế Frontend (UI/UX)

### 6.1. Tab "SLA" mới trong `/settings`

Thêm `<TabsTrigger value="sla">` vào [settings.tsx](apps/web/src/routes/_authenticated/settings.tsx) — đúng pattern Tabs + Card + React Query + `toast` đã dùng. Bố cục 2 cột:

```
┌─ Tab: SLA ──────────────────────────────────────────────────────────┐
│  [Chính sách: ▼ Mặc định (TMS STD)]  [+ Tạo policy]  [Đặt mặc định]  │
│ ┌───────────────────────────────┐ ┌──────────────────────────────┐  │
│ │ ① CHỈ TIÊU THỜI GIAN (phút)   │ │ ④ XEM TRƯỚC (Live Preview)    │  │
│ │  Priority │ Phản hồi │ Giải q. │ │   ╭───────── gauge ────────╮  │  │
│ │  🔴 Critical│  [5]   │ [120]   │ │   │   🟡 Sắp vi phạm        │  │  │
│ │  🟠 High    │ [15]   │ [240]   │ │   │   còn 38' / 120'        │  │  │
│ │  🟡 Medium  │ [60]   │ [1440]  │ │   ╰─────────────────────────╯  │  │
│ │  🟢 Low     │ [240]  │ [2880]  │ │  Timeline: 🟢──🟡──┃──🔴       │  │
│ ├───────────────────────────────┤ │  Thử: priority [High ▼]        │  │
│ │ ② NGƯỠNG BÁO ĐỘNG (per prio)  │ │       mở lúc [2h trước ▼]      │  │
│ │  Critical  ◉percent ○min [50%]│ └──────────────────────────────┘  │
│ │  High      ◉percent ○min [65%]│ ┌──────────────────────────────┐  │
│ │  Medium    ◉percent ○min [75%]│ │ ③ TRẠNG THÁI (label + màu)    │  │
│ │  Low       ○percent ◉min [120]│ │  🟢 [Đúng hạn    ] [#22c55e]  │  │
│ ├───────────────────────────────┤ │  🟡 [Sắp vi phạm ] [#f59e0b]  │  │
│ │ ⑤ GIỜ HÀNH CHÍNH              │ │  🔴 [Đã vi phạm  ] [#ef4444]  │  │
│ │  TZ Asia/Ho_Chi_Minh          │ ├──────────────────────────────┤  │
│ │  T2–T7  08:30 – 18:00  ☑      │ │ ⑥ CẢNH BÁO                    │  │
│ │  CN     ☐ nghỉ                │ │  🔔 In-app          [bật ●]   │  │
│ │  + Ngày lễ                    │ │  Bắn khi: ☑at_risk ☑breached  │  │
│ └───────────────────────────────┘ │  ✉ Email / Slack    [tắt ○]   │  │
│                          [Hủy]  [💾 Lưu chính sách SLA]            │  │
└──────────────────────────────────────────────────────────────────── ┘
```

**Component mới** (đặt trong `apps/web/src/components/sla/settings/`):
| Component | Vai trò |
|---|---|
| `sla-settings-tab.tsx` | Container, chọn policy, load/save qua `slaPoliciesApi`, dirty-state |
| `sla-targets-editor.tsx` | Bảng FRT/RT theo priority (Input số, validate FRT<RT realtime) |
| `sla-threshold-editor.tsx` | ⓶ ngưỡng per-priority: RadioGroup percent/minutes + Slider/Input |
| `sla-state-editor.tsx` | ⓷ label + color picker cho 3 state |
| `sla-business-hours-editor.tsx` | ⓹ lịch tuần + holidays |
| `sla-alert-channel-config.tsx` | ⓺ Switch in-app + checkbox notifyOn |
| `sla-live-preview.tsx` | ⓸ gauge + timeline tính state realtime từ form (client-side, mirror `resolveState`) |

**UX nhấn mạnh (cho "đẹp, chỉn chu"):**
- **Live Preview** dùng lại Recharts (đã có) — gauge bán nguyệt đổi màu theo state; thanh timeline 🟢🟡🔴 di chuyển con trỏ "now". Chọn priority + thời điểm mở giả lập để thấy ngay state.
- Validate realtime: FRT≥RT → viền đỏ + tooltip; warnAt ngoài [0,100] → chặn.
- Dirty-state: nút Lưu chỉ active khi có thay đổi; cảnh báo khi rời trang chưa lưu.
- Màu state lấy từ `alertConfig.states` → đồng bộ cả `SlaRiskPanel`, badge ticket, donut (1 nguồn màu duy nhất).
- Dark-mode ready (đang dùng CSS vars `--popover/--border`).

### 6.2. `NotificationBell` (🔔) trên header

- Đặt ở layout `_authenticated` (cạnh avatar). Badge số `unread-count`.
- React Query `refetchInterval: 30s` (theo pattern polling sẵn có — không có websocket).
- Popover danh sách: icon theo `severity` (🟡/🔴), tiêu đề, thời gian tương đối (`formatRelative` đã có), click → điều hướng `/tickets?focus={entityId}` và `markRead`.
- Nút "Đọc tất cả". Empty state thân thiện.

Component: `apps/web/src/components/notifications/notification-bell.tsx` + `notification-item.tsx`. API binding trong `lib/api.ts`: `notificationsApi.list/unreadCount/markRead/readAll`.

---

## 7. API tổng hợp (mới + mở rộng)

| Method | Endpoint | Quyền | Ghi chú |
|---|---|---|---|
| `GET/POST/PATCH/DELETE` | `/sla-policies*` | admin (ghi), all (đọc) | **Đã có** — DTO thêm `alertConfig`, `alertsEnabled` |
| `GET` | `/notifications` | all | Mới |
| `GET` | `/notifications/unread-count` | all | Mới |
| `PATCH` | `/notifications/:id/read` | all | Mới |
| `POST` | `/notifications/read-all` | all | Mới |

---

## 8. Kế hoạch triển khai (Phases)

**Phase 1 — Ngưỡng customize (Feature #1)**
1. Migration: `SlaPolicy.alertConfig`, `alertsEnabled`.
2. `parseAlertConfig()` (validate + default) trong `sla-risk`.
3. `loadPolicy()` nạp thresholds; `resolveState()` thay hardcode 120; cập nhật `ResolvedSlaPolicy`.
4. DTO `Create/UpdateSlaPolicyDto` + validate trong `SlaPoliciesService`.
5. Unit test: `resolveState` (percent & minutes), tương thích ngược.

**Phase 2 — Notification in-app (Feature #2)**
6. Migration: bảng `notifications` + RLS policy.
7. `NotificationsModule` (service + controller + DTO).
8. Nối `emit()` vào `SlaBreachUpdaterService` (chống trùng).
9. Test: emit khi `riskChanged`, không spam khi state giữ nguyên.

**Phase 3 — UI/UX (Feature #3)**
10. Tab SLA + 7 component editor + Live Preview.
11. `NotificationBell` + polling 30s.
12. Đồng bộ màu state vào `SlaRiskPanel`/badge ticket.

**Phase 4 — Bám tài liệu (tinh chỉnh)**
13. Sửa default business hours 8h30–18h00 T2→T7.
14. (Tùy chọn) `SlaContactRoute` + chế độ 24/7 cho critical.
15. Bật kênh email/Slack qua `AlertService` (đã sẵn) khi cần.

---

## 9. Bám sát tài liệu — ánh xạ rõ ràng

| Mục tài liệu | Thể hiện trong thiết kế |
|---|---|
| 4 mức ưu tiên (Very Urgent…Low) | `SlaPriority` + `mapPriority()` (giữ nguyên) |
| Bảng 2 — Response/Resolution Time | `frt*`/`rt*` editor ⓵; default đúng bảng |
| Giờ HC 8h30–18h00 T2→T7 | Business Hours editor ⓹ + sửa default |
| RT khác theo khung giờ / ngày lễ | Business-minutes + holidays; critical 24/7 (cờ) |
| Kênh Zalo/Email/Chatwoot | `channels` trong `alertConfig`; in-app trước, email/slack sẵn sàng |
| Bảng liên hệ escalation theo mức độ | `SlaContactRoute` (Phase 4, tùy chọn) + `Escalation` đã có |
| Quy trình tiếp nhận/giải quyết (Bảng 1) | Không đổi luồng; SLA chỉ đo & cảnh báo |

---

## 10. Rủi ro & lưu ý

- **Tương thích ngược:** mọi field mới đều có default; org chưa cấu hình → hành vi y hệt hiện tại (low at_risk = 120'). Migration chỉ *thêm cột*, không sửa/xóa.
- **Không spam:** chỉ bắn khi `riskChanged` + idempotency window 24h cho notification.
- **RLS:** bảng `notifications` phải có policy cách ly org như các bảng khác (defense-in-depth).
- **Hiệu năng:** cron đã batch 200; `emit` chạy trong vòng lặp nhưng chỉ với ticket *đổi trạng thái* (số nhỏ).
- **Cache:** sau khi sửa policy phải gọi `slaRisk.invalidate(orgId)` (đã có sẵn trong `SlaPoliciesService.update`).
```
