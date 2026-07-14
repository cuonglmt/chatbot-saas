# Code Review: Core & Authentication Layer

**Date:** 2026-05-18
**Reviewer:** code-reviewer agent
**Scope:** Full codebase review (not diff)

---

## Scope

- Files reviewed: 24 files across auth, users, common, app root, and Prisma schema
- Lines of code analyzed: ~1,600 (source) + 725 (schema)
- Review focus: Security, architecture, type safety, DB design

**Files reviewed:**
- `apps/api/src/main.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/app.controller.ts`
- `apps/api/src/modules/auth/auth.service.ts`
- `apps/api/src/modules/auth/auth.controller.ts`
- `apps/api/src/modules/auth/auth.module.ts`
- `apps/api/src/modules/auth/strategies/jwt.strategy.ts`
- `apps/api/src/modules/auth/strategies/refresh-token.strategy.ts`
- `apps/api/src/modules/auth/guards/jwt-auth.guard.ts`
- `apps/api/src/modules/auth/guards/roles.guard.ts`
- `apps/api/src/modules/auth/decorators/current-user.decorator.ts`
- `apps/api/src/modules/auth/decorators/public.decorator.ts`
- `apps/api/src/modules/auth/decorators/roles.decorator.ts`
- `apps/api/src/modules/auth/dto/{register,login,auth-response,index}.dto.ts`
- `apps/api/src/modules/users/users.service.ts`
- `apps/api/src/modules/users/users.controller.ts`
- `apps/api/src/modules/users/users.module.ts`
- `apps/api/src/modules/users/dto/{create,update,change-password,list-query,response,index}.dto.ts`
- `apps/api/src/modules/users/interfaces/user.interface.ts`
- `apps/api/src/common/services/prisma.service.ts`
- `apps/api/src/common/services/prisma.module.ts`
- `apps/api/src/common/services/audit-log.service.ts`
- `apps/api/src/common/guards/api-key.guard.ts`
- `apps/api/src/common/decorators/tenant.decorator.ts`
- `apps/api/src/common/middleware/tenant-context.middleware.ts`
- `apps/api/prisma/schema.prisma`

**Type check result:** `npx tsc --noEmit` - PASSED (zero errors)

---

## Overall Assessment

The authentication and core layer is well-structured with solid fundamentals: bcrypt hashing, JWT access/refresh split, per-request tenant isolation, global JWT guard with `@Public()` escape hatch, and comprehensive audit logging. The majority of issues are **medium or lower severity**. There are two **critical** issues that need immediate attention before production: a SQL injection vector in `PrismaService` and a stale Prisma connection in `TenantContextMiddleware`.

---

## CRITICAL Issues

### C-01: SQL Injection in PrismaService RLS Setup

**File:** `apps/api/src/common/services/prisma.service.ts` - Line 44
**Severity:** CRITICAL

```ts
await this.$executeRawUnsafe(`SET app.current_tenant = '${tenantId}'`);
```

`tenantId` is interpolated directly into a raw SQL string via `$executeRawUnsafe`. Even though `isValidUUID()` runs in the middleware, the value reaching this point is the un-re-validated CLS value. A malformed or injected value could escape the SET statement.

**Fix:** Use `$executeRaw` with a tagged template (Prisma parameterizes it):

```ts
await this.$executeRaw`SET app.current_tenant = ${tenantId}`;
```

Note: PostgreSQL's `SET` statement does not support parameterized literals in all drivers. A safe alternative that always works:

```ts
// Re-validate UUID before use
const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if (!uuidRegex.test(tenantId)) {
  throw new Error('Invalid tenantId format');
}
await this.$executeRawUnsafe(`SET app.current_tenant = '${tenantId}'`);
```

---

### C-02: Stale Prisma Client Instance in TenantContextMiddleware

**File:** `apps/api/src/common/middleware/tenant-context.middleware.ts` - Line 6
**Severity:** CRITICAL

```ts
const prisma = new PrismaClient();  // module-level singleton, outside DI
```

A raw `PrismaClient` is instantiated at module load time, bypassing NestJS DI. This means:
1. It does NOT share the connection pool managed by `PrismaService`.
2. It does NOT benefit from the RLS middleware registered in `PrismaService.onModuleInit()`.
3. It will never be disconnected gracefully (no `onModuleDestroy` hook).
4. It creates a second connection pool on every server start, wasting DB connections.

**Fix:** Inject `PrismaService` via constructor and use it:

```ts
@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  constructor(
    private readonly cls: ClsService,
    private readonly prisma: PrismaService,  // inject, do not instantiate
  ) {}

  async use(req: Request, res: Response, next: NextFunction) {
    // use this.prisma.organization.findUnique(...)
  }
}
```

`PrismaModule` is `@Global()`, so no additional import is needed in `AppModule`.

---

## IMPORTANT Issues

### I-01: `@Public()` on Refresh Endpoint Bypasses JWT Guard but Still Uses Passport Guard

**File:** `apps/api/src/modules/auth/auth.controller.ts` - Line 29
**Severity:** IMPORTANT

```ts
@Public()
@UseGuards(AuthGuard('jwt-refresh'))
@Post('refresh')
```

The `@Public()` decorator causes `JwtAuthGuard` to skip authentication. Then `AuthGuard('jwt-refresh')` runs as a method-level guard. This ordering is correct in practice, but it is semantically confusing and fragile: if the global `JwtAuthGuard` execution order or Reflector lookup changes, the endpoint could become fully public.

**Fix:** Remove `@Public()`. The `AuthGuard('jwt-refresh')` is the actual authenticator and is sufficient. The global `JwtAuthGuard` will attempt JWT validation and fail (no valid access token), but `AuthGuard('jwt-refresh')` will then run and succeed. Alternatively, document the intentional pattern with a comment.

---

### I-02: Refresh Token Not Invalidated (No Rotation / Revocation)

**File:** `apps/api/src/modules/auth/auth.service.ts` - Lines 105-126
**Severity:** IMPORTANT

Refresh tokens are stateless JWTs. Once issued, they are valid for 7 days with no way to revoke them (no DB store, no rotation). If a refresh token is stolen, the attacker can issue new access tokens for 7 days undetected.

**Fix (minimum viable):** Store a hashed refresh token in the `User` table and validate it on refresh. On each refresh, rotate the token (invalidate old, issue new):

```prisma
// In schema.prisma User model
hashedRefreshToken String? @map("hashed_refresh_token")
```

```ts
// auth.service.ts refreshToken()
const hashedRefreshToken = await bcrypt.hash(refreshToken, 10);
await this.prisma.user.update({
  where: { id: user.id },
  data: { hashedRefreshToken },
});
```

---

### I-03: JWT Payload Mismatch Between Access Token and Refresh Token Strategy

**File:** `apps/api/src/modules/auth/strategies/refresh-token.strategy.ts` - Lines 7-13
**Severity:** IMPORTANT

The `JwtPayload` interface in `refresh-token.strategy.ts` expects `organizationId` and `departmentId` in the payload, but `generateTokens()` in `auth.service.ts` signs with `org` and `dept` (short names). This means `payload.organizationId` and `payload.departmentId` will always be `undefined` in the refresh strategy's `validate()`, and the returned user object will have empty tenant fields.

```ts
// auth.service.ts signs with:
{ sub, org, role, dept, email }

// refresh-token.strategy.ts JwtPayload expects:
{ sub, email, organizationId, role, departmentId }
```

The `validate()` return value at line 50-56 uses `payload.organizationId` and `payload.departmentId` which are always `undefined`. This silently breaks tenant context for any consumer of the refresh endpoint's validated user.

**Fix:** Align payload field names. Either update the interface to match the token fields (`org`, `dept`), or change `generateTokens()` to use full names.

---

### I-04: `generateTokens()` Uses `any` Type

**File:** `apps/api/src/modules/auth/auth.service.ts` - Line 128
**Severity:** IMPORTANT

```ts
private async generateTokens(user: any) {
```

The `user` parameter is typed as `any`, losing all type safety. If the Prisma model changes (e.g., `organizationId` is renamed), the payload silently omits it.

**Fix:** Define a minimal interface or use the Prisma-generated type:

```ts
import { User } from '@prisma/client';

private async generateTokens(user: Pick<User, 'id' | 'organizationId' | 'role' | 'departmentId' | 'email'>) {
```

---

### I-05: `UPDATE users SET ... data: dto` Passes DTO Directly to Prisma

**File:** `apps/api/src/modules/users/users.service.ts` - Line 249-263
**Severity:** IMPORTANT

```ts
const updated = await this.prisma.user.update({
  where: { id: userId },
  data: dto,   // entire DTO object passed directly
  ...
});
```

`dto` is `UpdateUserDto`. While `ValidationPipe` with `whitelist: true` strips unknown properties, passing the DTO object directly to Prisma means any future field added to the DTO (e.g., `organizationId`, `password`) could be written to the database without the developer noticing. The `select` clause on the read side does not protect the write.

**Fix:** Explicitly destructure only the fields you intend to write:

```ts
data: {
  ...(dto.email && { email: dto.email }),
  ...(dto.fullName !== undefined && { fullName: dto.fullName }),
  ...(dto.role && { role: dto.role }),
  ...(dto.departmentId !== undefined && { departmentId: dto.departmentId }),
  ...(dto.chatwootAgentId !== undefined && { chatwootAgentId: dto.chatwootAgentId }),
},
```

---

### I-06: Organization Validated Twice Per Request (Extra DB Query)

**File:** `apps/api/src/common/middleware/tenant-context.middleware.ts` - Lines 29-43
`apps/api/src/modules/auth/strategies/jwt.strategy.ts` - Lines 30-41
**Severity:** IMPORTANT (performance)

For every authenticated request:
1. `TenantContextMiddleware` fetches `organization` from DB to check `isActive`.
2. `JwtStrategy.validate()` fetches `user` with `include: { organization: true }`, also checking `isActive`.

This is two DB round-trips where one suffices. The JWT strategy already validates the org; the middleware check is redundant for authenticated routes.

**Fix:** In `TenantContextMiddleware`, skip the org validation DB call when the request is authenticated (i.e., has a valid JWT that will be validated by passport anyway). The org-active check in `JwtStrategy` is sufficient.

---

### I-07: `@Public()` Uses Hard-Coded String Key

**File:** `apps/api/src/modules/auth/decorators/public.decorator.ts` - Line 3
`apps/api/src/modules/auth/guards/jwt-auth.guard.ts` - Line 12
**Severity:** IMPORTANT (maintainability / correctness)

```ts
// decorator
export const Public = () => SetMetadata('isPublic', true);

// guard
const isPublic = this.reflector.get<boolean>('isPublic', context.getHandler());
```

The key `'isPublic'` is a magic string repeated in two places. More critically, the guard uses `reflector.get()` which only checks the **handler** metadata, NOT the **class** metadata. If `@Public()` is applied at the controller class level, it will be ignored.

**Fix:**

```ts
// decorators/public.decorator.ts
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

// guards/jwt-auth.guard.ts
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
  context.getHandler(),
  context.getClass(),
]);
```

---

### I-08: `RolesGuard` Uses Hard-Coded String Key Same Issue

**File:** `apps/api/src/modules/auth/guards/roles.guard.ts` - Line 9
`apps/api/src/modules/auth/decorators/roles.decorator.ts` - Line 3
**Severity:** IMPORTANT (same as I-07)

Same magic-string and `reflector.get()` vs `getAllAndOverride()` problem. If `@Roles()` is placed on the controller class, it won't be picked up by the guard.

**Fix:** Export `ROLES_KEY` constant from the decorator and use `getAllAndOverride` in the guard.

---

### I-09: `users.service.ts` Exceeds 200-Line File Size Standard

**File:** `apps/api/src/modules/users/users.service.ts`
**Severity:** IMPORTANT (code standards)

File is 363 lines, exceeding the 200-line limit from `./docs/code-standards.md`. The service handles listing, CRUD, password change, and deletion — too many concerns.

**Fix:** Extract into:
- `users-query.service.ts` — `list()`, `findById()`
- `users-mutation.service.ts` — `create()`, `update()`, `delete()`, `changePassword()`

Or use a facade pattern where `UsersService` delegates to smaller focused services.

---

### I-10: `UpdateUserDto` Allows Email Change Without Verification

**File:** `apps/api/src/modules/users/dto/update-user.dto.ts` - Line 4-8
**Severity:** IMPORTANT (noted as TODO)

```ts
// NOTE: Email updates allowed but should implement verification flow in future
// TODO: Add email verification flow before actually changing email
```

Email can be changed without verification. An agent-role user could change their email to an address they don't own. This is an acknowledged TODO but represents a real security gap.

**Fix (interim):** Restrict email changes to `admin` role only, or remove email from `UpdateUserDto` entirely until the verification flow is built.

---

## MINOR Issues

### M-01: `console.log` in `main.ts`

**File:** `apps/api/src/main.ts` - Line 77
**Severity:** MINOR

`console.log` is used for startup banner. Should use NestJS `Logger`:

```ts
const logger = new Logger('Bootstrap');
logger.log(`Application running at http://localhost:${port}`);
logger.log(`API Docs: http://localhost:${port}/api/docs`);
```

---

### M-02: `@ts-ignore` in PrismaService

**File:** `apps/api/src/common/services/prisma.service.ts` - Lines 19, 27
**Severity:** MINOR

Two `@ts-ignore` comments suppress type errors for Prisma event listeners. This is a known Prisma v5 typing gap. Document with `@ts-expect-error` (preferred over `@ts-ignore` as it will warn if the type error is fixed):

```ts
// @ts-expect-error - Prisma v5 event types not fully exposed
this.$on('query', (e: QueryEvent) => { ... });
```

---

### M-03: `AuditLogService` Not Error-Isolated in Critical Paths

**File:** `apps/api/src/common/services/audit-log.service.ts`
**Severity:** MINOR

`auditLogService.log()` is called inside `users.service.ts` without try-catch. If the audit DB write fails (e.g., DB overload), it will surface as an unhandled error to the caller, causing user-facing operations (create user, change password) to fail. Audit logging should be best-effort.

**Fix:** In `audit-log.service.ts`, wrap the `prisma.auditLog.create()` in try-catch and log the failure internally:

```ts
async log(entry: AuditLogEntry): Promise<void> {
  try {
    await this.prisma.auditLog.create({ data: { ... } });
  } catch (err) {
    this.logger.error('Audit log write failed', err);
    // Do not re-throw; audit logging is non-critical
  }
}
```

---

### M-04: `ChangePasswordDto` Missing Password Strength Validation

**File:** `apps/api/src/modules/users/dto/change-password.dto.ts` - Line 8
**Severity:** MINOR

`newPassword` only has `@MinLength(8)`. `RegisterDto` enforces uppercase + lowercase + digit, but `ChangePasswordDto` does not. Apply same `@Matches` pattern for consistency.

---

### M-05: `CreateUserDto` Missing Password Strength Validation

**File:** `apps/api/src/modules/users/dto/create-user.dto.ts` - Lines 8-9
**Severity:** MINOR

Same as M-04: admin-created users get weaker password validation than self-registered users.

---

### M-06: Refresh Token Extracted from Request Body (Not Header)

**File:** `apps/api/src/modules/auth/strategies/refresh-token.strategy.ts` - Line 22
**Severity:** MINOR (security hygiene)

```ts
jwtFromRequest: ExtractJwt.fromBodyField('refreshToken'),
```

Sending tokens in the request body requires `Content-Type: application/json`. A more standard approach is a dedicated `Authorization: Bearer <refresh_token>` header or HTTP-only cookie. Body extraction is functional but less standard and exposes the token in request logs more easily.

---

### M-07: `isPublicRoute()` Hardcoded Route List in Middleware

**File:** `apps/api/src/common/middleware/tenant-context.middleware.ts` - Lines 182-189
**Severity:** MINOR

```ts
const publicRoutes = [
  '/api/v1/health',
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/docs',
];
```

This hardcoded list is fragile: if the API prefix changes (currently set in `main.ts`), or new public routes are added, this list goes out of sync silently. The refresh endpoint (`/api/v1/auth/refresh`) is missing from this list — meaning the middleware WILL attempt to validate the organization from the refresh token's decoded payload, which uses `org` (not `organizationId`), so `isValidUUID(decoded.org)` may not return true due to the key mismatch.

**Fix:** Either derive public routes from the `@Public()` metadata (complex), or at minimum add `/api/v1/auth/refresh` and document the list clearly.

---

### M-08: No Helmet / Security Headers

**File:** `apps/api/src/main.ts`
**Severity:** MINOR (but production-important)

`helmet` is not installed or used. HTTP security headers (X-Content-Type-Options, X-Frame-Options, HSTS, CSP) are not set. For a production SaaS API:

```ts
import helmet from 'helmet';
app.use(helmet());
```

---

### M-09: `User.role` Is a Free-Text `String` in Schema

**File:** `apps/api/prisma/schema.prisma` - Line 82
**Severity:** MINOR

`role String` has no database-level constraint. Values like `'superadmin'` or `'ADMIN'` would pass DB validation. The DTO enum (`IsEnum(['admin', 'agent', 'viewer'])`) guards the API layer but not direct DB access or future migrations.

**Fix:** Consider a Prisma enum:

```prisma
enum UserRole {
  admin
  agent
  viewer
}

model User {
  role UserRole
}
```

---

### M-10: `AuditLog.userId` Has No Foreign Key to `User`

**File:** `apps/api/prisma/schema.prisma` - Lines 110-131
**Severity:** MINOR

`AuditLog` stores `userId` but has no relation to `User`. If a user is deleted, the audit logs remain with a dangling user ID. There's no way to join audit logs to users via Prisma relations.

**Fix:** Add a relation (with `SetNull` on delete to preserve audit history):

```prisma
model AuditLog {
  user    User?   @relation(fields: [userId], references: [id], onDelete: SetNull)
}

model User {
  auditLogs AuditLog[]
}
```

---

### M-11: `@Throttle` Not Applied Globally to Prevent Brute-Force on All Endpoints

**File:** `apps/api/src/app.module.ts` - Lines 46-51
**Severity:** MINOR

`ThrottlerModule` is registered globally, but `ThrottlerGuard` is NOT added to `APP_GUARD`. The throttle decorator on `/auth/login` and `/auth/register` only works if `ThrottlerGuard` is active. Currently only `JwtAuthGuard` is in `APP_GUARD`, meaning throttle limits are NOT enforced unless the guard is also wired.

**Fix:** Add `ThrottlerGuard` to global guards:

```ts
import { ThrottlerGuard } from '@nestjs/throttler';

providers: [
  { provide: APP_GUARD, useClass: JwtAuthGuard },
  { provide: APP_GUARD, useClass: ThrottlerGuard },  // add this
]
```

---

### M-12: `ListUsersQueryDto` `pageSize` Has No `@IsNumber()` Decorator

**File:** `apps/api/src/modules/users/dto/list-users-query.dto.ts` - Line 13
**Severity:** MINOR

The `@Type(() => Number)` transformer converts the query string to number, and `@Min`/`@Max` validate range, but `@IsNumber()` is missing. Without it, a non-numeric string like `?pageSize=abc` would be coerced to `NaN`, pass the type transformation, and cause `@Min`/`@Max` to silently fail. Add `@IsNumber()` or `@IsInt()` after `@Type`.

---

### M-13: `slug` Generation Has No Uniqueness Guarantee

**File:** `apps/api/src/modules/auth/auth.service.ts` - Lines 148-150
**Severity:** MINOR

```ts
private generateSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}
```

Two organizations named "Acme Corp" produce the same slug `acme-corp`. The `Organization.slug` is `@unique` in the schema, so the second registration attempt will throw a Prisma `P2002` unique constraint error — which is NOT caught and converted to a user-friendly message (it will surface as a 500 Internal Server Error).

**Fix:**
1. Catch `P2002` and throw `ConflictException` with a clear message.
2. Append a short UUID suffix to guarantee uniqueness: `acme-corp-a3f2`.

---

## Positive Observations

- **Transaction usage in `register()`**: org + user created atomically. Correct pattern.
- **`select` on all Prisma reads**: Password hash is never accidentally returned in responses. Excellent discipline.
- **`organizationId` scoped in ALL user queries**: `findFirst({ where: { id, organizationId } })` pattern is consistent throughout `UsersService`. Multi-tenant isolation is correct at the service layer.
- **Separate access/refresh token secrets**: `JWT_SECRET` and `JWT_REFRESH_SECRET` are distinct. Correct.
- **`ignoreExpiration: false`**: Both JWT strategies explicitly set this. Correct.
- **`forbidNonWhitelisted: true`** in `ValidationPipe`: Prevents extra fields from passing through.
- **Audit logging is comprehensive**: CREATE, UPDATE, DELETE, ROLE_CHANGE, PASSWORD_CHANGE all logged with before/after diffs.
- **`bcrypt` rounds = 10**: Industry-standard value.
- **Rate limiting on auth endpoints**: `@Throttle({ default: { limit: 5, ttl: 60000 } })` applied to login and register.
- **CORS configured strictly**: Requires `CORS_ORIGIN` env var, throws on missing value rather than defaulting to `*`.
- **`whitelist: true`** strips unknown DTO fields before they reach the service.
- **UUID validation in middleware**: `isValidUUID()` prevents non-UUID strings from reaching DB queries.
- **Slow query logging**: 500ms threshold with NestJS Logger is good operational practice.
- **File sizes**: Most files are well within the 200-line limit; only `users.service.ts` (363 lines) and `schema.prisma` (725 lines) exceed it — the schema is expected to grow.

---

## Recommended Actions (Prioritized)

1. **[CRITICAL - C-01]** Fix SQL injection in `prisma.service.ts` line 44 — re-validate UUID and use parameterized query.
2. **[CRITICAL - C-02]** Replace module-level `new PrismaClient()` in `tenant-context.middleware.ts` with injected `PrismaService`.
3. **[IMPORTANT - I-03]** Fix JWT payload field name mismatch (`org`/`dept` vs `organizationId`/`departmentId`) in refresh token strategy.
4. **[IMPORTANT - I-07 + I-08]** Use `getAllAndOverride()` + exported key constants for `@Public()` and `@Roles()` guards.
5. **[IMPORTANT - M-11]** Wire `ThrottlerGuard` to `APP_GUARD` so rate limits are actually enforced.
6. **[IMPORTANT - I-05]** Explicitly destructure fields in `update()` instead of passing DTO directly to Prisma.
7. **[IMPORTANT - I-04]** Type `generateTokens()` parameter with a proper interface instead of `any`.
8. **[IMPORTANT - I-02]** Implement refresh token rotation (store hashed token in DB, invalidate on use).
9. **[MINOR - M-08]** Install and configure `helmet` for HTTP security headers.
10. **[MINOR - M-03]** Wrap `auditLogService.log()` calls in try-catch to prevent audit failures cascading to user operations.
11. **[MINOR - M-13]** Handle slug collision gracefully (catch `P2002`, return `ConflictException`).
12. **[MINOR - M-04 + M-05]** Apply password strength `@Matches` to `ChangePasswordDto` and `CreateUserDto`.
13. **[MINOR - M-09]** Consider converting `User.role` to a Prisma `enum` for DB-level constraint enforcement.
14. **[MINOR - M-01]** Replace `console.log` in `main.ts` with NestJS `Logger`.
15. **[MINOR - I-09]** Split `users.service.ts` to comply with the 200-line file size standard.

---

## Metrics

- Type Coverage: 100% (tsc passes with zero errors)
- Test Coverage: N/A (not run in this review)
- Linting Issues: 0 syntax errors; `@ts-ignore` x2 (cosmetic)
- File size violations: 1 (`users.service.ts` at 363 lines)

---

## Unresolved Questions

1. Are RLS policies actually enabled in PostgreSQL? The RLS setup in `prisma.service.ts` sets `app.current_tenant`, but the middleware comment says the `SET LOCAL` variant is disabled. If RLS is the primary isolation mechanism, the current implementation sets the variable per-query (not per-transaction), which may have race conditions in connection pooling scenarios.

2. The `/api/v1/auth/refresh` endpoint is decorated `@Public()` but the public route list in `TenantContextMiddleware.isPublicRoute()` does not include it. Should it be added to avoid the unnecessary organization validation DB call on refresh?

3. Is there a logout endpoint planned? Currently refresh tokens cannot be revoked (I-02). Until token rotation is implemented, there is no way to force-logout a user.
