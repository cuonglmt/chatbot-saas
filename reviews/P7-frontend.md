# P7 — Frontend (`apps/web`) — Review Report

> Chuẩn áp dụng: `docs/REVIEW-PRD.md` mục 4.7 (Frontend), 5 (NFR), 6 (rubric).
> Phạm vi: `apps/web/src/lib/**`, `routes/**`, `components/**` (bỏ `components/ui/**`), `router.tsx`, `main.tsx`. Không review `routeTree.gen.ts`.
> Review READ-ONLY — không sửa code.

## Tóm tắt tình trạng

Frontend được xây dựng đúng stack yêu cầu (React + Vite + TanStack Router file-based + TanStack Query + shadcn/ui). Lớp API client (`lib/api-client.ts`) đã gắn JWT Bearer, có cơ chế refresh-token single-flight + retry 401 một lần, và `auth-context` bootstrap user từ token. Hầu hết trang dùng TanStack Query với loading/empty state cơ bản. Mock layer (`mock-api`) được gate qua cờ env `VITE_MOCK_API`, không lẫn vào luồng thật mặc định; `mock-ops.ts` là **dead code** (không import ở đâu).

Tuy nhiên có một số rủi ro đáng kể: **lưu cả access + refresh token trong `localStorage`** (XSS token theft), **không có route guard theo role** (RBAC chỉ ẩn UI, `unauthorized` route mồ côi), **rò rỉ token vào server log qua query string khi `VITE_API_URL` không set + dùng fallback origin** (thực ra không — token ở header, OK; nhưng có vấn đề khác về CSRF/credentials), **credential hardcode mặc định trong form login** (`admin@slg.io` / `Admin123!`), và **lan tràn `as any` / kiểu lỏng** ở nhiều trang analytics/ops khiến mất type-safety so với DTO backend.

## Findings

### Security

- **[HIGH] `lib/api-client.ts:7-21` — Token (access + refresh) lưu trong `localStorage`.**
  Refresh token sống ~7 ngày được lưu `localStorage`, đọc được bởi mọi script trên origin → bất kỳ lỗ hổng XSS nào (kể cả từ dependency) đều lấy được refresh token và chiếm phiên dài hạn. PRD mục 5 yêu cầu "không log dữ liệu nhạy cảm" và auth an toàn.
  *Đề xuất:* để refresh token trong cookie `HttpOnly; Secure; SameSite=Strict` do backend set (cần phối hợp P1); access token có thể giữ in-memory + silent refresh. Tối thiểu: document chấp nhận rủi ro và rút ngắn TTL refresh.

- **[HIGH] Không có route guard theo role (RBAC) — `routes/_authenticated.tsx:20-33`, `routes/unauthorized.tsx`.**
  `_authenticated` chỉ chặn theo "đã đăng nhập hay chưa" (`if (!user) Navigate to="/login"`). Không có `beforeLoad`/guard kiểm tra `role`. Các trang quản trị (users, departments, sla, triggers, scheduler, sync...) chỉ **ẩn nút** bằng `isAdmin` (vd `users.tsx:64,123,210`), `viewer`/`agent` vẫn render được toàn bộ trang và gọi API mutation (backend phải là tuyến phòng thủ cuối). Route `/unauthorized` tồn tại nhưng **không nơi nào điều hướng tới** (mồ côi) → cho thấy guard role bị bỏ dở.
  *Đề xuất:* thêm `beforeLoad` ở `_authenticated` hoặc các route con nhạy cảm để redirect `viewer`/`agent` sang `/unauthorized`; hoặc tạo layout route `_authenticated/_admin`. Xác nhận đây là phòng thủ chiều sâu, không thay backend guard.

- **[MEDIUM] `routes/login.tsx:19-20` — Hardcode credential mẫu trong state mặc định.**
  `useState("admin@slg.io")` / `useState("Admin123!")`. Tiện cho dev nhưng lộ tài khoản/định dạng mật khẩu thật của tổ chức và auto-fill vào form prod.
  *Đề xuất:* đổi default về chuỗi rỗng; nếu cần tiện dev thì gate qua `import.meta.env.DEV`.

- **[MEDIUM] `lib/auth-context.tsx:23-39` — `VITE_DEV_AUTO_LOGIN` bơm `MOCK_USER` admin vào context.**
  Nếu biến này bị set nhầm khi build prod, app sẽ "đăng nhập" giả một admin (không có token thật) — mọi call API sẽ 401 nhưng UI vẫn render như admin, gây nhầm lẫn và lộ cấu trúc trang quản trị.
  *Đề xuất:* gate thêm bằng `import.meta.env.DEV` để không thể bật ở prod build; hoặc cảnh báo rõ trong tài liệu deploy.

- **[LOW] `lib/api.ts:299-315` `downloadCsv` & `api-client.ts:48` refresh — không xử lý 401 nhất quán.**
  `downloadCsv` gọi `fetch` thủ công với token nhưng **không retry qua `tryRefresh`**; nếu access token hết hạn giữa phiên, export sẽ fail im lặng (`throw new Error(Export failed: 401)`) thay vì refresh + thử lại như `apiRequest`.
  *Đề xuất:* dùng chung helper fetch có refresh, hoặc gọi refresh trước khi tải.

- **[INFO] `components/ui/chart.tsx:73` — `dangerouslySetInnerHTML`.**
  Là primitive shadcn chèn CSS (color vars) — nội dung không phải user input, không phải XSS sink. Không cần sửa, chỉ ghi nhận.

### Correctness / Bugs

- **[MEDIUM] `lib/api-client.ts:39-66` — Race trên `refreshPromise` reset bằng `setTimeout(...,0)`.**
  Single-flight đúng cho các caller đồng thời, nhưng việc reset `refreshPromise = null` trong `finally` qua `setTimeout(0)` có thể khiến một request 401 đến **ngay sau** khi refresh fail (token cleared) nhưng trước khi timeout chạy lại dùng lại promise đã resolve `null` — không nghiêm trọng vì kết quả vẫn là `null`, nhưng nếu refresh **thành công**, các request mới trong cùng macrotask sẽ tái dùng promise đã hoàn thành (OK). Edge case: nếu refresh thành công nhưng `tokenStore.set` chưa kịp, request retry ở dòng 106 dùng `newToken` trực tiếp nên OK. Rủi ro thấp nhưng cơ chế dựa vào timing tinh tế.
  *Đề xuất:* reset `refreshPromise = null` ngay trong `finally` (không cần `setTimeout`) — các caller đã `await` cùng một promise nên không mất single-flight; đơn giản & ít phụ thuộc timing hơn.

- **[MEDIUM] `lib/api-client.ts:103-110` — Sau khi refresh fail và `tokenStore.clear()`, không điều hướng về login.**
  `apiRequest` chỉ clear token rồi tiếp tục ném `ApiException(401)`. Không có cơ chế global đẩy user về `/login` hay reset `AuthProvider.user`; user vẫn thấy UI authenticated cho tới lần navigate kế tiếp. UX/bảo mật chưa nhất quán.
  *Đề xuất:* phát một event hoặc inject callback "onUnauthorized" để `auth-context` set `user=null` + redirect.

- **[LOW] `routes/index.tsx:18` — Trang chủ redirect `/users` thay vì `/dashboard`.**
  Người đăng nhập vào `/` được đưa tới `/users` (trang admin), trong khi login/register lại điều hướng `/dashboard` (login) và `/users` (register) — không nhất quán; `viewer` rơi thẳng vào trang quản trị user.
  *Đề xuất:* thống nhất landing = `/dashboard`.

- **[LOW] `routes/_authenticated/sync.tsx:135-136` — Truy cập `.completedAt`/`.startedAt` qua `as any` không guard.**
  `historyData.lastSuccessfulSync` được narrow bằng `typeof === "string"`, nhánh else ép `as any` rồi đọc field; nếu shape backend đổi sẽ ra `undefined` truyền vào `formatRelative` → NaN/"just now" sai. Không crash nhưng dữ liệu sai.

- **[INFO] `routes/_authenticated/workload.tsx:16-23` — `queryKey: ["workload-balance"]` không phụ thuộc `days`.**
  Balance không dùng `days` nên đúng; nhưng `slaPerformance` truyền `from` không có trong kiểu query (`Record<string,string|undefined>` chấp nhận) — chỉ ghi nhận.

### Multi-tenancy

- **[INFO] Không phát hiện vấn đề tenant-leak phía FE.**
  FE không tự lọc `organizationId` (đúng — tenant scoping là việc backend qua JWT context, PRD 4.1). Token gắn ở header, mọi query phụ thuộc backend scope. Không có endpoint nào FE truyền `organizationId` thủ công gây bypass. Đây là rủi ro của backend (P1), không phải P7.

### Alignment với PRD (mục 4.7)

- **[MEDIUM] Mock layer còn lẫn trong file luồng thật & `mock-ops.ts` là dead code.**
  `lib/api.ts` import `mockApi`/`isMockMode` và phân nhánh trong **mọi** hàm auth/users (`api.ts:32,51,72,77...`). Gate đúng bằng `VITE_MOCK_API==="true"` (mặc định off → đi API thật), nên không lẫn vào prod **nếu** env không bật. Tuy nhiên: (a) `lib/mock-ops.ts` (635 dòng dữ liệu giả conversations/tickets/SLA/Jira config kèm email `admin@aether.io`, key `OPS`) **không được import ở đâu** → dead code nên xoá; (b) chỉ domain users/auth có mock, các domain khác không → nếu bật `VITE_MOCK_API` app sẽ vỡ một phần (gây hiểu nhầm).
  *Đề xuất:* xoá `mock-ops.ts`; tài liệu hoá rõ `VITE_MOCK_API` chỉ cover auth/users; đảm bảo build prod set `VITE_MOCK_API` không = true.

- **[MEDIUM] Type-safety lỏng so với DTO backend — `as any` / `Record<string, unknown>` lan rộng.**
  Nhiều API trả `Record<string, unknown>`/`Array<Record<string, unknown>>` (toàn bộ `analyticsApi`, `customersApi`, `escalationsApi`, `asmWorkloadApi` trong `lib/api.ts:213-327`) rồi các trang ép `as any`: `escalations.tsx:43-44,85`, `customers.tsx:64-73,167`, `workload.tsx:26-27,62,100`, `sync.tsx:79-87,135-136,165`, `dashboard.tsx:58-60`, `flow-test.tsx:67`. Mất hoàn toàn lợi ích type so với DTO; dễ sai field (vd `conversationsSync ?? conversationsFetched` ở `sync.tsx:79` cho thấy FE không chắc tên field BE). PRD 4.7 tiêu chí "type-safe với API".
  *Đề xuất:* định nghĩa interface cho các response analytics/customers/escalations/workload trong `api-types.ts`, bỏ `as any`.

- **[LOW] `routes/__root.tsx` / `router.tsx:8-13` — Không cấu hình `QueryClient` defaultOptions.**
  Không set `retry`, `staleTime`, hay `throwOnError`. Mặc định TanStack Query retry 3 lần kể cả lỗi 4xx (vd 403) → trễ hiển thị lỗi và thêm tải backend; các trang lại không đọc `isError` (chỉ `isLoading`) nên lỗi hiện ra dưới dạng trang "trống" thay vì thông báo lỗi.
  *Đề xuất:* set `defaultOptions: { queries: { retry: (c,e)=> !is4xx(e), staleTime: 30_000 } }` và hiển thị `isError` ở các trang chính.

### Loading / Error / Empty state

- **[MEDIUM] Phần lớn trang chỉ xử lý `isLoading` + empty, thiếu nhánh `isError`.**
  Vd `dashboard.tsx` (các `useQuery` không lấy `isError`/`error`, render với data `undefined`), `workload.tsx`, `customers.tsx`, `escalations.tsx`. Khi backend 500/timeout, UI hiện số 0 / bảng rỗng — gây hiểu nhầm "không có dữ liệu" thay vì "lỗi". Trang chi tiết (`conversations.$id`, `playground`, `flow-test`) có xử lý lỗi tốt hơn (try/catch + thông báo).
  *Đề xuất:* chuẩn hoá một `<QueryState>` wrapper hiển thị loading/error/empty; hoặc dùng `errorComponent` của route + `throwOnError`.

### A11y cơ bản

- **[LOW] `routes/register.tsx:105-111` — Nút toggle hiện/ẩn mật khẩu thiếu `aria-label`.**
  Trang login (`login.tsx:85`) có `aria-label`, nhưng register thì không → screen reader đọc nút trống.
  *Đề xuất:* thêm `aria-label={show ? "Hide password" : "Show password"}`.

- **[LOW] `routes/_authenticated/playground.tsx:278-313` & nhiều bảng — Click handler trên `<div>` không có vai trò bàn phím.**
  Item lịch sử chat dùng `onClick` trên `<div>` (không `role`/`tabIndex`/`onKeyDown`) → không thao tác được bằng bàn phím. Tương tự một số hàng bảng.
  *Đề xuất:* dùng `<button>` hoặc thêm `role="button" tabIndex={0}` + `onKeyDown`.

- **[INFO] Thanh strength password (`register.tsx:114-127`) thuần thị giác, không có text/aria.** Nên thêm `aria-label` mô tả mức độ.

### Maintainability / Reuse

- **[LOW] Trùng lặp helper `initials()` / `formatRelative()` / spinner loading.**
  `initials` lặp ở `_authenticated.tsx:35`, `users.tsx:53`, `conversations.$id.tsx:86`; spinner loading copy nhiều nơi; `formatRelative` (mock-ops) vs `formatTime` (conversations) trùng mục đích.
  *Đề xuất:* gom vào `lib/utils.ts`.

- **[LOW] `lib/api.ts` — query luôn ép `as Record<string, string|number|undefined>` lặp lại ~20 lần.** Có thể bọc một helper `q()`.

- **[INFO] `components/tickets/ticket-constants.ts:3` — `JIRA_DOMAIN` hardcode `https://gosmartlog.atlassian.net`.**
  Không phải secret (chỉ domain Jira công khai để build link), nhưng nên đưa về `VITE_JIRA_DOMAIN` để cấu hình theo env/tenant.

## Top 3 rủi ro lớn nhất

1. **Refresh token trong `localStorage` (HIGH, `api-client.ts:7-21`)** — toàn bộ phiên dài hạn lộ qua XSS. Nên chuyển refresh token sang cookie HttpOnly (phối hợp backend P1).
2. **Thiếu route guard theo role (HIGH, `_authenticated.tsx` + `unauthorized.tsx` mồ côi)** — `viewer`/`agent` truy cập được mọi trang quản trị; RBAC FE chỉ ẩn nút. Cần `beforeLoad` guard role + dùng route `/unauthorized` đã có sẵn.
3. **Type-safety lỏng diện rộng + thiếu nhánh `isError` (MEDIUM×2)** — `as any`/`Record<string,unknown>` xuyên suốt analytics/customers/escalations/workload làm mất khớp DTO backend; nhiều trang biến lỗi backend thành "màn hình trống". Cần định nghĩa interface response và chuẩn hoá xử lý error.

## Câu hỏi mở / cần chủ dự án xác nhận

- Refresh token đang lưu `localStorage` là quyết định có chủ đích hay tạm thời? Backend có endpoint set cookie HttpOnly không (P1)?
- RBAC FE: có ý định chỉ "phòng thủ chiều sâu" (backend là tuyến chính) hay cần chặn hẳn route theo role? Route `/unauthorized` dự kiến dùng ở đâu?
- `VITE_MOCK_API` / `VITE_DEV_AUTO_LOGIN`: pipeline build prod có đảm bảo hai cờ này tắt? `mock-ops.ts` còn cần giữ không (hiện dead code)?
- Các endpoint analytics/customers/escalations/workload đã có DTO/Swagger ổn định chưa, để FE định nghĩa type chuẩn thay cho `Record<string, unknown>`?

## Thống kê findings

| Mức độ | Số lượng |
|--------|----------|
| CRITICAL | 0 |
| HIGH | 2 |
| MEDIUM | 7 |
| LOW | 7 |
| INFO | 5 |
