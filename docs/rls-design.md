# Design: Real Row-Level Security (multi-tenant isolation at the DB layer)

> **Status:** Phase 0 (safe code prep) **done**; enforcement (Phase 1) **not yet implemented** and **must be validated on a staging DB before prod** — enabling RLS while the context mechanism is wrong causes *deny-all* (the app sees no rows).
> **Author:** review follow-up, 2026-06-19. Related: `docs/BUG-REPORT.md` (P1-01/02/03, P8-01/02).
>
> **Phase 0 done (no behavior change, gated by `RLS_ENFORCED=false`):**
> - GUC unified to `app.current_org` in `prisma.service.ts` + the legacy RLS scripts (marked deprecated).
> - `PrismaService.runWithOrg(org, fn)` added for the §D4 raw-query path.
> - Context middleware gated behind `RLS_ENFORCED` (off ⇒ no-op = today's behavior).
> - `.env.example`: `RLS_ENFORCED`, `DATABASE_SYSTEM_URL`, `DATABASE_MIGRATE_URL`.
> - The Prisma `$extends` transaction wrapper (§D3) stays as a doc snippet for now — Prisma's extension generics need staging iteration; it will be wired as the real client in Phase 1 (it cannot live on `PrismaService`, which `extends PrismaClient`).
>
> **Phase 1 remaining (staging):** create roles, comprehensive RLS migration (all tables incl. the `knowledge_chunks` policy still on the old GUC), wire the extension as the request client, add `SystemPrismaService`, refactor raw-query sites onto `runWithOrg`, run the self-test, then enforce.

---

## 1. Why RLS is currently inert

- The app connects as the **`postgres` superuser/owner** (`DATABASE_URL=...://postgres@...`). In PostgreSQL, **superusers and table owners bypass RLS** unless `FORCE ROW LEVEL SECURITY` is set. So every policy we have is ignored today.
- The context variable is **mismatched**: `prisma.service.ts:50` sets `app.current_tenant` from `cls.get('tenantId')` (a key that is **never set** — the middleware sets `organizationId`), while `scripts/create-rls-policies.sql` reads `app.current_organization_id` and `scripts/migrations/add-chatwoot-rls-policies.sql` reads `app.current_tenant`. Three names, none consistent.
- The set-context call is **not transaction-scoped to the query**: a bare `SET ...` on a pooled connection (or `set_config(..., true)` run as its own statement) does not reliably apply to the subsequent Prisma query, which may use a different pooled connection.
- **Coverage gap:** only `knowledge_chunks` has RLS enabled in a migration; ~13 more in non-auto-applied scripts; **9 tenant tables have no RLS at all** (`customers, jira_tickets, problems, escalations, audit_logs, ai_request_log, kb_query_log, sync_executions, sla_pauses`).

**Net:** tenant isolation today rests entirely on app-layer `organizationId` filters (now hardened in the fix branch). RLS is defense-in-depth that does nothing.

---

## 2. Goals / non-goals

**Goals**
- A request that belongs to org A **cannot read or write** any other org's rows, even if an app-layer `where` clause is forgotten or a raw query is mis-written.
- Works with **Supabase Postgres** behind a **transaction-mode** connection pooler.
- Background jobs that legitimately span orgs (cron, sync) keep working.
- Auth flows that run **before** a tenant is known (login-by-email, register) keep working.
- Reversible; staging-validated; observable (a self-test proves isolation).

**Non-goals**
- Department-level RLS (org-level is the security boundary; dept is a filter, not a trust boundary).
- Replacing app-layer `organizationId` filters — RLS is **defense-in-depth**, not a license to drop them.

---

## 3. Core tension: cross-org / pre-tenant code paths

RLS for the app role would break every query that must see more than one org. Inventory (confirmed in code):

| Path | Why it crosses orgs / has no tenant ctx |
|------|------------------------------------------|
| `sla-breach-updater` `@Cron` | scans `jira_tickets` across all orgs |
| `auto-escalation` `@Cron` | scans tickets/escalations across all orgs |
| `ticket-scheduler` `@Cron` | scans conversations across all orgs |
| `chatwoot-sync-scheduler` `@Cron` + `chatwoot-sync-all` | iterates every org's inboxes |
| `zalo-token-refresh` `@Cron` | refreshes tokens across orgs |
| `auth.login` | `user.findUnique({ where: { email } })` — no org yet |
| `auth.register` | creates the org row |
| `TenantContextMiddleware` | `organization.findUnique` to validate — before ctx is set |
| `chatwoot-webhook` / `zalo-webhook` | resolve org from `inbox_id` before ctx exists |
| Prisma **migrations** / seed | DDL + cross-org data |

⇒ The design needs a **request path (RLS-enforced)** and a **privileged path (RLS-bypassed)** that the above explicitly use.

---

## 4. Design decisions

### D1 — Two database roles (recommended)
- **`app_request`** — `LOGIN`, **NOT** superuser, **NOT** the table owner, **NO `BYPASSRLS`**. Granted `SELECT/INSERT/UPDATE/DELETE` on all app tables + `USAGE` on sequences. Subject to RLS. This is the app's *default* connection.
- **`app_system`** — `LOGIN`, granted `BYPASSRLS` (or is the table owner). Used **only** by the enumerated cross-org/pre-tenant paths above. Never used for request-scoped tenant reads.
- **`postgres`/owner** — migrations + `db:setup` only.

Rationale: an explicit second role is greppable and auditable; a "bypass GUC" sentinel (`app.bypass='on'`) is a footgun (one stray `set_config` = full bypass). Two roles fail safe.

Alternative considered: single restricted role + per-org loops in cron. Rejected as default (huge refactor of genuinely-global scans), but cron jobs *should still* prefer per-org execution where practical (the SLA breach-updater already resolves policy per org).

### D2 — One GUC name: `app.current_org`
Pick **`app.current_org`** everywhere (short, unambiguous). Delete `app.current_tenant` and `app.current_organization_id` usages. (A custom GUC needs no `ALTER DATABASE ... SET` — `current_setting('app.current_org', true)` returns NULL when unset; the `true` = `missing_ok`.)

### D3 — Transaction-scoped context via a Prisma client extension
Every request-scoped query runs inside a transaction that first does `set_config('app.current_org', $org, true)` (transaction-local). Implement with a Prisma `$extends` query hook:

```ts
// prisma-rls.extension.ts
export function withRlsContext(prisma: PrismaClient, cls: ClsService) {
  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const org = cls.get<string>('organizationId');
          if (!org) return query(args);                 // system/pre-tenant → handled by app_system
          const [, result] = await prisma.$transaction([
            prisma.$executeRaw`SELECT set_config('app.current_org', ${org}, TRUE)`,
            query(args),
          ]);
          return result;
        },
      },
    },
  });
}
```

`set_config(..., TRUE)` is transaction-local ⇒ safe under **transaction-mode** pooling (both statements share one connection inside the implicit `$transaction`). It does **not** leak to the next request.

### D4 — Raw queries must opt in (important)
Prisma `$extends` `$allOperations` covers **model** operations, **not** `$queryRaw*/$executeRaw*`. The codebase uses raw SQL heavily (`vector-search`, `full-text-search`, several `analytics-*`, `problem-store`, the chunk embedding write). Under RLS those raw queries would run **without** the GUC ⇒ deny-all.

**Rule:** every raw tenant query must run inside a tenant transaction. Provide a helper and refactor the raw sites to use it:

```ts
// runWithOrg sets the GUC and runs the callback in ONE transaction
async runWithOrg<T>(org: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return this.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org', ${org}, TRUE)`;
    return fn(tx);
  });
}
```
…and `vectorSearch`/`fullTextSearch`/`analytics` use `tx.$queryRawUnsafe(...)` instead of `this.prisma.$queryRawUnsafe(...)`. (They already pass `organizationId` explicitly — RLS becomes the backstop.)

### D5 — System path
Inject a separate `SystemPrismaService` (connected as `app_system`) into the enumerated D3-table paths (crons, auth-by-email, webhook org-resolution, tenant middleware validation). It bypasses RLS by role. Keep its use **small and reviewed**.

---

## 5. SQL artifacts (draft — apply via a guarded migration, owner-run)

### 5.1 Roles & grants (run once by the DB owner)
```sql
-- App request role: subject to RLS
CREATE ROLE app_request LOGIN PASSWORD :'app_request_pw' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
-- App system role: bypasses RLS (cross-org jobs + pre-tenant auth)
CREATE ROLE app_system  LOGIN PASSWORD :'app_system_pw'  NOSUPERUSER BYPASSRLS  NOCREATEDB NOCREATEROLE;

GRANT USAGE ON SCHEMA public TO app_request, app_system;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_request, app_system;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_request, app_system;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_request, app_system;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_request, app_system;
```
> Tables stay owned by `postgres`. Because `app_request` is **not** the owner and lacks `BYPASSRLS`, RLS applies to it. `FORCE ROW LEVEL SECURITY` is therefore *not strictly required*, but we set it anyway (below) so that even an accidental owner-connection is constrained.

### 5.2 Enable + policy per table
Direct-org tables (`organization_id` column) — for each of:
`departments, users, knowledge_base, knowledge_chunks, learned_responses, conversations, sla_tracking, sla_policies, notion_sync_logs, chatwoot_contacts, chatwoot_conversations, chatwoot_messages, customers, jira_tickets, problems, escalations, audit_logs, ai_request_log, kb_query_log, sync_executions`:
```sql
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
CREATE POLICY <t>_org_isolation ON <t> USING (
  organization_id = current_setting('app.current_org', true)::uuid
) WITH CHECK (
  organization_id = current_setting('app.current_org', true)::uuid
);
```
`organizations` (tenant root, keyed by `id`):
```sql
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY organizations_isolation ON organizations USING (
  id = current_setting('app.current_org', true)::uuid
) WITH CHECK ( id = current_setting('app.current_org', true)::uuid );
```
Indirectly-scoped tables (no `organization_id`) — scope via the parent with an `EXISTS` join:
- `messages` → `conversations.organization_id`
- `attachments` → `chatwoot_messages` → `chatwoot_conversations.organization_id`
- `sla_pauses` → `jira_tickets.organization_id`
- `refresh_tokens` → `users.organization_id`
```sql
-- example: messages
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
CREATE POLICY messages_org_isolation ON messages USING (
  EXISTS (SELECT 1 FROM conversations c
          WHERE c.id = messages.conversation_id
            AND c.organization_id = current_setting('app.current_org', true)::uuid)
);
```
> A NULL GUC (`current_setting(...,true)` → NULL) makes the comparison NULL ⇒ **no rows** for the request role. That is the desired fail-closed default; the `app_system` role bypasses it.

### 5.3 Self-test (run in CI/staging after apply)
```sql
-- as app_request:
SELECT set_config('app.current_org', '<orgA>', true);
SELECT count(*) FROM jira_tickets;                 -- only orgA
SELECT set_config('app.current_org', '<orgB>', true);
SELECT count(*) FROM jira_tickets;                 -- only orgB, disjoint
RESET ROLE; -- expect cross-org read attempt to return 0 rows, never another org's data
```

---

## 6. Application changes

1. **Config**: `DATABASE_URL` → `app_request`; add `DATABASE_SYSTEM_URL` → `app_system`; add `DATABASE_MIGRATE_URL` → owner (used by `prisma migrate`).
2. **PrismaService**: apply the D3 extension (reads `organizationId` from CLS). Delete the broken `app.current_tenant` middleware.
3. **SystemPrismaService**: new provider on `DATABASE_SYSTEM_URL`; inject into the §3 paths.
4. **Raw query sites**: refactor `vector-search`, `full-text-search`, `analytics-*`, `problem-store` reads to run via `runWithOrg`/`tx` so the GUC is set.
5. **CLS timing**: the org must be in CLS **before** any query. Today it is set in `TenantContextMiddleware`; once that runs after JWT verification (RR#3 already makes it verify), the value is trustworthy. For queue jobs/webhooks, wrap handlers in `cls.run(() => { cls.set('organizationId', org); ... })`.

---

## 7. Rollout (staging-first, reversible)

1. **Phase 0 — prep (no behavior change):** unify the GUC to `app.current_org` in code+scripts; land the extension behind a flag `RLS_ENFORCED=false` (extension still sets the GUC but role is still `postgres` → no enforcement). Ship raw-query `runWithOrg` refactor. Verify full E2E unchanged.
2. **Phase 1 — staging enforce:** create roles, apply policies, point staging `DATABASE_URL` at `app_request`, system paths at `app_system`. Run the §5.3 self-test + full E2E + the orchestrator/webhook/cron suites. Watch for deny-all (empty results) and permission errors.
3. **Phase 2 — prod:** apply during a window; keep the owner URL ready for instant rollback (point `DATABASE_URL` back to `postgres` ⇒ RLS bypassed = today's behavior). Monitor 4xx/empty-result rates.

**Rollback:** set `DATABASE_URL` back to the owner role (RLS bypassed) — no schema change to revert. Policies can stay (inert under owner).

---

## 8. Risks & notes
- **Raw queries (highest risk):** any `$queryRaw*` not wrapped in a tenant tx returns **zero rows** under enforcement. Must complete the §6.4 refactor before Phase 1, and grep-gate in CI (`$queryRawUnsafe` outside `runWithOrg`).
- **Pooling:** use **transaction-mode** pooler (Supabase port 6543) so `set_config(...,true)` stays within the query's transaction. **Never** session-mode for `app_request` (GUC would leak across requests).
- **Interactive `$transaction`:** nested transactions + the extension can double-wrap; verify the extension no-ops when a tx is already active (or set the GUC at the start of explicit `$transaction`s instead).
- **Perf:** every request query becomes BEGIN/SET/…/COMMIT (extra round-trips). Acceptable with transaction pooling; measure p95.
- **Supabase specifics:** the default `postgres` role is privileged; create the custom roles via the SQL editor / a migration run as owner. Supabase's own `anon`/`authenticated` roles are unrelated — we manage our own GUC.
- **Migrations** keep running as the owner (bypass RLS) — correct.
- **Indirect-scope policies** add an `EXISTS` subquery per row check; ensure parent FKs are indexed (they are: `conversation_id`, `message_id`, `ticket_id`, `user_id` all indexed).

---

## 9. Decision points for the project owner
1. **Two roles (D1) vs single-role + per-org loops** — recommend two roles.
2. **GUC name** — recommend `app.current_org` (confirm before the rename touches scripts).
3. Acceptable to **wrap every request query in a transaction** (perf) given transaction pooling? 
4. Timeline for the **raw-query refactor** (blocker for Phase 1).
5. Who provisions the Supabase roles / rotates `app_request` & `app_system` passwords?
