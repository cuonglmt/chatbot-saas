# CLAUDE.md

Hướng dẫn cho Claude Code khi làm việc trong repo này. Đọc kỹ phần **Deploy** trước khi đụng tới production.

## Dự án

Chatbot AI đa khách hàng (multi-tenant): **Zalo OA → Chatwoot → orchestrator (RAG + ticket) → Jira**, dashboard web nội bộ. Chi tiết sản phẩm/kiến trúc: `docs/REVIEW-PRD.md`, `docs/agent-orchestrator-design.md`, `docs/system-architecture.md`.

- **Backend** `apps/api` — NestJS 10 + Prisma 5 + PostgreSQL/pgvector + Bull/Redis + nestjs-cls (tenant context).
- **Frontend** `apps/web` — React + Vite + TanStack Router (file-based `_authenticated/*`) + TanStack Query + shadcn/ui. `lib/api-client.ts` gắn JWT.
- API serve luôn `apps/web/dist` ở root + SPA fallback (`apps/api/src/main.ts`).

## Lệnh thường dùng (local)

| Việc | Lệnh |
|---|---|
| Build API | `npm run build` (nest/webpack → `dist/`) |
| Build web | `npm run web:build` (`cd apps/web && tsc --noEmit && vite build`) |
| Test | `npm test` |
| Prisma generate | `npm run prisma:generate` |
| ts-node script | `npx ts-node -r tsconfig-paths/register apps/api/src/scripts/<x>.ts` |

> **Web routes là generated**: `tsc` chạy trước `vite build`; route mới chưa có trong `routeTree.gen.ts` sẽ làm `tsc` fail. Chạy `npx vite build` một lần để regenerate `routeTree.gen.ts` trước, rồi mới `npm run web:build`.

## Deploy lên production (Mac mini)

Production chạy trên **Mac mini** qua SSH. App quản lý bằng **pm2** (tên `chatbot-api`), thư mục `~/chatbot-saas`, chạy nhánh **`master`**.

**SSH vào:**
```bash
ssh -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519 thuclesy@100.125.191.72
```

**Quy trình deploy (build TRÊN prod, không build local):**
```bash
# trên prod (~/chatbot-saas, nhánh master):
git pull --ff-only origin master
npm run build            # build API (dist/)
npm run web:build        # build web (apps/web/dist) — chỉ khi đổi apps/web
pm2 restart chatbot-api --update-env
# kiểm tra: curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/v1/health
```

**Quy ước nhánh:** chỉ còn **một nhánh `master`** (đã gộp `fix/critical-bugs` vào master và xoá, 2026-06-30). Làm việc trực tiếp trên `master`:
- Commit/branch tính năng tuỳ ý, nhưng **merge về `master`** rồi push — prod deploy `master`.
- Đưa lên prod: `git push origin master` → trên prod `git pull --ff-only origin master && npm run build && npm run web:build (chỉ khi đổi apps/web) && pm2 restart chatbot-api --update-env`. Không còn bước cherry-pick/worktree.
- Local và prod giờ cùng nhánh nên build local đã có ý nghĩa, nhưng **build trên prod vẫn là kiểm chứng cuối** trước khi coi là deploy xong.

**Deploy từ WSL (môi trường local này) — đã trả giá 2026-07-08:**
- **SSH key**: key thật ở `/mnt/c/Users/Le thuc/.ssh/id_ed25519`, nhưng mount `/mnt/c` là 0777 → ssh từ chối private key. Copy 1 lần: `cp "/mnt/c/Users/Le thuc/.ssh/id_ed25519" ~/.ssh/prod_key && chmod 600 ~/.ssh/prod_key`, rồi `ssh -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -i ~/.ssh/prod_key thuclesy@100.125.191.72`.
- **Shell prod mặc định là zsh non-login** → thiếu PATH Homebrew (`psql`/`node`/`pm2` báo "command not found"; chúng ở `/opt/homebrew/bin`). Chạy việc phức tạp bằng cách pipe script qua login shell: `ssh ... 'zsh -l -s' < script.sh` (tránh địa ngục quote lồng nhau).
- **WSL KHÔNG push được `origin`** (remote HTTPS, không credential). Quy trình: commit local → `git format-patch -1 --stdout > p.patch` → `ssh ... "zsh -lc 'cd ~/chatbot-saas && git am'" < p.patch` → trên prod `git push origin master` (prod có `osxkeychain`).
- **CRLF churn**: file trong working tree WSL là CRLF còn HEAD là LF → `git diff` báo đổi CẢ file. Trước khi commit chỉ strip CR đúng file mình sửa: `sed -i 's/\r$//' <file>`. Tuyệt đối **không** `git add -A`.
- **Prisma**: schema ở `apps/api/prisma/schema.prisma` (không phải default). Chạy `cd apps/api && prisma <cmd>` hoặc `prisma ... --schema apps/api/prisma/schema.prisma`, và **export `DATABASE_URL` trước**. Có cả root `.env` lẫn `apps/api/.env` (cùng DB `chatbot_dev`).

**Logs / web / DB trên prod:**
- Logs: `~/.pm2/logs/chatbot-api-out.log`, `~/.pm2/logs/chatbot-api-error.log`.
- Web public: `https://slg-chatbot.sahus.online` (API ở `/api/v1`).
- psql: `DATABASE_URL` chứa `?schema=public` mà libpq không hiểu → cắt đi: `psql "${DATABASE_URL%%\?*}"`.

## Cờ vận hành (prod `.env`)

| Cờ | Ý nghĩa |
|---|---|
| `AI_ENABLED_INBOXES` | CSV inbox Chatwoot kích hoạt orchestrator (rỗng = tắt AI). **Đồng thời** là danh sách inbox mà `ticket-scheduler` BỎ QUA → 2 cờ này **ghép nhau** (tắt AI = scheduler lại ôm inbox đó). |
| `EMAIL_INBOXES` | CSV inbox Chatwoot là **kênh email** → orchestrator áp cổng "đủ/thiếu thông tin" (cắt quoted body, check required-fields, hỏi 1 lượt rồi tạo ticket/escalate). Inbox này **phải** có trong `CHATWOOT_INBOX_ORG_MAPPING` + `AI_ENABLED_INBOXES`. Kèm `EMAIL_INTAKE_MAX_ROUNDS` (mặc định 1) và `EMAIL_REQUIRED_FIELDS` (JSON đè spec; rỗng = placeholder). |
| `SCHEDULER_ENABLED` | bật/tắt legacy 5-min ticket-scheduler. |
| `AI_AUTO_REPLY_ENABLED` | `true` → bot tự gửi reply cho khách; `false` → chỉ tạo ticket + gắn `needs-agent`. |
| `KB_LEARNING_ENABLED` | bật vòng học: ASM trả lời conv `needs-agent` → KB draft chờ duyệt tại `/knowledge-learning`. |
| `OLLAMA_EMBED_PREFIX` | bật prefix nomic (`search_query:`/`search_document:`). Đổi cờ này phải **re-embed**: `scripts/reembed-all.ts`. |

Backup `.env` trước khi đổi (`.env.bak.*`). Pause hoàn toàn = `AI_ENABLED_INBOXES=` + `SCHEDULER_ENABLED=false`.

## Gotchas (đã trả giá để biết)

- **Embedding vector**: cột `Unsupported("vector(1024)")` (bge-m3; đổi từ 768/nomic 2026-07-08) — Prisma typed create **bỏ** field `embedding`. Phải insert row rồi `UPDATE ... = $1::vector` raw SQL (xem `KnowledgeChunkService.createMany`, `ProblemStoreService`).
- **Embedding = bge-m3 (Ollama local, 1024d)** kể từ 2026-07-08. Ollama chạy qua **pm2 tên `ollama`** trên cổng **11435** (11434 bị service khác chiếm): `OLLAMA_HOST=127.0.0.1:11435 pm2 start /opt/homebrew/bin/ollama --name ollama -- serve && pm2 save`. bge-m3 **không cần** prefix; similarity cặp-liên-quan ~0.55–0.68 → **đừng đặt ngưỡng 0.7** (đường answer của orchestrator dùng 0.3 + LLM gate).
- **Đổi model/chiều embedding** = việc lớn: sửa 4 cột `vector(n)` trong `schema.prisma` + migration raw SQL (drop HNSW → `ALTER ... USING NULL` → rebuild HNSW) + `reembed-all.ts` + đặt `GEMINI_OUTPUT_DIMENSIONALITY` khớp chiều mới (nó kiêm "expected dim" guard trong `vector-search.service.ts`, sai chiều → mọi search throw). Backup `pg_dump` trước vì migration NULL vector cũ. Giữ **một provider duy nhất** (tránh trộn không gian).
- **`OLLAMA_EMBED_PREFIX`**: chỉ tác dụng với model khớp `/nomic/` (đã bỏ nomic). Với bge-m3 vô hại.
- **Chatwoot webhook payload thật**: `inbox_id` nằm ở `conversation.inbox_id`, contact ở `conversation.meta.sender`, message ở top-level (không phải `event.message`) — xem `normalizeChatwootPayload`. Endpoint nhận `@Body() any` để global strict ValidationPipe không 400 payload thật.
- **Zalo webhook signature**: ký trên RAW body (`req.rawBody`), không phải `JSON.stringify(body)`.
- **Bridge Zalo→Chatwoot** phải tái dùng contact/conversation (agent API tìm theo identifier), không POST tạo mới mỗi tin (phá gom cụm).

## An toàn & quy ước

- **Secrets**: `Creden.md` (gitignored) chứa toàn bộ secret prod — **TUYỆT ĐỐI không commit**. Không `git add -A` (đã từng leak). Add từng file cụ thể.
- Hành động đụng prod (đổi `.env`, restart, tạo ticket thật trên inbox khách) cần **xác nhận rõ của user** trước.
- Tham chiếu code bằng `path:line`. Tiếng Việt khi trao đổi với chủ dự án.
