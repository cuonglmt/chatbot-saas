# Review PRD — Multi-Tenant AI Chatbot SaaS

> **Mục đích tài liệu:** Đây là **bản PRD hợp nhất dùng làm chuẩn (review charter)** để các reviewer (subagent) đối chiếu code thực tế với *yêu cầu sản phẩm và ràng buộc kiến trúc*. Mỗi reviewer được giao một **phần (partition)** của codebase và phải đánh giá phần đó **so với tài liệu này**.
>
> **Nguồn:** Tổng hợp từ `docs/project-overview-pdr.md`, `docs/system-architecture.md`, `docs/agent-orchestrator-design.md`, memory thiết kế orchestrator, và cấu trúc code thực tế (git tree).
>
> **Phiên bản:** 1.1 — 2026-06-20 (bổ sung: vòng học KB, prefix embedding, trạng thái go-live trial). Cách SSH/deploy lên Mac mini: xem `CLAUDE.md`.

---

## 1. Tầm nhìn & Bối cảnh sản phẩm

Hệ thống **chatbot AI đa khách hàng (multi-tenant)** tự động tiếp nhận và phản hồi tin nhắn hỗ trợ khách hàng đến từ **Zalo OA**, đi qua **Chatwoot** làm omnichannel inbox, dùng **RAG** (hybrid vector + full-text) trên knowledge base tiếng Việt để sinh câu trả lời, và **escalate sang nhân viên / tạo ticket Jira** khi cần.

**Mục tiêu kinh doanh:**
- Tự động hóa 70–80% câu hỏi khách hàng.
- Giảm thời gian phản hồi đầu (FRT) xuống < 5 giây cho luồng auto-reply.
- Scale tới 85+ khách hàng / 180+ nhóm Zalo OA (hiện Phase A: ~20 org / 108 dept).

**Người dùng:**
- *Khách hàng cuối*: nhắn qua Zalo OA.
- *Nhân viên (agent/admin/viewer)*: dùng Chatwoot UI + dashboard web nội bộ để giám sát, xử lý, quản lý KB, xem SLA/analytics.

---

## 2. Stack công nghệ (ràng buộc)

| Lớp | Công nghệ | Ghi chú |
|-----|-----------|---------|
| Backend | NestJS 10 + TypeScript 5 | DI, guards, modules, interceptors |
| ORM | Prisma 5 | PostgreSQL, type-safe |
| DB | PostgreSQL 15 + pgvector 0.8.x | vector(768), HNSW, GIN full-text |
| Queue | Bull 4 + Redis 7 | ai-response/ai-send/escalation, message-buffer |
| Tenant ctx | nestjs-cls (AsyncLocalStorage) | propagate organizationId |
| Embedding | vietnamese-embedding (768-dim) / Ollama / Gemini | self-host hoặc provider |
| LLM | Gemini 2.0 Flash / OpenAI-compatible (tool-calling cho router) | LLM_PRIMARY/LLM_FALLBACK |
| Frontend | React + Vite + TanStack Router + TanStack Query + shadcn/ui + Tailwind | `apps/web` |

---

## 3. Kiến trúc tổng thể

```
Zalo OA ──webhook──► NestJS (zalo-webhook) ──► push từng msg lên Chatwoot
                                                      │
Chatwoot ──webhook(message_created)──► chatwoot-webhook.service
                                                      │ (debounce theo conversationId, Redis buffer + Bull delayed flush)
                                                      ▼
                                          ai-message.processor (batch messageIds[])
                                                      ▼
                                        OrchestratorService (2-tier)
        ┌──────────────── Tier 1 (deterministic) ──────────────────┐
        │ ConversationAnalyzer → ProblemMatch (pgvector) → action  │
        │ (new ticket / append / reopen) → ChatService RAG reply   │
        └───────────────────────────────────────────────────────────┘
        ┌──────────────── Tier 2 (LLM router) ─────────────────────┐
        │ chỉ khi Tier 1 mơ hồ / 0 problem: function-calling tools  │
        │ answerFromKb / getTicketStatus / escalateToHuman / smalltalk│
        └───────────────────────────────────────────────────────────┘
                                                      ▼
                          send qua Chatwoot (gated AI_AUTO_REPLY_ENABLED + confidence)
                          hoặc gắn label needs-agent (escalate)
```

**Nguyên tắc kiến trúc bắt buộc (review phải kiểm):**
1. **Multi-tenancy**: mọi truy vấn dữ liệu phải scoped theo `organizationId`. RLS ở DB + context ở app (nestjs-cls). **Không được rò rỉ cross-tenant.**
2. **Xử lý bất đồng bộ**: việc nặng (AI) chạy qua Bull queue, webhook trả nhanh (<100ms).
3. **Event-driven & idempotent**: webhook phải chống xử lý trùng (message_id / signature).
4. **Bảo mật webhook**: HMAC-SHA256 cho Chatwoot & Jira; MAC cho Zalo.
5. **Fail-open có kiểm soát**: lỗi tầng AI/integration không được làm sập luồng nhận tin; degrade graceful.
6. **Tách module theo domain**: mỗi domain một module NestJS riêng.

---

## 4. Yêu cầu chức năng theo domain (dùng để review)

### 4.1 Auth & Multi-tenancy (`modules/auth`, `modules/users`, `common`)
- JWT HS256, access token ~15m + refresh token ~7d. Password bcrypt (cost ≥ 12).
- RBAC 3 vai trò: `admin` (toàn quyền org), `agent` (xử lý hội thoại, tạo KB), `viewer` (read-only).
- Enforcement nhiều tầng: route guard (`@Roles`), service-layer check, RLS ở DB.
- Tenant context middleware (`nestjs-cls`) trích `organizationId` từ JWT và set `app.current_organization_id` cho RLS.
- Audit log mọi thao tác thay đổi dữ liệu (`audit-log.service`).
- API-key guard cho integration/metrics endpoints.
- **Tiêu chí:** không có endpoint thiếu guard; không leak password_hash trong response/log; refresh-token rotation an toàn; tenant filter không bypass được.

### 4.2 AI Engine, RAG & Knowledge Base (`ai-engine`, `modules/rag`, `modules/knowledge-base`)
- **RAG hybrid search**: ~70% vector cosine (pgvector HNSW) + ~30% full-text (GIN, tiếng Việt).
- Embedding 768-dim, có preprocessing tiếng Việt; sinh embedding qua queue/batch, retry.
- Chunking KB theo strategy nhất quán; lưu `knowledge_base_chunks` với embedding.
- `ChatService`: lắp context từ search result → prompt → sinh trả lời; **fallback khi confidence thấp** ("chưa có thông tin"), không hallucinate.
- `ConversationAnalyzerService`: trích nhiều "issue" từ hội thoại (multi-issue extraction) — dùng cho segmentation của orchestrator.
- KB CRUD + **visibility** (private/team/public) + RBAC; full-text + version tracking + source (notion/learned/manual).
- **Embedding (Ollama nomic-embed-text)**: BẮT BUỘC prefix theo tác vụ (`search_query:` cho query, `search_document:` cho doc) — `EmbeddingGenerationService.applyNomicPrefix`, cờ `OLLAMA_EMBED_PREFIX`. Đổi cờ ⇒ re-embed toàn bộ (`scripts/reembed-all.ts`). Chunk embedding ghi bằng raw `::vector` (Prisma bỏ cột `Unsupported`).
- **Vòng học tri thức (learning loop)** (`KnowledgeLearningService`, cờ `KB_LEARNING_ENABLED`): khi agent người trả lời conv có label `needs-agent`, bắt cặp (câu hỏi khách mới nhất → câu trả lời) thành **KB draft** (`sourceType='learned'`, `processingStatus='draft'`, `isActive=false` → RAG chưa thấy). Admin duyệt tại `/knowledge-learning` → index (chunk+embed) → RAG dùng được. Tái dùng bảng `knowledge_base` (không migration).
- **Tiêu chí:** confidence threshold đúng & cấu hình được (lưu ý: prefix nomic nén thang điểm → cần canh lại ngưỡng); draft learned không lọt vào RAG trước khi duyệt; search có lọc theo org/dept/system (system = phần tử trong `tags`); không trả nội dung cross-tenant; không hallucinate khi confidence thấp.

### 4.3 Orchestrator, Problem Store & Queue (`orchestrator`, `modules/problems`, `queue`, `scheduler`)
- **Orchestrator 2-tier** như mục 3. Tier 1 deterministic; Tier 2 LLM-router function-calling chỉ khi mơ hồ/0 problem.
- **Problem store** (`Problem` entity, embedding 768): dedup/reopen bằng pgvector cosine + customerId + recency window + ref-code.
  - Quyết định (`decide()`): refcode > vector ≥ simHigh; vùng xám → problem mới; open/reopened → append+comment; closed/resolved → reopen.
- Action thực thi: new = tạo Jira ticket + store.create + linkTicket; append = recordOccurrence + addComment; reopen = markReopened + update + addComment.
- Gửi reply gated bởi `AI_AUTO_REPLY_ENABLED` + ngưỡng confidence; nếu không thì label `needs-agent`.
- **Queue**: `ai-message.processor` nhận `messageIds[]` (batch sau debounce); cấu hình retry/backoff; xử lý lỗi không làm chết job loop.
- **Scheduler**: `ticket-scheduler` không tạo trùng — bỏ qua các conversation thuộc inbox mà orchestrator đã sở hữu (`AI_ENABLED_INBOXES`).
- **Tiêu chí:** không double-create ticket (orchestrator vs scheduler); reopen graceful no-op khi Jira thiếu transition; vector write dùng raw `::vector`; không có race trên debounce flush; không vòng lặp reschedule vô hạn.

### 4.4 Chatwoot & Zalo Integrations (`integrations/chatwoot`, `integrations/zalo`, `integrations/n8n`)
- **Chatwoot webhook**: verify HMAC-SHA256 (`chatwoot-signature.guard`); xử lý `message_created`, `conversation_updated`, `contact_updated`; **idempotent**; trả 200 < 100ms.
- **Debounce/Message buffer** (`message-buffer.service` + `.processor`): Redis LIST = nguồn sự thật, Bull delayed job tự revalidate (wakeup), Lua atomic append/drain; window ~20s chat, cap ~60s/~15 msg; chỉ inbox trong allowlist `AI_ENABLED_INBOXES` mới kích hoạt orchestrator; **fail-open** về single job.
- Upsert contact/conversation/message; lưu **attachment thật** (multipart upload) thay vì placeholder `[Hinh anh]`.
- **Chatwoot sync** (full/incremental): lock chống chạy trùng (`sync-lock`), lịch sử sync (`sync-history`).
- **Zalo**: webhook controller nhận tin/ảnh; bridge đẩy từng message + attachment lên Chatwoot; quản lý OA access token (`zalo-token.service`).
- **Tiêu chí:** signature verify đúng & timing-safe; không mất tin (idempotency + buffer atomic); token Zalo refresh an toàn, không log secret; sync không nhân đôi dữ liệu.

### 4.5 Jira Integration (`integrations/jira`)
- Ticket CRUD qua Jira REST v3 (Basic Auth email+token). Lưu `jira_tickets` (multi-tenant).
- **Trigger tự động**: escalated status hoặc confidence thấp → tạo ticket; chống trùng theo conversationId (unique org+conversation).
- **Webhook sync 2 chiều** (`jira-webhook.service`): verify HMAC; cập nhật status/assignee; track time (timeRaised/timeResponse/timeCompleted); trả 200 chống retry.
- Field mapper, batch create, query/list có pagination (≤100), RBAC, audit log.
- **Tiêu chí:** không tạo ticket trùng; signature verify; update graceful khi thiếu transition; không leak credential; tenant isolation ở mọi query.

### 4.6 Business Modules — SLA, Analytics, Org (`modules/{customers,departments,escalations,sla-policies,sla-risk,analytics,asm-workload}`, `admin`, `monitoring`, `health`)
- **SLA**: policy theo priority (critical/high/medium/low) với FRT/RT; business-hours util; tính breach realtime; pause SLA; risk panel.
- **Analytics**: metrics hội thoại, bot performance, SLA compliance, ticket, KB usage, workload; export; query theo org/dept + date range.
- **Customers/Departments/Escalations**: CRUD, soft-delete, assign ASM, auto-escalation theo reason.
- **Admin dashboard metrics**, **monitoring** (Prometheus metrics + queue health + alert Slack/email), **health** endpoints.
- **Tiêu chí:** mọi query scoped org; tính toán SLA/business-hours đúng (timezone, ranh giới ngày); analytics query không N+1 / không full scan; metrics endpoint có API-key guard.

### 4.7 Frontend (`apps/web`)
- React + TanStack Router (file-based routes `_authenticated/*`) + TanStack Query; shadcn/ui.
- `lib/api-client.ts` + `auth-context.tsx`: gắn JWT, refresh token, xử lý 401; `api-types.ts` khớp DTO backend.
- Các trang: dashboard, conversations, tickets, kb, sla, analytics/reports, customers, departments, users, escalations, scheduler, triggers, sync, ai-monitoring, flow-test, playground.
- **Tiêu chí:** type-safe với API; không hardcode secret/token; xử lý loading/error/empty state; route guard `_authenticated`; không lẫn `mock-api`/`mock-ops` vào luồng thật ở prod; a11y cơ bản.

### 4.8 Data Layer (`apps/api/prisma`, `scripts`, `docker/postgres`)
- `schema.prisma` (~958 dòng): tất cả model multi-tenant có `organizationId`; quan hệ + index đúng; cột `Unsupported("vector(768)")` cho embedding.
- Migrations theo thứ tự, **không drift** so với schema; HNSW/GIN index nằm trong `scripts/setup-vector-indexes.sql` theo convention; RLS policies; unique org+conversation cho jira_tickets.
- Seed, import KB scripts, re-embed scripts.
- **Tiêu chí:** migration khớp schema (không có thay đổi schema chưa migrate); index phục vụ truy vấn nóng (org_id, conversation_id, jiraIssueKey, embedding); RLS bật trên bảng tenant-scoped; không có FK/unique gây double-create.

---

## 5. Yêu cầu phi chức năng (NFR)

| Hạng mục | Mục tiêu |
|----------|----------|
| API response p95 | < 200ms |
| RAG search p95 | < 50ms |
| Bot response e2e | < 2s |
| Webhook xử lý | < 100ms (trả 200, việc nặng async) |
| Multi-tenant | Zero cross-tenant access |
| Test coverage | ≥ 80% service layer (mục tiêu) |
| Uptime | 99% (nội bộ) |
| Bảo mật | Secrets chỉ trong env; không log dữ liệu nhạy cảm; signature mọi webhook; rate limit endpoint public |
| Auto-response rate | ≥ 70% |

---

## 6. Rubric review (mọi reviewer áp dụng cho phần của mình)

Mỗi reviewer đánh giá phần được giao theo các trục sau, **gắn mức độ** cho từng phát hiện: `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` / `INFO`.

1. **Correctness / Bugs** — logic sai, edge case, null/undefined, race condition, lỗi async/await, lỗi xử lý lỗi (nuốt exception sai chỗ).
2. **Security** — auth/authz thiếu, leak secret/PII, injection (SQL/raw query), thiếu signature verify, IDOR, CORS/headers.
3. **Multi-tenancy** — truy vấn thiếu `organizationId`, bypass RLS, context không propagate, rò rỉ cross-tenant.
4. **Alignment với PRD** — code có đúng yêu cầu mục 4/5 không? Thiếu/thừa so với spec? Hành vi lệch thiết kế?
5. **Performance** — N+1, full scan, thiếu index, gọi mạng đồng bộ trong webhook, payload lớn, thiếu pagination.
6. **Maintainability / Reuse / Simplify** — trùng lặp, hàm quá dài, magic number, thiếu type, dead code, naming.
7. **Tests** — vùng nào thiếu test, test có ý nghĩa không.

**Định dạng output của mỗi reviewer:** ghi file `reviews/<tên-phần>.md` gồm:
- Tóm tắt 3–6 dòng về tình trạng phần đó.
- Bảng/danh sách findings: `[MỨC ĐỘ] file:line — mô tả — đề xuất sửa`.
- Top 3 rủi ro lớn nhất.
- Câu hỏi mở / chỗ cần chủ dự án xác nhận.

Và trả về (trong message cuối) một **bản tóm tắt ngắn** liệt kê số findings theo mức độ + 3 vấn đề nghiêm trọng nhất.

---

## 7. Phân chia codebase (8 phần)

| # | Phần | Phạm vi đường dẫn |
|---|------|-------------------|
| P1 | Auth, Multi-tenancy & Core Infra | `apps/api/src/modules/auth/**`, `modules/users/**`, `common/**`, `app.module.ts`, `main.ts`, `modules/health/**` |
| P2 | AI Engine, RAG & Knowledge Base | `apps/api/src/ai-engine/**`, `modules/rag/**`, `modules/knowledge-base/**` |
| P3 | Orchestrator, Problem Store & Queue | `apps/api/src/orchestrator/**`, `modules/problems/**`, `queue/**`, `scheduler/**` |
| P4 | Chatwoot & Zalo Integrations | `apps/api/src/integrations/chatwoot/**`, `integrations/zalo/**`, `integrations/n8n/**` |
| P5 | Jira Integration | `apps/api/src/integrations/jira/**` |
| P6 | Business Modules (SLA/Analytics/Org/Monitoring) | `apps/api/src/modules/{customers,departments,escalations,sla-policies,sla-risk,analytics,asm-workload}/**`, `admin/**`, `monitoring/**` |
| P7 | Frontend | `apps/web/src/**` |
| P8 | Data Layer | `apps/api/prisma/**`, `apps/api/scripts/**`, `docker/postgres/**` |

---

## 8. Trạng thái hiện tại (tham chiếu, 2026-06-20)

**Đã chạy thật & verify end-to-end trên prod (Mac mini):**
- 4 phase orchestrator + luồng Zalo→Chatwoot→buffer→orchestrator→Jira đã thông (ticket thật được tạo).
- Loạt fix khi đưa lên prod: chữ ký Zalo (raw body); webhook Chatwoot nhận `@Body() any` (global strict pipe trước đó 400 mọi payload thật); chuẩn hoá payload thật (`inbox_id`/contact/message/account_id); bridge tái dùng contact+conversation (agent API) để **gom cụm**; orchestrator segment **chỉ cụm vừa flush** (không re-segment → hết double-create).
- **Vòng học KB** đã ship + verify (script `scripts/verify-learning-loop.ts`).
- 2 bug embedding đã sửa: ghi `::vector` bằng raw SQL (master từng hỏng toàn bộ KB indexing); prefix nomic + re-embed toàn bộ (`scripts/reembed-all.ts`).

**Đang ở trạng thái go-live TRIAL (có kiểm soát):** `AI_ENABLED_INBOXES=10` (SWM), `KB_LEARNING_ENABLED=true`, `AI_AUTO_REPLY_ENABLED=false`, `SCHEDULER_ENABLED=false` → tạo ticket + escalate + học, **bot chưa trả lời khách**.

**Việc còn lại / theo dõi (reviewer & ops):**
- **Canh lại ngưỡng confidence** theo thang điểm mới (sau prefix nomic) bằng data query thật → điều kiện để bật `AI_AUTO_REPLY_ENABLED`.
- **Hybrid search** (vector + FTS, `HybridSearchService`) đã có nhưng answer-path chỉ dùng pure vector → recall từ khoá/mã đơn còn bỏ phí.
- **Group chat**: gom cụm theo từng người (sender = contact), chưa theo chủ đề-nhóm.
- Embedding nomic yếu với tiếng lóng/viết tắt tiếng Việt.
- Bảo mật: rotate secrets từng lộ trong git history (vụ `Creden.md`).
- Reviewer cần phân biệt: *thiếu thật trong code* vs *chỉ cần cấu hình ops*.
