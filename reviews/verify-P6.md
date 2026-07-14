# Verify P6 — SLA Risk / SLA Policies / Analytics / Admin Dashboard / Departments

Kiểm chứng từng bug đối chiếu CODE THẬT (file:line). Không sửa code.

## Bảng kết quả

| Bug | Mức | Verdict | Bằng chứng (file:line) | Ghi chú |
|-----|-----|---------|------------------------|---------|
| BUG-P6-01 | CRITICAL | **CONFIRMED** | `sla-pause.service.ts:15` `findUnique({ where:{ id } })`; :44 `findUnique({where:{id}})`; :91 `findMany({where:{ticketId}})`; `sla-risk.controller.ts:45-66` không có `@CurrentOrganization` | Pause/Resume/History chỉ theo `ticketId`, không scope `organizationId`. Controller `pauseTicket/resumeTicket/getPauseHistory` không truyền orgId → IDOR cross-tenant. |
| BUG-P6-02 | CRITICAL | **CONFIRMED** | `sla-policies.service.ts:172` `findUnique({ where:{ id: policyId } })` | `getTargets()` không nhận/không scope `organizationId`. Khác hẳn các method khác trong file dùng `findFirst({id,organizationId})` (vd :19, :88). Leak config SLA cross-tenant nếu biết policyId. |
| BUG-P6-03 | CRITICAL | **CONFIRMED** | `sla-risk.service.ts:44` `private businessHoursCache = new Map(...)`; :48-50 `setBusinessHoursCache`; :219 `if (this.businessHoursCache.has(orgId)) return ...`; `sla-breach-updater.service.ts:60` set cache | Map trên singleton, KHÔNG TTL, KHÔNG invalidate khi update/setDefault policy (`sla-policies.service.ts` update/setDefault không gọi clear cache). `loadBusinessHours` cache vĩnh viễn lần đầu. Admin sửa businessHours không hiệu lực tới restart. |
| BUG-P6-04 | HIGH | **CONFIRMED** | `sla-pause.service.ts:67-68` `pausedMs = now - pausedAt; pausedMinutes = round(pausedMs/60000)` (WALL-CLOCK); :79 `totalPausedMinutes: { increment: pausedMinutes }`. `sla-risk.service.ts:65` `pausedMinutes = totalPausedMinutes`; :72-73 `calculateBusinessMinutes(...) - pausedMinutes` (BUSINESS); :74 `calculateBreachAt(timeRaised, rtMinutes + pausedMinutes, ...)` | SAI ĐƠN VỊ xác nhận: resume lưu wall-clock minutes; calculateRisk trừ trực tiếp vào business-minutes (nhánh businessHours) và cộng vào target business-minutes. Pause qua cuối tuần (48h wall) → trừ ~2880 phút business → breach/risk sai lớn. Nhánh 24/7 (:77-79) thì đúng đơn vị (cũng wall-clock) — lỗi chỉ ở nhánh business-hours, nhưng đó là nhánh mặc định/chính. |
| BUG-P6-05 | HIGH | **CONFIRMED** | `sla-risk.service.ts:29-41` `TIER_RT_MINUTES`/`TIER_FRT_MINUTES` hardcode; :58 `rtMinutes = TIER_RT_MINUTES[tier]`; tier = `customer.tier` (controller `getCountdowns`→:123, breach-updater :69). `getTargets` (priority-based SlaPolicy) **không có caller nào** trong path SLA-risk (grep: chỉ định nghĩa tại sla-policies:168, 0 lời gọi) | Hai hệ SLA song song: SlaPolicy theo priority (admin cấu hình, PRD 4.6) vs hardcode theo customer.tier (thực dùng để tính breach). Cấu hình admin vô hiệu với risk engine. |
| BUG-P6-06 | HIGH | **CONFIRMED** | `sla-breach-updater.service.ts:52-60` vòng `for (const ticket of tickets)` gọi `slaPolicy.findFirst` cho mỗi org mới | N+1 trong batch. Có guard `if (!businessHoursMap.has(orgId))` nên chỉ 1 query/org/batch — không phải mỗi ticket, nhưng vẫn không gom thành một `findMany({organizationId:{in},isDefault:true})`. Mức N+1 = số org distinct mỗi batch, lặp lại qua các batch. Vẫn đúng là N+1 nhưng nhẹ hơn mô tả "từng org trong vòng lặp". |
| BUG-P6-07 | HIGH | **ADJUSTED** | `sla-breach-updater.service.ts:40-41` query `jiraTicket.findMany({ where:{ status:{ notIn:['done','closed'] } } })` GLOBAL (không orgId), cursor pagination theo `id asc`. Schema: `jira_tickets` có `@@index([status])` (:893) và `@@index([organizationId])` nhưng KHÔNG có composite `(status)` riêng phục vụ cursor; KHÔNG có index trên escalations `none` ở đây | Mô tả nhắc `escalations:{none}` thuộc `auto-escalation.service.ts` — không nằm trong file breach-updater (file này không có điều kiện escalations). Có index `status` đơn nên không hẳn full seq-scan, nhưng cursor toàn-org + `notIn` + thiếu composite `(status, id)` vẫn rủi ro hiệu năng. Phần escalations cần kiểm tại auto-escalation.service.ts (ngoài phạm vi file đã đọc). → ADJUSTED. |
| BUG-P6-08 | HIGH | **CONFIRMED** | `dashboard-metrics.service.ts:22` `orgId = organizationId \|\| configService.get('DEFAULT_ORG_ID')`; :154 `getSyncStatus` dùng `DEFAULT_ORG_ID`; `dashboard.controller.ts:33` `getMetrics()` gọi service KHÔNG truyền org; :51,:70,:166 đều `configService.get('DEFAULT_ORG_ID')` | Admin dashboard hardcode DEFAULT_ORG_ID, không lấy org từ JWT/caller. Controller `getMetrics` không nhận query/orgId. Chỉ thấy 1 org, không isolation theo người gọi, không RBAC super-admin. |
| BUG-P6-09 | HIGH | **CONFIRMED** | `admin-auth.guard.ts:18-20` `isDev = NODE_ENV==='development'; if(!validApiKey && isDev) return true;` (FAIL-OPEN); :27 `apiKey !== validApiKey` (không timing-safe). `api-key.guard.ts:14-20` `if(!validApiKey){ if(!isDev) throw; return true }` (FAIL-OPEN dev); :23 `apiKey !== validApiKey` | Cả hai guard fail-open khi chưa cấu hình key ở dev + so sánh `!==` không `timingSafeEqual`. Đúng như báo cáo. |
| BUG-P6-14 | MEDIUM | **CONFIRMED** | `analytics-sla.service.ts:60-69` `slaTracking.findMany` không `take`, rồi :76-77 `median(...)` ở app; `analytics-tickets.service.ts:115-118` `jiraTicket.findMany` không `take`, :128-134 median ở app | Kéo toàn bộ rows tính median/avg ở app, không cap `take`, không dùng `percentile_cont`. Xác nhận. |
| BUG-P6-15 | MEDIUM | **CONFIRMED** | `analytics-ai.service.ts:101-114` `getKbUsage` `LEFT JOIN knowledge_base k ON k.id=q.kb_id` — WHERE chỉ `q.organization_id = orgId`, KHÔNG `AND k.organization_id`. `analytics-sla.service.ts:230-256` JOIN `customers c JOIN jira_tickets t` có scope `c.organization_id` (đúng cho cả 2 vì lọc qua c). `analytics-tickets.service.ts:144-170` `getRecurringTickets` chỉ 1 bảng `jira_tickets` (không JOIN tenant khác) | Lỗ hổng thực sự ở `getKbUsage`: JOIN knowledge_base không kiểm org → title bài KB của org khác có thể lộ (LEFT JOIN, low-risk nhưng đúng). Hai chỗ kia: SLA heatmap/by-customer scope qua bảng chính ổn; recurring-tickets không JOIN. → CONFIRMED nhưng chủ yếu là getKbUsage. |
| BUG-P6-18 | MEDIUM | **CONFIRMED** | `departments.service.ts:232-234` `prisma.department.delete({ where:{ id } })` (HARD delete). Đối chiếu `customers.service.ts:208-211` `customer.update({ data:{ isActive:false } })` (SOFT delete) | Department HARD delete, không đồng nhất với customer soft-delete; rủi ro vỡ FK/mất audit. Lưu ý: delete chỉ truyền `{id}` ở `where` (không kèm organizationId) nhưng đã `findFirst({id,organizationId})` trước đó nên không phải IDOR. |

## Ghi chú đặc biệt — BUG-P6-04 (đơn vị phút)

Đọc kỹ cả hai đầu:
- `sla-pause.resume()` (`sla-pause.service.ts:66-79`): `pausedMs = now - activePause.pausedAt`, `pausedMinutes = round(pausedMs/60000)` → **WALL-CLOCK minutes**, increment vào `totalPausedMinutes`.
- `sla-risk.calculateRisk()` (`sla-risk.service.ts:65-79`):
  - Nhánh business-hours (:70-74): `elapsedBusinessMinutes = calculateBusinessMinutes(...) - pausedMinutes` và `calculateBreachAt(timeRaised, rtMinutes + pausedMinutes, ...)` → trộn wall-clock với business-minutes. **SAI**.
  - Nhánh 24/7 (:75-79): cả elapsed lẫn pause đều wall-clock → đơn vị nhất quán, **đúng**.

Kết luận: lỗi đơn vị có thật, nằm ở nhánh business-hours (nhánh mặc định khi org có cấu hình giờ làm việc). CONFIRMED.

## Tóm tắt CRITICAL/HIGH

- BUG-P6-01: CONFIRMED — pause/resume/history không scope organizationId, controller không truyền orgId → IDOR.
- BUG-P6-02: CONFIRMED — `getTargets` `findUnique({id})` không scope org.
- BUG-P6-03: CONFIRMED — businessHoursCache Map singleton, không TTL/không invalidate khi update policy.
- BUG-P6-04: CONFIRMED — resume lưu wall-clock minutes, calculateRisk trừ vào business-minutes (nhánh business-hours).
- BUG-P6-05: CONFIRMED — dùng TIER_*_MINUTES hardcode theo customer.tier; `getTargets`/SlaPolicy theo priority không có caller.
- BUG-P6-06: CONFIRMED (nhẹ hơn mô tả) — N+1 = số org distinct/batch (có guard has()), không gom findMany in.
- BUG-P6-07: ADJUSTED — breach-updater query global + thiếu composite `(status,id)`; phần `escalations:{none}` thuộc auto-escalation.service.ts (chưa đọc trong phạm vi này); có index `status` đơn nên không hẳn full scan.
- BUG-P6-08: CONFIRMED — dashboard hardcode DEFAULT_ORG_ID, controller không nhận org từ caller.
- BUG-P6-09: CONFIRMED — cả hai guard fail-open ở dev + `!==` không timing-safe.
