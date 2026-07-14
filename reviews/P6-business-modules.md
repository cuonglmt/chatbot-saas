# Review P6 — Business Modules (SLA, Analytics, Org, Monitoring)

> Chuẩn đối chiếu: `docs/REVIEW-PRD.md` mục 4.6, 5 (NFR), 6 (rubric).
> Phạm vi: `modules/{customers,departments,escalations,sla-policies,sla-risk,analytics,asm-workload}`, `admin/**`, `monitoring/**`.
> Ngày: 2026-06-18 — READ-ONLY review (không sửa code).

## Tóm tắt tình trạng

Phần P6 nhìn chung **chắc chắn về multi-tenancy ở tầng CRUD**: hầu hết query đều scoped `organizationId`, controller đều có `JwtAuthGuard + RolesGuard + @Roles`, pagination có cap `Max(100)`, analytics dùng raw SQL hợp lý (FILTER/GROUP BY thay vì N+1), CSV export chống formula-injection, có audit-log cho customer/department. Tuy nhiên có **một số lỗ hổng isolation thực sự** (SLA pause theo `ticketId` không scope org → IDOR; `getTargets` dùng `findUnique` không org), **một bug đơn vị tính trong SLA pause** (trừ phút wall-clock khỏi phút business), **cache business-hours theo singleton service không bao giờ invalidate** (rủi ro rò cấu hình cross-tenant + stale), và một số chỗ N+1/full-scan trong analytics/escalation cron. `business-hours.util` có spec tốt nhưng **thiếu test cho DST và cho hàm `calculateRisk` (gồm logic pause)** — vùng rủi ro nhất lại chưa được test.

Số liệu: **CRITICAL 3 · HIGH 6 · MEDIUM 9 · LOW 6 · INFO 4**.

---

## Findings

### CRITICAL

- **[CRITICAL] `modules/sla-risk/sla-pause.service.ts:14,43,90` — Pause/Resume/History theo `ticketId` KHÔNG scope `organizationId` → IDOR cross-tenant.**
  `pause()`, `resume()`, `getHistory()` đều dùng `findUnique({ where: { id: ticketId } })` / `findMany({ where: { ticketId } })` không kèm `organizationId`. Controller `sla-risk.controller.ts:45-66` nhận `ticketId` từ param nhưng **không truyền `orgId` xuống service**. Một user org A có thể pause/resume/đọc lịch sử pause của ticket org B nếu đoán được id. Vi phạm "zero cross-tenant" (PRD mục 5, rubric 3).
  *Sửa:* thêm `@CurrentOrganization()` vào controller, đổi sang `findFirst({ where: { id: ticketId, organizationId } })`; `getHistory` filter `ticket: { organizationId }`.

- **[CRITICAL] `modules/sla-policies/sla-policies.service.ts:172` — `getTargets()` dùng `prisma.slaPolicy.findUnique({ where: { id: policyId } })` không scope org.**
  Trả FRT/RT của policy bất kỳ org nào nếu biết `policyId`. Đây là helper dùng chung; nếu được gọi từ luồng có input ngoài → leak cấu hình SLA cross-tenant.
  *Sửa:* thêm tham số `organizationId` và dùng `findFirst({ where: { id: policyId, organizationId } })`.

- **[CRITICAL] `modules/sla-risk/sla-risk.service.ts:44,219-230` + `sla-breach-updater.service.ts:60` — `businessHoursCache` là Map trên SINGLETON service, không TTL/không invalidate, key theo orgId nhưng dùng chung instance.**
  `SlaRiskService` là provider singleton (NestJS default). `businessHoursCache` được nạp lần đầu rồi **không bao giờ refresh**: nếu admin sửa `businessHours` trong SLA policy, mọi tính toán risk tiếp theo vẫn dùng cấu hình cũ cho tới khi restart. Đồng thời breach-updater (cron) gọi `setBusinessHoursCache` cho từng org đang quét → cache phình theo số org, dữ liệu cấu hình của org này nằm cạnh org khác trong cùng instance (rủi ro logic-bug nếu sau này ai đó đọc cache theo sai key). Vi phạm "tính SLA đúng & cấu hình được" (PRD 4.6).
  *Sửa:* bỏ cache trong service, hoặc dùng cache có TTL (vd 5-10 phút) + invalidation khi update/setDefault SLA policy; tuyệt đối không coi cache là source-of-truth lâu dài.

### HIGH

- **[HIGH] `modules/sla-risk/sla-risk.service.ts:65-79` — Sai ĐƠN VỊ khi trừ pause: `totalPausedMinutes` (phút wall-clock) bị trừ khỏi phút *business* và cộng vào target business-minutes.**
  `resume()` tính `pausedMinutes = round(pausedMs/60000)` = phút thực tế (gồm cả ngoài giờ/cuối tuần). Nhưng `calculateRisk` lại làm `elapsedBusinessMinutes = calculateBusinessMinutes(...) - pausedMinutes` và `breachAt = calculateBreachAt(timeRaised, rtMinutes + pausedMinutes, ...)`. Trộn hai hệ đơn vị: ticket pause qua cuối tuần (48h wall-clock) sẽ bị trừ ~2880 "phút business" dù chỉ chiếm vài giờ trong giờ làm việc → risk/breachAt sai lệch lớn. Vi phạm "pause SLA đúng" (PRD 4.6).
  *Sửa:* lưu pause dưới dạng business-minutes (tính qua `calculateBusinessMinutes` trên khoảng pause), hoặc bỏ qua pause khi đang ở business-hours mode và xử lý pause bằng cách dời `timeRaised`/mốc tính.

- **[HIGH] `modules/sla-risk/sla-risk.service.ts:60-90` — Dùng tier RT cứng trong code (`TIER_RT_MINUTES`/`TIER_FRT_MINUTES`) thay vì đọc từ `SlaPolicy` (frt/rt theo priority).**
  PRD 4.6 yêu cầu SLA "policy theo priority (critical/high/medium/low) với FRT/RT". Service này lại tính risk theo `customer.tier` (strategic/key/medium/small) với số phút hardcode, hoàn toàn bỏ qua `SlaPolicy` đã CRUD ở module `sla-policies`. Hai hệ SLA song song, không nhất quán — cấu hình policy của admin không ảnh hưởng tới countdown/breach thực tế.
  *Sửa:* thống nhất: hoặc map tier→policy, hoặc đọc target từ default `SlaPolicy` của org theo priority ticket.

- **[HIGH] `modules/sla-risk/sla-breach-updater.service.ts:52-62` — N+1 query trong vòng lặp batch để nạp business-hours từng org (per ticket).**
  Dù có `businessHoursMap` chống lặp, vòng `for (ticket of tickets)` gọi `slaPolicy.findFirst` riêng cho mỗi org chưa thấy — với nhiều org/batch là nhiều round-trip tuần tự. Với mục tiêu 85+ org (PRD 1) sẽ chậm.
  *Sửa:* gom `organizationId` distinct của batch rồi một query `slaPolicy.findMany({ where: { organizationId: { in }, isDefault: true } })`.

- **[HIGH] `modules/sla-risk/sla-breach-updater.service.ts:40` + `escalations/auto-escalation.service.ts:22-58` — Cron quét `jiraTicket` GLOBAL (không org) với filter `status notIn [...]`; cần index phù hợp, dễ full-scan.**
  Đây là cron toàn hệ thống nên không thể scope org (chấp nhận được), nhưng `where status notIn (...)` trên bảng tickets lớn + `escalations: { none: {...} }` (subquery) dễ thành seq-scan nếu thiếu index `(status)`, `(slaRisk,status)`, `(pendingAt,status)`. Cần xác nhận index ở P8.
  *Sửa:* xác nhận/ thêm composite index phục vụ các filter cron; cân nhắc thêm điều kiện thời gian để giới hạn tập quét.

- **[HIGH] `admin/services/dashboard-metrics.service.ts:22,154,166` + `dashboard.controller.ts:51,70,166` — Toàn bộ admin dashboard hardcode về `DEFAULT_ORG_ID`, bỏ qua tenant context.**
  Admin metrics/sync/charts chỉ phản ánh 1 org duy nhất từ env. Trong hệ multi-tenant 85+ org đây là sai chức năng (chỉ thấy org mặc định) và là điểm dễ nhầm là "an toàn" trong khi thực ra không có isolation theo người gọi (chỉ chặn bằng `ADMIN_API_KEY`). Lệch PRD 4.6 ("admin dashboard metrics" cho org).
  *Sửa:* nhận `organizationId` từ query/JWT của admin; nếu là super-admin xem cross-org thì phải explicit và có RBAC tương ứng, không silently dùng env.

- **[HIGH] `admin/guards/admin-auth.guard.ts:18-21` & `common/guards/api-key.guard.ts:15-21` — Fail-open trong development khi chưa cấu hình key; so sánh API key không timing-safe.**
  `if (!validApiKey && isDev) return true` cho phép truy cập không key khi `NODE_ENV=development`. Đồng thời so sánh `apiKey !== validApiKey` bằng `!==` (không `timingSafeEqual`) — có thể bị timing attack về mặt lý thuyết. Metrics có thể leak thông tin vận hành.
  *Sửa:* không fail-open kể cả dev (yêu cầu key tường minh), dùng `crypto.timingSafeEqual` cho so sánh.

### MEDIUM

- **[MEDIUM] `modules/sla-risk/sla-risk.service.ts:179-208` — `getRiskCounts` đếm theo cột `slaRisk` đã lưu, nhưng updater chỉ cập nhật mỗi 10 phút và BỎ QUA ticket `isPaused` (breach-updater:67).**
  Số đếm risk panel có thể stale tới 10 phút và ticket đang pause không bao giờ được phản ánh đúng trong cột → counts lệch so với `getCountdowns` (tính realtime). Cần thống nhất nguồn.

- **[MEDIUM] `modules/sla-risk/business-hours.util.ts:248-249` — `calculateBreachAt` không kẹp `breachMinute` vào `schedEnd`; khi `remainingMinutes == availableMinutes` trả đúng `schedEnd` (ok), nhưng nếu `daySchedule.start > end` (config lỗi) hoặc start-day skip logic gặp `fromMinute==schedEnd` thì rơi sang ngày sau — biên chưa được test.**
  Logic chính đúng theo spec, nhưng thiếu phòng thủ cho config nghịch (`start>=end`) → có thể vòng tới MAX_DAYS rồi fallback 24/7 âm thầm.
  *Sửa:* validate `start<end` ở `parseBusinessHoursConfig`; thêm test biên.

- **[MEDIUM] `modules/analytics/analytics-sla.service.ts:183-228` (`getByAsm`) — N+1: với mỗi ASM group chạy 3 query (user/breached/escalation) song song nhưng không bounded; nhiều ASM → bùng nổ query.**
  *Sửa:* lấy danh sách asmId rồi `user.findMany({ id: { in } })`, và gộp đếm breached/escalation bằng groupBy/raw 1-2 query.

- **[MEDIUM] `modules/analytics/analytics-ai.service.ts:22-39` (`getProviderStats`) — N+1: loop từng provider chạy `count` success riêng.**
  *Sửa:* dùng `groupBy(['provider','success'])` một lần rồi tổng hợp ở app.

- **[MEDIUM] `modules/analytics/analytics-sla.service.ts:60-77` (`getSlaMetrics`) & `analytics-tickets.service.ts:115-126` (`getFrtByModule`) — Kéo toàn bộ rows về app để tính median/avg, không cap `take`.**
  Với date range rộng và org lớn, `findMany` không giới hạn → payload lớn + tính toán trong Node (vi phạm "không full scan / payload lớn", rubric 5). Median nên tính ở DB (`percentile_cont`).
  *Sửa:* dùng SQL aggregate (`percentile_cont(0.5)`, `avg`) hoặc thêm cap + cảnh báo.

- **[MEDIUM] `modules/analytics/analytics-sla.service.ts:230-256`, `analytics-tickets.service.ts:144-170`, `analytics-ai.service.ts:101-114` — `$queryRaw` JOIN `customers`/`knowledge_base`/`kb_query_log` chỉ scope org ở bảng chính, KHÔNG ràng buộc `organization_id` ở bảng JOIN.**
  Vd `getTopWorstCustomers` JOIN `jira_tickets t ON t.customer_id=c.id` lọc `c.organization_id`; vì `customer_id` là FK nội bộ nên thực tế cùng org, nhưng `getKbUsage` JOIN `knowledge_base k ON k.id=q.kb_id` không kiểm `k.organization_id`. Nếu `kb_id` lỡ tham chiếu chéo (data bẩn) sẽ leak title KB org khác. Defense-in-depth còn thiếu.
  *Sửa:* thêm `AND k.organization_id = ${orgId}` ở các JOIN bảng tenant-scoped.

- **[MEDIUM] `modules/asm-workload/asm-workload-sla.service.ts:44-50` — `escalationCountsRaw` raw SQL đếm escalation theo ASM KHÔNG có date filter, trong khi tickets/FRT có date filter.**
  Cột `escalatedCount` không đồng nhất khoảng thời gian với các metric khác trong cùng bảng kết quả → gây hiểu nhầm.
  *Sửa:* thêm điều kiện `e.created_at`/`jt.time_raised` theo `dateFilter`.

- **[MEDIUM] `modules/asm-workload/asm-workload.service.ts:75-121` (`getAsmDetail`) — Query nested `customer.jiraTickets` không cap; ASM quản lý nhiều khách + nhiều ticket → payload phình.**
  *Sửa:* tính count breached/total bằng aggregate thay vì kéo full `jiraTickets`.

- **[MEDIUM] `modules/departments/departments.service.ts:211-235` (`delete`) — Department dùng HARD delete, khác hẳn customer (soft-delete `isActive`).**
  PRD 4.6 nhóm "Customers/Departments/Escalations: CRUD, soft-delete". Department hard-delete có thể vỡ FK (users/KB tham chiếu departmentId) và mất audit trail. Không nhất quán với phần còn lại.
  *Sửa:* cân nhắc soft-delete hoặc check ràng buộc (users/KB) trước khi xóa.

### LOW

- **[LOW] `modules/escalations/escalations.service.ts:82,189-197` — Phân biệt actor system bằng so sánh chuỗi `'system-auto'`/`'system-orchestrator'` rải rác.**
  Magic string; dễ lệch giữa các module. Nên dùng hằng số chung.

- **[LOW] `modules/sla-policies/sla-policies.service.ts:97,191-205` — `validateTargets(mergedDto)` chỉ check `frt>=rt` khi cả hai truthy; FRT=0 sẽ bị bỏ qua validation (0 là falsy).**
  Cho phép set FRT=0 vô tình. Nên dùng `!= null` thay vì truthy.

- **[LOW] `modules/sla-policies/sla-policies.service.ts:208-221` (`getDefaultBusinessHours`) vs `business-hours.util.ts:264-278` — Trùng lặp định nghĩa default business hours (và bản trong service thiếu `start/end` cho sunday).**
  Trùng lặp + nguy cơ `parseBusinessHoursConfig` coi sunday thiếu start/end là hợp lệ vì `enabled:false`. Nên tái dùng `getDefaultBusinessHoursConfig()`.

- **[LOW] `modules/asm-workload/dto/workload-query.dto.ts` & `analytics/dto/analytics-query.dto.ts` — `from/to`/`days` không kẹp trần khoảng thời gian.**
  `days` lớn → query quét cả bảng. Nên `@Max` cho `days` và giới hạn khoảng `from..to`.

- **[LOW] `monitoring/queue-health.service.ts:90,102` — `failureRate` tính trên `completed+failed` tích lũy toàn lịch sử Bull, không phải cửa sổ gần đây.**
  Counts của Bull là tổng dồn → tỉ lệ lỗi bị "pha loãng", alert có thể không kích hoạt đúng lúc.

- **[LOW] `monitoring/metrics.service.ts` & `queue-health.service.ts` — Chỉ giám sát đúng 1 queue `ai-response`; PRD 3.x đề cập ai-send/escalation/message-buffer.**
  Thiếu coverage giám sát các queue còn lại.

### INFO

- **[INFO] `monitoring/alert.service.ts:107-181` — Alert chỉ gửi `title/message/details`; cần đảm bảo caller KHÔNG nhét PII/secret vào `details`.**
  Bản thân service không leak, nhưng `details` là Record tự do → cần guideline. Hiện caller (queue-health) chỉ truyền metrics số → ổn.

- **[INFO] `modules/analytics/analytics-export.service.ts:45-52` — CSV escape chống formula-injection đã làm tốt (prefix `'`).** Ghi nhận điểm tốt.

- **[INFO] `modules/customers/customers.service.ts` & `departments` — Audit-log đầy đủ cho create/update/delete/assign; multi-tenancy CRUD scope chuẩn.** Ghi nhận điểm tốt.

- **[INFO] `modules/escalations/escalations.service.ts:189-194` (`autoEscalate`) — Idempotent theo `(ticketId, reason, resolvedAt=null)` hợp lý, khớp PRD "auto-escalation theo reason".** Ghi nhận điểm tốt.

---

## Top 3 rủi ro lớn nhất

1. **IDOR cross-tenant trong SLA pause/resume/history** (`sla-pause.service.ts` + controller không truyền orgId) — vi phạm trực tiếp "zero cross-tenant" của PRD; cho phép thao tác/đọc dữ liệu ticket org khác. Phải vá ngay.
2. **Sai đơn vị tính khi trừ pause (wall-clock phút vs business phút)** trong `sla-risk.service.calculateRisk` — làm sai lệch nghiêm trọng breach/risk cho mọi ticket từng pause qua cuối tuần/đêm; lại đúng vùng KHÔNG có test.
3. **Cache business-hours trên singleton không invalidate + hai hệ SLA song song** (`TIER_*` hardcode vs `SlaPolicy` priority) — cấu hình admin không có hiệu lực, kết quả risk stale và lệch thiết kế PRD 4.6.

---

## Câu hỏi mở / cần chủ dự án xác nhận

1. SLA "thật" tính theo **priority + SlaPolicy** (PRD 4.6) hay theo **customer.tier + hằng số hardcode** (code hiện tại)? Cần chọn 1 nguồn duy nhất.
2. `pause` lưu phút wall-clock có chủ đích (mục tiêu pause là dừng đồng hồ thực) hay phải quy về business-minutes? Quyết định này đổi cách vá Finding HIGH #1.
3. Admin dashboard có cần multi-org (super-admin xem chéo) hay cố tình chỉ phục vụ 1 org vận hành nội bộ (`DEFAULT_ORG_ID`)? Nếu multi-org thì cần RBAC + orgId từ request.
4. Department **hard-delete** là chủ đích hay nên đổi soft-delete cho nhất quán + an toàn FK?
5. Cron breach-updater/auto-escalation đã có index hỗ trợ (`status`, `slaRisk,status`, `pendingAt,status`) ở schema chưa? (P8 xác nhận.)
6. RLS ở DB có bật cho bảng `jira_tickets`/`sla_pause` không? Nếu có, một số IDOR ở tầng app có thể được DB chặn — nhưng vẫn nên vá ở app (defense-in-depth).
