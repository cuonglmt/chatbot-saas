# P1 — Auth, Multi-tenancy & Core Infrastructure — Review

> Phạm vi: `apps/api/src/modules/auth/**`, `modules/users/**`, `common/**`, `app.module.ts`, `main.ts`, `modules/health/**`
> Chuẩn đối chiếu: `docs/REVIEW-PRD.md` (mục 3, 4.1, 5, 6). Review READ-ONLY.
> Ngày: 2026-06-18

## Tóm tắt tình trạng

Phần Auth có nền tảng đúng hướng (JWT 2-secret, global `JwtAuthGuard` + `@Public()`, throttle login/register, password select-field whitelist, RBAC qua `@Roles`). Tuy nhiên có **các lỗ hổng nghiêm trọng về multi-tenancy**: cơ chế RLS thực tế **không hoạt động** (set session var trên connection pool dùng chung, Prisma middleware đọc sai key CLS, RLS chỉ bật trên đúng 1 bảng `knowledge_chunks`). Bậc tenant-isolation duy nhất còn hiệu lực là filter `organizationId` ở service layer — nghĩa là PRD mục 3.1 "RLS ở DB + context ở app" và NFR "Zero cross-tenant access" **chưa được bảo đảm**. Ngoài ra: bcrypt cost = 10 (PRD yêu cầu ≥ 12), **refresh token không rotation** (chỉ cấp lại access token, không revoke/store), thiếu `helmet`, middleware tenant tin vào JWT **chưa verify chữ ký** để lấy `org`, và một số sai khác về correctness. RBAC enforcement chỉ 1 tầng thực tế (route guard); service-layer check thưa; DB layer (RLS) coi như không có.

---

## Danh sách findings

### CRITICAL

**[CRITICAL] common/services/prisma.service.ts:38-54 — RLS context không bao giờ được set (sai key + transaction-local).**
Middleware Prisma đọc `this.cls.get('tenantId')`, nhưng `TenantContextMiddleware` chỉ set `'organizationId'`/`'departmentId'` (không bao giờ set `'tenantId'`). Do đó nhánh này luôn no-op. Hơn nữa nó set `app.current_tenant` còn RLS policy thực tế dùng `app.current_organization_id` (migration `...enhance_knowledge_base_for_rag/migration.sql:49`) → key không khớp. Kết quả: RLS không nhận được context từ tầng này.
*Đề xuất:* thống nhất một key (`organizationId`), dùng `set_config('app.current_organization_id', $org, true)` (transaction-local) và đảm bảo chạy trong cùng transaction với truy vấn (Prisma `$transaction` / interactive tx), hoặc bỏ hẳn middleware này nếu không dùng.

**[CRITICAL] common/middleware/tenant-context.middleware.ts:68-84 — `SET app.current_organization_id` trên connection pool dùng chung → context rò rỉ / không xác định giữa các tenant.**
`$executeRawUnsafe("SET app.current_organization_id = ...")` đặt biến **session-level** trên một connection lấy từ pool. Query nghiệp vụ sau đó (qua Prisma) có thể chạy trên một connection KHÁC trong pool → hoặc không có context (RLS chặn nhầm), hoặc kế thừa context của request trước đó còn sót (rò rỉ cross-tenant). `RESET` trong `res.on('finish')` cũng có thể trúng connection khác. Đây là vi phạm trực tiếp NFR "Zero cross-tenant access" (mục 5) và nguyên tắc 3.1.
*Đề xuất:* không set session var rời rạc trên pool. Dùng transaction-local `set_config(..., true)` trong cùng transaction với query, hoặc một connection riêng per-request (Prisma không hỗ trợ tự nhiên). Cân nhắc dựa hoàn toàn vào filter `organizationId` ở app layer + RLS transaction-scoped, và viết test cross-tenant.

**[CRITICAL] prisma migrations — RLS chỉ được bật trên bảng `knowledge_chunks`; các bảng tenant khác (`users`, `organizations`, `jira_tickets`, conversations, ...) KHÔNG có RLS.**
`ENABLE ROW LEVEL SECURITY` + `CREATE POLICY` chỉ xuất hiện trong `prisma/migrations/20260513170000_enhance_knowledge_base_for_rag/migration.sql:44-61`. PRD 3.1/4.1 yêu cầu RLS như defense-in-depth cho mọi bảng tenant-scoped. Comment "defense-in-depth" ở middleware là sai sự thật.
*Đề xuất:* bật RLS + policy `organization_id = current_setting('app.current_organization_id', true)::uuid` cho mọi bảng có `organizationId`, hoặc cập nhật PRD/tài liệu để phản ánh rằng isolation chỉ ở app layer (và tăng cường test). (Chi tiết thuộc P8 nhưng ảnh hưởng trực tiếp tiêu chí P1.)

**[CRITICAL] modules/auth/auth.service.ts:105-126 + auth.controller.ts:29-36 — Refresh token KHÔNG rotation, không revoke, không lưu trữ.**
PRD 4.1 yêu cầu "refresh-token rotation an toàn". Hiện `refresh` chỉ verify refresh-JWT rồi cấp access token mới; refresh token cũ vẫn dùng được tới khi hết hạn 7 ngày, không có jti/whitelist/blacklist, không cấp refresh token mới. Refresh token bị lộ = chiếm quyền 7 ngày, không cách thu hồi (kể cả đổi mật khẩu). Không có cơ chế logout/invalidations.
*Đề xuất:* lưu refresh token (hash) theo `jti` trong DB; mỗi lần refresh cấp cặp token mới và vô hiệu jti cũ (rotation + reuse-detection); thu hồi tất cả khi đổi mật khẩu/đăng xuất.

### HIGH

**[HIGH] common/middleware/tenant-context.middleware.ts:96-146 — Lấy `organizationId` bằng cách decode JWT KHÔNG verify chữ ký.**
`decodeJwt()` chỉ base64-decode payload, không kiểm chữ ký/hết hạn. Vì `organizationId` này được dùng để set RLS var (và lưu vào `req.organizationId` mà các decorator `@CurrentOrganization` đọc), kẻ tấn công có thể tự chế JWT (không cần ký đúng) đặt `org` tùy ý. Dù `JwtStrategy` verify riêng và ghi đè `req.user`, middleware chạy TRƯỚC guard và `@CurrentOrganization` đọc `req.organizationId` (do middleware set từ token chưa verify) chứ không phải `req.user.organizationId`.
*Đề xuất:* không tự decode JWT ở middleware; lấy org từ `req.user` sau khi guard verify (đổi thứ tự, hoặc dùng interceptor sau guard). Nếu phải decode sớm, dùng `JwtService.verify` với secret.

**[HIGH] common/middleware/tenant-context.middleware.ts:116-127 — Org/Dept cho phép override qua header `x-organization-id` / query `organization_id` cho mọi request có Authorization.**
Thứ tự ưu tiên đặt JWT trước nên với user đã login org sẽ lấy từ token; nhưng đường dẫn header/query vẫn mở cho các request không có user (hoặc nếu JWT decode fail), và `@CurrentOrganization` tin tưởng giá trị này. Kết hợp với việc filter org ở service layer dựa trên `@CurrentOrganization`, đây là bề mặt IDOR/cross-tenant nếu một endpoint nào đó không qua JwtStrategy.
*Đề xuất:* chỉ chấp nhận org từ header/query trên các route webhook/service-to-service được khai báo tường minh (và có API-key/HMAC), không áp dụng đại trà.

**[HIGH] modules/auth/auth.service.ts:27 + modules/users/user-password.service.ts:7 — bcrypt cost = 10, dưới yêu cầu PRD (≥ 12).**
`bcrypt.hash(dto.password, 10)` và `SALT_ROUNDS = 10`. PRD 4.1 yêu cầu cost ≥ 12.
*Đề xuất:* đặt `BCRYPT_COST` qua env, mặc định 12; thống nhất 1 chỗ (UserPasswordService) cho cả register.

**[HIGH] main.ts — Thiếu `helmet` (security headers).**
Không có `app.use(helmet(...))`. PRD mục 5 (Bảo mật) + rubric 6.2 (CORS/headers). App còn serve SPA + Swagger ở prod nên thiếu CSP/HSTS/X-Frame-Options.
*Đề xuất:* thêm `helmet` với cấu hình CSP phù hợp; cân nhắc tắt Swagger ở prod.

**[HIGH] app.module.ts:94-104 — `RolesGuard` KHÔNG được đăng ký global; chỉ controllers tự `@UseGuards(RolesGuard)` mới có RBAC.**
Chỉ `JwtAuthGuard` và `ThrottlerGuard` ở `APP_GUARD`. `UsersController` tự thêm `RolesGuard`, nhưng bất kỳ controller nào quên `@UseGuards(RolesGuard)` thì `@Roles(...)` trở thành vô tác dụng (chỉ là metadata, không ai enforce) → user `viewer` có thể gọi endpoint gắn `@Roles('admin')`. PRD 4.1 yêu cầu "Enforcement nhiều tầng: route guard". Đây là rủi ro lan ra toàn bộ codebase.
*Đề xuất:* đăng ký `RolesGuard` ở `APP_GUARD` (chạy sau JwtAuthGuard) để `@Roles` được enforce toàn cục; rà soát các controller khác.

### MEDIUM

**[MEDIUM] modules/users/users.controller.ts:83-92 + users.service.ts:130-131 — `agent` được phép gọi `PATCH /users/:id`; chỉ chặn đổi `role`.**
Route `update` cho `@Roles('admin','agent')`. Trong service, `agent` sửa user khác bị chặn bởi `userId !== currentUserId && role !== 'admin'` (tốt), nhưng `agent` vẫn có thể sửa chính mình qua route admin-style và DTO cho phép `departmentId` → agent tự đổi phòng ban của mình (vượt quyền tổ chức). Ngữ nghĩa quyền chưa rõ ràng giữa `PATCH me` và `PATCH :id`.
*Đề xuất:* tách rõ self-service (chỉ fullName) khỏi admin update; hạn chế field agent được tự sửa.

**[MEDIUM] modules/users/users.service.ts:140-143 — `update` dùng `data: dto` trực tiếp.**
Hiện `UpdateUserDto` không chứa `organizationId`/`password` nên chưa mass-assign nguy hiểm, nhưng truyền nguyên DTO vào `data` là pattern rủi ro: thêm field vào DTO sau này có thể vô tình cập nhật cột nhạy cảm. `where: { id: userId }` cũng không kèm `organizationId` (đã được `findUserOrFail` kiểm trước, nhưng update không atomic).
*Đề xuất:* map tường minh các field cho phép; thêm `organizationId` vào `where` của update để phòng race.

**[MEDIUM] modules/auth/auth.service.ts:154-156 + register — `generateSlug` có thể tạo slug trùng/rỗng; không kiểm unique.**
`name.toLowerCase().replace(...)` với tên toàn ký tự đặc biệt → slug rỗng; hai org cùng tên → slug trùng (nếu cột `slug` unique sẽ ném lỗi DB thô, không bắt được, trả 500).
*Đề xuất:* đảm bảo unique (append random/nanoid), fallback khi rỗng, bắt lỗi P2002.

**[MEDIUM] common/guards/api-key.guard.ts:14-20 — Fallback "allow in development khi chưa cấu hình key".**
Nếu `METRICS_API_KEY` rỗng và `NODE_ENV=development` thì cho qua. Rủi ro nếu env bị lệch (NODE_ENV không set ở staging → coi như không phải development → ném lỗi, OK; nhưng nếu vô tình set development ở môi trường mở cổng thì lộ metrics). So sánh `apiKey !== validApiKey` không timing-safe.
*Đề xuất:* fail-closed mặc định (bắt buộc key ở mọi môi trường), dùng `crypto.timingSafeEqual`.

**[MEDIUM] modules/auth/auth.service.ts:114-123 + generateTokens — Refresh endpoint cấp access token KHÔNG đồng bộ với generateTokens; lặp code.**
`refreshToken()` tự build payload (không gồm `dept` đúng nguồn) thay vì tái dùng logic. Nguy cơ payload drift (ví dụ thiếu field, role cũ vì lấy từ DB nhưng dept lấy thẳng `user.departmentId` không qua mapping).
*Đề xuất:* gom về một hàm `signAccessToken(user)`.

**[MEDIUM] common/middleware/tenant-context.middleware.ts:30-43 — Validate org tồn tại = 1 query DB MỖI request (kể cả route đã có JwtStrategy cũng validate org).**
`JwtStrategy.validate` đã query user+organization mỗi request; middleware lại query organization lần nữa → 2 round-trip DB/req cho route auth, ảnh hưởng NFR p95 < 200ms.
*Đề xuất:* bỏ kiểm tra trùng lặp (đã có ở strategy), hoặc cache org-active ngắn hạn.

### LOW

**[LOW] main.ts:86-89 — SPA fallback `res.sendFile` cho mọi path không bắt đầu `/api/` chạy sau khi static + không xử lý lỗi.**
Nếu `index.html` thiếu sẽ ném lỗi không bắt; cũng phục vụ HTML cho path lạ. Minor.

**[LOW] modules/health/health.controller.ts — `GET /health/detail` là `@Public()` và lộ uptime + DB latency.**
Thông tin ít nhạy cảm nhưng nên cân nhắc gắn API-key hoặc giới hạn nội bộ. INFO/LOW.

**[LOW] modules/auth/auth.controller.ts:21-27 — Login throttle 5/60s theo IP; không có lockout theo tài khoản.**
Đủ cơ bản nhưng không chống credential-stuffing phân tán.
*Đề xuất:* thêm đếm thất bại theo email + backoff.

**[LOW] modules/users/dto/update-user.dto.ts:14-16 / create-user.dto.ts:15 — Role validate bằng `@IsEnum(['admin','agent','viewer'])` (mảng literal) thay vì enum thật.**
Hoạt động nhưng dễ lệch với enum DB. Dùng TS enum/const tập trung.

**[LOW] common/services/prisma.service.ts:20-30 — Log `e.query` cho slow query có thể chứa giá trị.**
Prisma event query log có thể in tham số/giá trị → rủi ro lộ dữ liệu nhạy cảm trong log (PRD mục 5: không log dữ liệu nhạy cảm). Cân nhắc chỉ log thời lượng + tên thao tác.

### INFO

**[INFO] Audit log coverage:** chỉ user/role/password/department/KB/jira/customer/escalation có action enum (`audit-log.service.ts:7-30`). Login/logout/refresh, thay đổi org settings không được audit. PRD 4.1 "audit log mọi thao tác thay đổi dữ liệu" — phần auth events còn thiếu.

**[INFO] Không có test nào cho phần auth/tenant trong phạm vi P1** (không thấy *.spec.ts trong scope). PRD NFR coverage ≥ 80% service layer. Thiếu test cross-tenant isolation, RBAC, refresh — chính là các vùng rủi ro cao nhất.

**[INFO] `@CurrentUser` (current-user.decorator.ts) đọc `req.user` do passport set — đúng.** Nhưng `@CurrentOrganization` (tenant.decorator.ts) đọc `req.organizationId` do middleware set từ JWT chưa verify (xem HIGH ở trên) — hai nguồn org khác nhau (`req.user.organizationId` vs `req.organizationId`) nên dùng nhất quán một nguồn đã verify.

---

## Top 3 rủi ro lớn nhất

1. **Multi-tenant isolation thực chất chỉ dựa vào filter `organizationId` ở app layer** — RLS không chạy (sai key CLS + session var trên connection pool dùng chung + chỉ bật trên 1 bảng). Một endpoint quên filter org = rò rỉ cross-tenant, vi phạm NFR "Zero cross-tenant access". (3 finding CRITICAL về RLS).
2. **Refresh token không rotation/không revoke** — token lộ = chiếm quyền 7 ngày, không thu hồi được kể cả khi đổi mật khẩu.
3. **RBAC chỉ enforce khi controller tự gắn `RolesGuard`** (`RolesGuard` không global) — bất kỳ controller nào quên là `@Roles` vô hiệu → leo thang đặc quyền; cộng với middleware tin JWT chưa verify để xác định org.

---

## Câu hỏi mở / cần chủ dự án xác nhận

1. Multi-tenancy: hệ thống định dựa vào **RLS ở DB** (như PRD 3.1) hay **chỉ app-layer filter**? Nếu RLS là yêu cầu thật thì cần làm lại cơ chế set context (transaction-scoped) và bật RLS toàn bộ bảng tenant — đây là việc lớn (giao thoa P8).
2. Refresh token: có chấp nhận stateless không-rotation hiện tại như "đủ cho Phase A", hay cần triển khai rotation + revoke ngay? Có cần endpoint logout?
3. Middleware tenant có nên giữ đường lấy org từ header/query cho service-to-service không? Nếu có, route nào được phép và bảo vệ bằng gì (API key/HMAC)?
4. bcrypt cost 10 hiện tại: nâng 12 có ảnh hưởng dữ liệu cũ không (hash cũ vẫn verify được, chỉ re-hash khi đổi mật khẩu) — xác nhận kế hoạch migrate.
5. Có cần helmet + tắt Swagger ở production không (hiện luôn bật)?
