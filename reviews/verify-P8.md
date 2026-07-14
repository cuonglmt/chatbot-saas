# Verify P8 — Data Layer (đối chiếu code thật)

Verifier: đối chiếu từng bug P8 với file/dòng thực tế. KHÔNG sửa code/schema.
Ngày: 2026-06-18.

## Tóm tắt
Tất cả bug CRITICAL/HIGH (P8-01..05) đều **CONFIRMED** dựa trên code thật. Một điểm nhỏ
trong P8-02 cần **ADJUSTED**: bảng `sla_pauses` KHÔNG có cột `organization_id` (scope qua
`ticket_id → jira_tickets`), nên không thể thêm RLS theo `organization_id` như danh sách gốc;
8 bảng còn lại trong danh sách đúng và đều thiếu RLS.

## Bằng chứng cốt lõi
- App set biến session: `apps/api/src/common/services/prisma.service.ts:50`
  → `SELECT set_config('app.current_tenant', ${tenantId}, true)` (tên biến = **app.current_tenant**).
- Migration RLS duy nhất: `apps/api/prisma/migrations/20260513170000_enhance_knowledge_base_for_rag/migration.sql`
  - `:44` `ALTER TABLE "knowledge_chunks" ENABLE ROW LEVEL SECURITY;`
  - `:49,53,57,61` policy đọc **app.current_organization_id** → **mismatch** với app.
- `scripts/create-rls-policies.sql` dùng `app.current_organization_id` (vd `:31,55,82`).
- `scripts/migrations/add-chatwoot-rls-policies.sql` dùng `app.current_tenant` (vd `:14,19,39`).
- grep `ENABLE ROW LEVEL SECURITY` trên toàn bộ `apps/api/prisma/migrations/**`: CHỈ 1 hit (knowledge_chunks).

## Bảng verdict

| Bug | Mức | Verdict | Bằng chứng (file:line) |
|-----|-----|---------|------------------------|
| BUG-P8-01 | CRITICAL | **CONFIRMED** | App set `app.current_tenant` (`prisma.service.ts:50`). Migration `20260513170000/migration.sql:49,53,57,61` + `scripts/create-rls-policies.sql:31,55,82,...` đọc `app.current_organization_id`. Chỉ `add-chatwoot-rls-policies.sql` (`:14,19,...`) dùng `app.current_tenant`. → chatwoot policies khớp app; KB/migration RLS lệch → deny-all (role thường) hoặc bypass (owner). |
| BUG-P8-02 | CRITICAL | **ADJUSTED** | Migrations chỉ bật RLS cho `knowledge_chunks` (`20260513170000/migration.sql:44`). 8/9 bảng nêu trong báo cáo CÓ `organization_id` và KHÔNG có RLS: `customers`(schema:118), `jira_tickets`(818), `problems`(920), `escalations`(742), `ai_request_log`(780), `kb_query_log`(797), `sync_executions`(713), `audit_logs`(162). **Sửa danh sách:** `sla_pauses` (schema:900-912) KHÔNG có `organization_id` — scope qua `ticket_id → jira_tickets` (FK Cascade), nên RLS phải làm gián tiếp (EXISTS join) chứ không theo `organization_id`. Lõi bug (thiếu RLS) vẫn đúng. |
| BUG-P8-03 | HIGH | **CONFIRMED** | Không migration nào tạo HNSW/GIN vector index (grep `hnsw`/`GIN` trên migrations chỉ có `GIN ("tags")` ở `20260511170120/migration.sql:258`, không phải embedding/FTS). HNSW nằm ở `scripts/setup-vector-indexes.sql` (`:17,35,48,61`). `scripts/run-database-migrations.sh:9` và `setup-local-development-environment.sh:103` chỉ chạy `npx prisma migrate dev` — KHÔNG áp `.sql`. → DB mới thiếu HNSW. |
| BUG-P8-04 | HIGH | **CONFIRMED** | `scripts/setup-vietnamese-fts.sql` tạo config `vietnamese` + `unaccent` + GIN trên `knowledge_chunks` (`:5,9,32-34`). `scripts/setup-vector-indexes.sql:25-27` tạo FTS trên `knowledge_base` dùng `to_tsvector('english', content)`. `unaccent` chỉ có trong FTS script — KHÔNG có trong `docker/postgres/init-database.sql` (chỉ `vector`, `uuid-ossp`, `pg_trgm`). → 2 bảng dùng config FTS khác nhau (english vs vietnamese). |
| BUG-P8-05 | HIGH | **CONFIRMED** | `20260513125300_add_audit_logs/migration.sql`: `user_id UUID NOT NULL` (`:4`) nhưng FK chỉ có cho `organization_id` (`:33`); KHÔNG có FK `user_id → users`. Schema `AuditLog` (schema.prisma:159-181) cũng không khai relation tới User → audit row có thể orphan. |

## Ghi chú phụ (MEDIUM/LOW liên quan, đã đối chiếu nhanh)
- P8-06: `init-database.sql:11` tạo `pg_trgm`; không index nào dùng → khớp (dead infra). pgcrypto không tạo, dùng uuid-ossp (`:8`). Khớp.
- P8-12: `init-database.sql:14` `SET timezone='UTC'` chỉ session-scope. Khớp.
- Migration `20260511170120` & `20260513170000` không drift về RLS context-var: cả hai (cùng create-rls-policies.sql) đồng nhất dùng `app.current_organization_id`, chỉ chatwoot dùng `app.current_tenant` — nguồn gốc mismatch P8-01.
