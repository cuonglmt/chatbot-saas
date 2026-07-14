# Review P8 — Data Layer (Prisma schema + migrations + scripts + docker)

> Phạm vi: `apps/api/prisma/**`, `apps/api/scripts/**`, `docker/postgres/**`, `docker/docker-compose.yml`, cùng các script SQL liên quan ở `scripts/**` (setup-vector-indexes / setup-vietnamese-fts / create-rls-policies). Đối chiếu chuẩn `docs/REVIEW-PRD.md` mục 3, 4.8, 5, 6.
> Review READ-ONLY — không sửa code/schema/migration.

## Tóm tắt tình trạng

Schema Prisma (~958 dòng) khá hoàn chỉnh: mọi model tenant-scoped đều có `organizationId` + index trên `organization_id`, quan hệ/FK đúng, cột embedding dùng `Unsupported("vector(768)")` ở 4 model (KnowledgeBase, KnowledgeChunk, LearnedResponse, Problem), và unique `(organization_id, conversation_id)` cho `jira_tickets` chống double-create đã có. Migration chuỗi 11 file khớp tốt với schema, gần như không drift cấu trúc. **Điểm yếu nghiêm trọng nhất nằm ở lớp RLS và cách áp index/FTS:** (1) RLS chỉ được bật trên ~13 bảng cũ và **bỏ sót toàn bộ bảng tenant-scoped mới** (`customers`, `jira_tickets`, `problems`, `escalations`, `ai_request_log`, `kb_query_log`, `sync_executions`, `audit_logs`, `sla_pauses`); (2) file RLS chính (`create-rls-policies.sql`) dùng biến session `app.current_organization_id`, trong khi app thực tế set `app.current_tenant` (prisma.service.ts:50) → policy không bao giờ khớp; (3) HNSW/GIN vector index, Vietnamese FTS config và RLS **không nằm trong migration Prisma**, không được script migration nào tự động chạy → môi trường mới sẽ thiếu index/RLS nếu không có thao tác ops thủ công.

Đây là các vấn đề thật trong code/cấu hình hạ tầng (không phải "chỉ cần đặt key ops"), trực tiếp ảnh hưởng tới ràng buộc kiến trúc bắt buộc #1 (zero cross-tenant) và NFR RAG p95 < 50ms.

---

## Findings

### CRITICAL

**[CRITICAL] RLS chưa bật trên các bảng tenant-scoped mới — rò rỉ cross-tenant ở DB layer**
`scripts/create-rls-policies.sql` + `scripts/migrations/add-chatwoot-rls-policies.sql` + migration `20260513170000` (chỉ bật RLS cho `knowledge_chunks`).
- RLS được `ENABLE` cho: `knowledge_base, conversations, messages, learned_responses, sla_tracking, departments, users, notion_sync_logs, knowledge_chunks, chatwoot_contacts, chatwoot_conversations, chatwoot_messages, attachments`.
- **Không có RLS** trên: `customers`, `jira_tickets`, `problems`, `escalations`, `ai_request_log`, `kb_query_log`, `sync_executions`, `audit_logs`, `sla_pauses` — tất cả đều chứa `organization_id` và dữ liệu nhạy cảm (ticket Jira, problem + embedding, khách hàng, audit). Vi phạm trực tiếp PRD mục 3 #1 và 4.8 ("RLS bật trên bảng tenant-scoped").
- Đề xuất: tạo migration RLS bổ sung `ENABLE ROW LEVEL SECURITY` + policy `organization_id = current_setting(...)::uuid` cho 9 bảng trên; với `messages`/`sla_pauses` (không có org_id trực tiếp) dùng EXISTS join như policy messages hiện có.

**[CRITICAL] Sai tên biến session RLS — policy chính không khớp context app set**
`apps/api/src/common/services/prisma.service.ts:50` set `app.current_tenant`; nhưng `scripts/create-rls-policies.sql` (toàn bộ policy: kb_org_isolation, conv_org_isolation, user_org_isolation, ...) và migration `20260513170000_enhance_knowledge_base_for_rag/migration.sql:47-61` (knowledge_chunks) đều đọc `app.current_organization_id`.
- Hệ quả: với role thường (không BYPASSRLS), `current_setting('app.current_organization_id', true)` trả NULL → `organization_id = NULL` luôn false → **deny-all** (mọi truy vấn rỗng), hoặc nếu app chạy bằng owner/superuser thì RLS bị bỏ qua hoàn toàn → **không cô lập gì**. Chỉ nhóm policy chatwoot (`add-chatwoot-rls-policies.sql`) dùng đúng `app.current_tenant`.
- Đề xuất: thống nhất một tên biến (khuyến nghị `app.current_tenant` để khớp app) trên toàn bộ file RLS + migration knowledge_chunks; hoặc đổi prisma.service.ts cho khớp. Bổ sung test `test_rls_isolation()` chạy được bằng đúng biến.

### HIGH

**[HIGH] HNSW / GIN vector index không nằm trong migration & không được tự động áp**
`scripts/setup-vector-indexes.sql` (HNSW cho knowledge_base, knowledge_chunks, learned_responses, problems) — file CÓ TỒN TẠI (PRD ghi đường dẫn `scripts/setup-vector-indexes.sql`, đúng repo-root, KHÔNG ở `apps/api/scripts/`).
- Không migration Prisma nào tạo các index này; `scripts/run-database-migrations.sh:9` và `scripts/setup-local-development-environment.sh:103` chỉ chạy `prisma migrate dev`. Vector index, FTS config (`scripts/setup-vietnamese-fts.sql`) và RLS phải chạy psql thủ công.
- Hệ quả: DB mới (CI/staging/prod tự động) sẽ thiếu HNSW → vector search dùng seq scan → không đạt RAG p95 < 50ms (NFR mục 5), và thiếu cả RLS (xem CRITICAL). Đây là drift "schema runtime vs migration" thực tế.
- Đề xuất: thêm step áp các .sql này vào script migration/CI (idempotent — các file đã `DROP INDEX IF EXISTS` / `CREATE ... IF NOT EXISTS`), hoặc đưa thành raw-SQL migration Prisma.

**[HIGH] Vietnamese FTS config & GIN index không khớp giữa schema search và setup**
- `scripts/setup-vietnamese-fts.sql` tạo text search config `vietnamese` (COPY=simple + unaccent), extension `unaccent`, và GIN index `knowledge_chunks_content_fts_idx ON to_tsvector('vietnamese', content)`.
- Nhưng `scripts/setup-vector-indexes.sql:25-27` lại tạo FTS index trên `knowledge_base` dùng `to_tsvector('english', content)` — KHÔNG dùng config `vietnamese`. PRD 4.2 yêu cầu full-text tiếng Việt (GIN). Hai file mâu thuẫn về ngôn ngữ và bảng đích.
- `unaccent` extension chỉ được tạo trong FTS script (không trong `docker/postgres/init-database.sql`), nên nếu chỉ chạy vector-index script thì FTS tiếng Việt không hoạt động.
- Đề xuất: thống nhất dùng `vietnamese` config cho cả knowledge_base và knowledge_chunks; thêm `CREATE EXTENSION unaccent` vào init-database.sql; gộp việc tạo FTS vào luồng migration tự động.

**[HIGH] `add_audit_logs` không tạo FK `user_id → users` (orphan refs có thể tồn tại)**
`apps/api/prisma/migrations/20260513125300_add_audit_logs/migration.sql` chỉ tạo FK `organization_id`, không có FK cho `user_id`. Schema (`AuditLog`, schema.prisma:159-182) cũng không khai báo relation tới User (chỉ index `@@index([userId])`).
- Hệ quả: audit log có thể trỏ tới user không tồn tại; khi user bị xoá (User org cascade) audit row vẫn giữ `user_id` mồ côi. Với audit trail bảo mật, đây là điểm yếu integrity.
- Đề xuất: cân nhắc thêm relation + FK `ON DELETE SET NULL` (hoặc giữ chủ ý "immutable audit" nhưng ghi rõ trong comment). Cần chủ dự án xác nhận chủ ý.

### MEDIUM

**[MEDIUM] `pg_trgm` được tạo nhưng không có index nào dùng; `pgcrypto` không tạo (chấp nhận được)**
`docker/postgres/init-database.sql:11` tạo `pg_trgm` nhưng không index trigram nào tồn tại trong schema/scripts → extension thừa (dead infra). `pgcrypto` không được tạo — chấp nhận được vì UUID dùng `uuid_generate_v4()` (uuid-ossp), không dùng `gen_random_uuid()`. Đề xuất: bỏ pg_trgm nếu không dùng, hoặc thêm trigram index cho fuzzy search nếu có nhu cầu.

**[MEDIUM] RLS/FTS/vector setup không idempotent đồng bộ giữa các môi trường — nguy cơ "đã chạy ở dev, quên ở prod"**
Vì các bước này tách rời migrate (xem HIGH), không có cơ chế đảm bảo prod đã áp. `docs/migration-guide.md` có ghi `psql -f scripts/create-rls-policies.sql` nhưng là thao tác thủ công, dễ sót. Đề xuất: một lệnh `db:setup` duy nhất (PRD agent-orchestrator-design.md:395 đã nhắc tới `npm run db:setup`) gói migrate deploy + 3 file SQL; verify bằng `test_rls_isolation()`.

**[MEDIUM] `re-embed-with-context.ts` dùng Ollama `nomic-embed-text` (768-dim) — khớp vector(768) nhưng khác model với import**
`apps/api/scripts/re-embed-with-context.ts:21` mặc định `nomic-embed-text`; `apps/api/scripts/import-notion-kb.ts:56` dùng Gemini `text-embedding-004`. Cả hai đều 768-dim (khớp cột), nhưng trộn hai không gian embedding khác nhau trong cùng bảng `knowledge_chunks` sẽ làm cosine similarity vô nghĩa nếu chạy lẫn lộn. Script re-embed ghi đúng `::vector` raw (dòng 95) — tốt. Đề xuất: ghi rõ ràng buộc "toàn bộ KB phải embed cùng một model/provider", hoặc lưu `embedding_model` vào metadata để chặn trộn.

**[MEDIUM] FK Organization → jira_tickets dùng RESTRICT (mặc định Prisma) trong khi các quan hệ org khác CASCADE**
`jira_tickets_organization_id_fkey` = `ON DELETE RESTRICT` (migration `20260513191638`, không đổi ở migration sau); schema `JiraTicket.organization` không khai báo `onDelete` → Prisma default RESTRICT. Khớp migration (không drift), nhưng lệch convention: xoá Organization sẽ bị chặn nếu còn ticket, trong khi customers/problems/escalations cascade. Đề xuất: xác nhận chủ ý (giữ ticket khi xoá org là hợp lý cho audit, nhưng nên đồng nhất & ghi chú).

### LOW

**[LOW] Trường deprecated còn trong schema/DB:** `knowledge_base.content_chunks` (TEXT[]) và `knowledge_base.embedding vector(768)` được đánh dấu "Deprecated, will remove" (schema.prisma:199-201) nhưng vẫn có HNSW index `idx_kb_embedding_hnsw` trên nó (setup-vector-indexes.sql:17). Tốn dung lượng/bảo trì khi đã chuyển sang `knowledge_chunks`. Đề xuất: lên kế hoạch drop sau khi migrate dữ liệu, gỡ index kèm theo.

**[LOW] `docker-compose.yml` dùng image `ankane/pgvector:latest`** (docker-compose.yml:6) — `latest` không pin version + repo `ankane/pgvector` đã ngừng cập nhật (đổi sang `pgvector/pgvector`). PRD yêu cầu pgvector 0.8.x. Đề xuất: pin tag cụ thể (vd `pgvector/pgvector:0.8.0-pg15`) để khớp NFR HNSW (HNSW cần pgvector ≥ 0.5).

**[LOW] `init-database.sql` ép `SET timezone='UTC'`** (dòng 14) chỉ ảnh hưởng session chạy init, không phải DB default — vô hại nhưng gây hiểu nhầm. Cột đều `TIMESTAMPTZ` nên OK. Đề xuất: dùng `ALTER DATABASE ... SET timezone` nếu muốn cố định, hoặc bỏ.

**[LOW] `Problem.conversationId` không có FK (chủ ý)** — schema.prisma:922 ghi rõ "plain column, no FK (avoids Conversation vs ChatwootConversation ambiguity)". Index có (`problems_conversation_id_idx`). Chấp nhận được; chỉ lưu ý không có ràng buộc tham chiếu.

### INFO

- Migration chuỗi 11 file đúng thứ tự thời gian, `migration_lock.toml` = postgresql, không phát hiện drift cấu trúc bảng/cột so với schema (đã đối chiếu từng bảng: customers, escalations, ai_request_log, kb_query_log, sla_pauses, problems, jira_tickets mở rộng, knowledge_base.customer_id đều có migration tương ứng).
- Unique chống double-create ticket OK: `unique_org_conversation` (migration `20260518110000`) sau đó rename → `jira_tickets_organization_id_conversation_id_key` (migration `20260613145002:217`). Khớp schema `@@unique([organizationId, conversationId])`. Lưu ý semantics NULL: `conversation_id NULL` được PostgreSQL coi là distinct → nhiều ticket NULL-conversation cho cùng org vẫn cho phép (đúng như comment migration).
- Index phục vụ truy vấn nóng đầy đủ: `organization_id` (mọi bảng), `conversation_id`, `jira_issue_key`, `customer_id`, `status`, `last_seen_at` (problems), `created_at DESC` (messages/chatwoot_messages/sla_tracking). Embedding index có trong setup-vector-indexes.sql (HNSW cosine, m=16, ef_construction=64).
- Embedding ghi raw `::vector` đúng ở cả import-notion-kb.ts:186 và re-embed-with-context.ts:95 (khớp PRD 4.3 "vector write dùng raw ::vector").
- Extension trong `init-database.sql`: `vector`, `uuid-ossp`, `pg_trgm` (KHÔNG có pgcrypto, KHÔNG có unaccent). Migration init cũng `CREATE EXTENSION vector` + `uuid-ossp`.

---

## Top 3 rủi ro lớn nhất

1. **Mismatch biến session RLS (`app.current_tenant` vs `app.current_organization_id`)** — toàn bộ policy trong `create-rls-policies.sql` + knowledge_chunks không khớp context app set ở `prisma.service.ts:50`. RLS chính hoặc deny-all hoặc vô hiệu, phá vỡ cam kết zero cross-tenant.
2. **Thiếu RLS trên 9 bảng tenant-scoped mới** (`jira_tickets`, `problems`, `customers`, `escalations`, `audit_logs`, `ai_request_log`, `kb_query_log`, `sync_executions`, `sla_pauses`) — dữ liệu ticket/khách hàng/problem có thể rò rỉ cross-tenant ở DB layer.
3. **HNSW/GIN/FTS/RLS không nằm trong migration & không được script nào tự áp** — môi trường mới triển khai bằng `prisma migrate` sẽ thiếu vector index (RAG chậm, vi phạm p95<50ms) và thiếu RLS; phụ thuộc hoàn toàn thao tác psql thủ công.

---

## Câu hỏi mở / cần chủ dự án xác nhận

1. App chạy DB bằng role nào? Nếu là owner/superuser thì RLS đang bị BYPASS hoàn toàn bất kể policy — cần role riêng không-BYPASSRLS để RLS có hiệu lực thực sự.
2. Tên biến session chuẩn cuối cùng là `app.current_tenant` hay `app.current_organization_id`? (Cần thống nhất một chiều.)
3. `audit_logs.user_id` không FK là chủ ý "immutable audit" hay thiếu sót?
4. FK `Organization → jira_tickets` RESTRICT có chủ ý giữ ticket khi xoá org không?
5. KB có cam kết dùng MỘT model embedding duy nhất không? (import dùng Gemini text-embedding-004, re-embed dùng Ollama nomic-embed-text — cùng 768d nhưng khác không gian vector.)
6. Có dự định gỡ `knowledge_base.embedding`/`content_chunks` deprecated + index liên quan không?
