---
name: prod-ops
description: Connect to the Mac mini production host and run READ-ONLY health/inspection probes (embedding provider, RAG/relearning state, pm2, logs, DB). Use when asked to check prod status, inspect the live DB/env, or diagnose the running app. Deploy/mutations require explicit user approval.
---

# prod-ops — production inspection for chatbot-saas

Production runs on a **Mac mini** (`Lethucs-Mac-mini.local`): app `chatbot-saas` at `~/chatbot-saas`, pm2 process `chatbot-api`, branch `master`. Web: `https://slg-chatbot.sahus.online` (API `/api/v1`).

## 0. Safety first
- READ-ONLY by default: env reads, `SELECT`, `pm2 status`, log tails, curl to localhost.
- Anything that MUTATES prod (edit `.env`, `pm2 restart`, `git pull`, deploy, `INSERT/UPDATE/DELETE`, creating real tickets/messages on customer inboxes, re-embed) needs **explicit user approval naming the action** first. Back up `.env` before edits (`.env.bak.*`).

## 1. Connect (WSL key setup — do once per session)
The key CLAUDE.md names (`~/.ssh/id_ed25519`) isn't in the WSL home. Real key is on the `/mnt/c` mount (0777 → ssh rejects it). Copy with tight perms:
```bash
mkdir -p ~/.ssh && cp "/mnt/c/Users/Le thuc/.ssh/id_ed25519" ~/.ssh/prod_key && chmod 600 ~/.ssh/prod_key && chmod 700 ~/.ssh
ssh -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -i ~/.ssh/prod_key thuclesy@100.125.191.72 'echo CONNECTED'
```

## 2. Run remote commands correctly
The default ssh shell is **non-login zsh** → no Homebrew PATH, so `psql`/`node`/`pm2` are "command not found" (they live in `/opt/homebrew/bin`). Pipe a script through a **login shell** to avoid quoting hell:
```bash
ssh -o IdentitiesOnly=yes -i ~/.ssh/prod_key thuclesy@100.125.191.72 'zsh -l -s' < ./scripts/probe.sh
```
`psql` needs `DATABASE_URL` stripped of `?schema=public`: `PGURL="${DATABASE_URL%%\?*}"`.

## 3. Ready-made probe
`references/probe.sh` (in this skill dir) reads embedding/learning env, KB counts by source/status, learned-draft backlog, chunk/problem totals, Ollama health, and pm2 status. Copy it up and run, or pipe via stdin:
```bash
ssh -o IdentitiesOnly=yes -i ~/.ssh/prod_key thuclesy@100.125.191.72 'zsh -l -s' < .claude/skills/prod-ops/references/probe.sh
```

## 4. Key operational flags (prod `.env`)
`AI_ENABLED_INBOXES` (CSV; empty=AI off), `AI_AUTO_REPLY_ENABLED`, `SCHEDULER_ENABLED`, `KB_LEARNING_ENABLED` (relearning capture), `EMBEDDING_PROVIDER` (`ollama`|`gemini`), `OLLAMA_URL` (:11435), `EMAIL_INBOXES`. Full flag semantics: root `CLAUDE.md`.

## 5. Deploy (only on explicit approval)
On prod, branch `master`:
```bash
git pull --ff-only origin master && npm run build && npm run web:build   # web build only if apps/web changed
pm2 restart chatbot-api --update-env
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/v1/health
```

## Known live state (verify, don't trust blindly — as of 2026-07-07)
- Ollama configured (`nomic-embed-text` :11435) but **not actually running** — new embeddings fall back to Gemini.
- Relearning: `KB_LEARNING_ENABLED=true`, ~410 `learned` drafts captured but **0 approved/indexed**; only 101 Notion docs are in RAG.
