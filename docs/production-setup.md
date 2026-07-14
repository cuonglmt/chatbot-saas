# Production Setup — Agent Orchestrator

**Project:** Multi-Tenant AI Chatbot SaaS
**Last Updated:** 2026-06-14
**Scope:** Cấu hình để chạy luồng orchestrator (Zalo/Chatwoot → debounce → segment →
problem match → ticket → reply) trên production.

> Tên biến dưới đây là tên **code thực sự đọc**. Một số key trong `.env.example` cũ
> đã bị lệch (Zalo, Chatwoot) — đã được đồng bộ.

Thứ tự tối thiểu để "sống": **1 → 2 → 3 → 4 → 5 → 6 (+7 nếu Zalo) → 9 → 10 → 11**.
Jira (8) là tuỳ chọn (gated — thiếu thì no-op).

---

## 1. Hạ tầng (`docker/docker-compose.yml`)
- **PostgreSQL + pgvector** — DB chính.
- **Redis 7** — Bull queue + message buffer.
- **Embedding service** (HF text-embeddings-inference :8080, `dangvantuan/vietnamese-embedding`),
  hoặc dùng Ollama / Gemini (mục 4).

## 2. Database: migration + vector index
```bash
npm run db:setup
# = prisma migrate deploy + psql scripts/*.sql
#   (extensions, functions, setup-vector-indexes.sql, RLS policies)
```
Bắt buộc để áp 2 migration mới (`*_sync_schema_with_models`, `*_add_problem_store`)
**và HNSW index `problems_embedding_idx`** (định nghĩa trong `scripts/setup-vector-indexes.sql`,
không nằm trong migration).

## 3. Core (bắt buộc)
```
NODE_ENV=production
DATABASE_URL=postgresql://…
REDIS_HOST= / REDIS_PORT= / REDIS_PASSWORD=
JWT_SECRET=…(≥32 ký tự)
JWT_REFRESH_SECRET=…          # cả hai — app KHÔNG boot nếu thiếu
CORS_ORIGIN=https://your-frontend
APP_URL=https://your-app      # dùng trong link hội thoại đính vào ticket
```

## 4. Embedding provider — bắt buộc (RAG + Problem match)
Đầu ra phải **1024 chiều** để khớp cột `vector(1024)` trong schema. Chỉ dùng **một** không gian vector
duy nhất — KHÔNG trộn provider (đường Ollama không tự fallback sang Gemini; Ollama lỗi = ném lỗi).
```
# Ollama (ưu tiên, local, không rate-limit) — model hiện tại: bge-m3 (1024d)
EMBEDDING_PROVIDER=ollama
OLLAMA_URL=http://127.0.0.1:11435   # prod: 11435 (11434 bị service khác chiếm)
OLLAMA_EMBED_MODEL=bge-m3
GEMINI_OUTPUT_DIMENSIONALITY=1024   # kiêm "expected dim" guard trong vector-search — phải khớp 1024
```
> Nếu muốn dùng Gemini làm không gian duy nhất thay Ollama: đặt `EMBEDDING_PROVIDER=gemini`,
> `GEMINI_API_KEY=…`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`, `GEMINI_OUTPUT_DIMENSIONALITY=1024`.
> Đổi model/chiều embedding là việc lớn (migration cột `vector(n)` + re-embed toàn bộ) — xem `CLAUDE.md`.

## 5. LLM provider — bắt buộc (segmentation + tier-2 router)
```
LLM_PRIMARY=groq                 # hoặc kimi / zai / openai…
LLM_GROQ_API_KEY=…
LLM_GROQ_MODEL=…                 # router CẦN model hỗ trợ tool-calling
LLM_GROQ_BASE_URL=…              # nếu provider yêu cầu
LLM_FALLBACK=                    # tuỳ chọn
# LLM_ROUTER=                    # tuỳ chọn: provider riêng cho router
LLM_ROUTER_TIMEOUT_MS=60000
```
Thiếu LLM → analyzer rơi về keyword (≈0 vấn đề) và router tắt (fallback Phase-3, 1 reply).

## 6. Chatwoot — bắt buộc cho luồng tin
```
CHATWOOT_API_BASE_URL=https://chatwoot…     # (KHÔNG phải CHATWOOT_API_URL)
CHATWOOT_API_TOKEN=…
CHATWOOT_ACCOUNT_ID=…
CHATWOOT_INBOX_ORG_MAPPING={"<inbox_id>":"<org_uuid>", …}
CHATWOOT_INBOX_SYSTEM_MAP={"<inbox_id>":"COS|STM|SWM", …}
CHATWOOT_WEBHOOK_SECRET=…                    # bắt buộc ở production (guard fail-closed)
```
**Wiring:** webhook của mỗi inbox Chatwoot → `POST https://<api>/api/v1/webhooks/chatwoot`
(events: `message_created`, `conversation_status_changed`, …), ký HMAC bằng `CHATWOOT_WEBHOOK_SECRET`.

## 7. Zalo — nếu dùng kênh Zalo
```
ZALO_APP_ID=…                ZALO_APP_SECRET=…           ZALO_OA_SECRET=…   # ký webhook
ZALO_OA_INBOX_MAP=[{"oaId":"…","inboxIdentifier":"…","chatwootInboxId":123,"system":"STM"}]
ZALO_OA_CONFIGS=[{"oaId":"…","refreshToken":"…"}]        # khởi tạo access token
```
**Wiring:**
- Zalo OA webhook → `POST /api/v1/zalo/webhook` (tin từ khách → đẩy vào Chatwoot).
- Inbox Chatwoot (Zalo) outgoing webhook → `POST /api/v1/zalo/chatwoot-hook` (reply agent/bot → Zalo).
- Token lần đầu: `POST /api/v1/zalo/init-token` (admin JWT) nếu chưa cấu hình `ZALO_OA_CONFIGS`.

## 8. Jira — tuỳ chọn (gated; thiếu `JIRA_DOMAIN` thì no-op, vẫn ghi Problem store)
```
JIRA_DOMAIN=https://…atlassian.net   JIRA_EMAIL=…   JIRA_API_TOKEN=…
JIRA_PROJECT_KEY=…   JIRA_ISSUE_TYPE=Task   JIRA_DEFAULT_PIC_ID=…
JIRA_SYSTEM_PROJECT_MAP={"default":"AM","STM":"…","COS":"…","SWM":"…"}
# Nếu project = AM (cần custom fields):
JIRA_SYSTEM_TEAM_PIC_MAP={"default":"13097"}
JIRA_DEFAULT_CATEGORY_ID=…   JIRA_DEFAULT_TICKET_TYPE_ID=…   JIRA_CUSTOM_FIELD_TEAM_PIC=…
JIRA_WEBHOOK_SECRET=…        # nếu muốn sync ngược Jira→DB
```
⚠️ **Xác nhận Jira workflow cho phép transition Done→Open** nếu muốn reopen thật sự chuyển
trạng thái issue. Nếu không có transition: DB cập nhật, Jira giữ nguyên + log cảnh báo.

## 9. Kích hoạt orchestrator
```
AI_ENABLED_INBOXES=<inbox_id_1>,<inbox_id_2>   # inbox orchestrator XỬ LÝ
                                               # scheduler 5' tự bỏ qua các inbox này (tránh tạo ticket trùng)
MESSAGE_BUFFER_ENABLED=true
MESSAGE_BUFFER_DEBOUNCE_MS=20000
MESSAGE_BUFFER_MAX_WAIT_MS=60000
MESSAGE_BUFFER_MAX_MSGS=15
AI_AUTO_REPLY_ENABLED=false        # → true KHI sẵn sàng cho bot tự trả lời
AI_CONFIDENCE_THRESHOLD=0.70
# Tinh chỉnh thêm: PROBLEM_SIM_HIGH/LOW, PROBLEM_DEDUP_DAYS, PROBLEM_MATCH_TOPK,
#                 ORCH_CONTEXT_MESSAGES, ORCHESTRATOR_MAX_ROUNDS
```
> `AI_ENABLED_INBOXES` rỗng = **không inbox nào** chạy AI (fail-closed) → bắt buộc set.

## 10. Knowledge Base
Nạp + index tài liệu KB (UI/API) để RAG có nội dung — chunk được sinh embedding (cùng
provider mục 4). Không có KB → RAG trả "không tìm thấy".

## 11. Build & chạy
```bash
npm run build                 # nest build (+ web build nếu phục vụ SPA)
node dist/apps/api/main.js    # hoặc pm2 / systemd / container
```
- Health: `GET /api/v1/health`
- Queue dashboard: `/admin/queues` (đặt `BULL_BOARD_USERNAME` / `BULL_BOARD_PASSWORD`)
- Metrics: `/api/v1/metrics` (bảo vệ bằng `METRICS_API_KEY`)

## 12. Smoke verify
1. Gửi 2–3 tin Zalo liên tiếp → Bull Board: **một** job `process-message` (batch) sau ~`DEBOUNCE_MS`.
2. Log `OrchestratorService` hiện `→ N issue(s)`; bảng `problems` có bản ghi; `jira_tickets` có ticket (nếu Jira bật).
3. Gửi lại đúng vấn đề cũ (đã đóng) → Problem chuyển `reopened`.
4. Bật `AI_AUTO_REPLY_ENABLED=true` → bot gửi phản hồi gộp về đúng kênh.

> Có thể chạy harness E2E (DB thật, stub LLM) để xem output từng agent:
> `ORCH_E2E=1 DATABASE_URL=… npx jest orchestrator.e2e.spec.ts`

---

Tham chiếu thiết kế: `docs/agent-orchestrator-design.md`. Changelog: `docs/project-changelog.md` (0.8.0).
