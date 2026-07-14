# Verify P7 — Frontend (apps/web)

Đối chiếu BUG-REPORT.md mục P7 với code thật. Verdict: CONFIRMED / ADJUSTED / REFUTED.

| Bug | Mức | File:line báo cáo | Verdict | Bằng chứng code thật |
|-----|-----|-------------------|---------|----------------------|
| **BUG-P7-01** | HIGH | `lib/api-client.ts:7-21` | **CONFIRMED** | `ACCESS_KEY="auth.accessToken"`, `REFRESH_KEY="auth.refreshToken"` (l.7-8); `getAccess/getRefresh` đọc `localStorage.getItem`, `set` ghi `localStorage.setItem` (l.10-16). Cả access + refresh đều ở localStorage → mọi script (XSS) đọc được. Không có HttpOnly cookie. |
| **BUG-P7-02** | HIGH | `routes/_authenticated.tsx:20-33` + `routes/unauthorized.tsx` | **CONFIRMED** | `_authenticated.tsx:33` chỉ `if (!user) return <Navigate to="/login" />` — chặn chưa-login, KHÔNG check role. Grep `beforeLoad` toàn bộ `routes/` → 0 match (không guard nào). `isAdmin` chỉ dùng ẩn UI (`users.tsx:123,210`, `users.$id.tsx:106`). `/unauthorized` chỉ xuất hiện trong `routeTree.gen.ts` (auto-gen) — grep không thấy `navigate`/`Navigate` tới `/unauthorized` ở code nguồn → route mồ côi. viewer/agent render được mọi trang admin. |
| **BUG-P7-03** | MEDIUM | `routes/login.tsx:19-20` | **ADJUSTED** | Hardcode đúng nhưng giá trị KHÁC report: `useState("admin@slg.io")` (l.19), `useState("Admin123!")` (l.20). Credential mẫu prefill thật, không gate `import.meta.env.DEV`. (Email khớp; password khớp.) Đánh dấu ADJUSTED vì cần xác nhận đây là credential demo còn hiệu lực — bản chất bug xác nhận đúng. |
| **BUG-P7-04** | MEDIUM | `lib/auth-context.tsx:23-39` | **CONFIRMED** | `DEV_AUTO_LOGIN = import.meta.env.VITE_DEV_AUTO_LOGIN === "true"` (l.23); `MOCK_USER` role `"admin"` (l.25-36); `useState<User|null>(DEV_AUTO_LOGIN ? MOCK_USER : null)` (l.39). Chỉ gate qua env var, KHÔNG có `import.meta.env.DEV` → bật nhầm prod sẽ bơm admin giả. |
| **BUG-P7-05** | MEDIUM | `lib/api-client.ts:39-66` | **CONFIRMED** | `refreshPromise` single-flight (l.39,44); reset trong `finally` qua `setTimeout(() => (refreshPromise = null), 0)` (l.59-62). Reset dựa timing macrotask thay vì reset đồng bộ trong finally → cơ chế tinh tế, dễ race. |
| **BUG-P7-06** | MEDIUM | `lib/api-client.ts:103-110` | **CONFIRMED** | `apiRequest` khi 401: nếu refresh fail thì `tokenStore.clear()` (l.108) nhưng KHÔNG redirect/emit event. Không có `onUnauthorized` callback. UI vẫn ở trạng thái authenticated cho tới lần render kế. |
| **BUG-P7-07** | MEDIUM | `mock-ops.ts` dead code | **CONFIRMED** | `mock-ops.ts` = 634 dòng (report nói 635, lệch 1 — ADJUSTED nhỏ về số dòng). Grep `mock-ops`/`mockOps` toàn `src/` → 0 import (dead code). Mock gating (`api.ts` + `mock-api.ts`) chỉ phủ users/auth: `isMockMode()` chỉ gọi trong `usersApi`/`authApi` (api.ts:33,52,73,77,80,84,87,90,94,98). Các domain khác (analytics, customers, escalations...) không có nhánh mock → bật `VITE_MOCK_API=true` app vỡ một phần. |
| **BUG-P7-08** | MEDIUM | `api.ts:213-327`; routes | **ADJUSTED** | Type-safety lỏng xác nhận, nhưng phân loại lệch: `api.ts:213-327` thực tế dùng `Record<string,unknown>` + `as Record<...>` (analytics/customers/escalations/workload), KHÔNG phải `as any`. `as any` thật nằm trong routes: `customers.tsx` (7), `escalations.tsx` (2), `workload.tsx` (2), `sync.tsx` (2), `dashboard.tsx` (0). Bản chất (type-safety lỏng, lan rộng) đúng; chi tiết "as any tại api.ts" sai. |
| **BUG-P7-09** | MEDIUM | Phần lớn trang thiếu `isError` | **CONFIRMED** | Grep `isError` trong 5 route đại diện: dashboard=0, customers=0, escalations=0, workload=0, sync=0. Không có `<QueryState>` wrapper. Lỗi backend → màn hình trống/số 0. |

## LOW (kiểm phụ)

| Bug | Verdict | Bằng chứng |
|-----|---------|-----------|
| **BUG-P7-10** | CONFIRMED | `api.ts:299-315` `downloadCsv` dùng `fetch` thô với token tĩnh từ `getAccess()`, không qua `apiRequest`/`tryRefresh`; 401 chỉ `throw new Error` (l.306), không refresh. |
| **BUG-P7-11** | CONFIRMED | `routes/index.tsx:18`: `<Navigate to={user ? "/users" : "/login"} />` — redirect `/users` thay vì `/dashboard`. |
| **BUG-P7-12** | CONFIRMED | `sync.tsx:135-136`: `(historyData.lastSuccessfulSync as any).completedAt ?? (...as any).startedAt` — cast `as any` đọc field không guard. |
| **BUG-P7-13** | CONFIRMED | `router.tsx:8-13`: `createRouter` + `new QueryClient()` (l.6) KHÔNG set `defaultOptions` → retry mặc định 3 lần kể cả 4xx. |

## Tổng kết
- Toàn bộ HIGH (01, 02) **CONFIRMED** — đúng file, đúng dòng, đúng cơ chế.
- MEDIUM: 04, 05, 06, 09 **CONFIRMED**; 03, 07, 08 **ADJUSTED** (lệch chi tiết nhỏ, bản chất đúng).
- Không REFUTED bug nào.
- LOW kiểm phụ (10-13) đều CONFIRMED.
