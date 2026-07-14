---
name: pushtoproduction
description: Ship the current work to production for chatbot-saas — verify (build+test), commit ONLY the feature files (no secrets), push to origin/master (reconciling divergence), then deploy on the Mac mini (pull, prisma migrate deploy, build API+web, pm2 restart, health check). Use when asked to "deploy", "push to production", "chạy product", "ship it", or "đưa lên prod". Every prod-mutating step needs explicit user go-ahead.
---

# pushtoproduction — ship chatbot-saas to the Mac mini

Prod runs on a **Mac mini** (`thuclesy@100.125.191.72`): app at `~/chatbot-saas`, pm2 process `chatbot-api`, branch **`master`**. Web: `https://slg-chatbot.sahus.online` (API `/api/v1`). Local dev is WSL at `/mnt/c/Users/Le thuc/Documents/chatbot-saas`; local and prod share branch `master`.

## 0. Safety rules (read first)
- **Never `git add -A`** — this repo has leaked before. Stage each feature file by explicit path. `Creden.md` and `.env` are gitignored and hold prod secrets — never commit them (sanity-check the staged list for `creden`/`.env`).
- Prod-mutating steps (`git pull`, `prisma migrate deploy`, `npm run build`, `pm2 restart`, `.env` edits) need **explicit user approval**. Announce exactly what will run.
- The working tree usually carries **pre-existing noise** (dozens of `M` files: `.editorconfig`, docs, config — CRLF/line-ending churn). Do NOT commit it. Stage only your files; stash the rest when a rebase needs a clean tree.

## 1. Pre-flight verification (local)
```bash
cd "/mnt/c/Users/Le thuc/Documents/chatbot-saas"
npm run build          # API (nest/webpack -> dist/)
npx vite -C apps/web build   # regenerate routeTree.gen.ts if you added a web route, THEN:
npm run web:build      # web: tsc --noEmit && vite build  (only if apps/web changed)
npm test               # must be green before shipping
```
New web route? `tsc` runs before `vite build` and fails on a route missing from `routeTree.gen.ts` — run `npx vite build` once first to regenerate it.

## 2. Commit ONLY the feature files
Stage by explicit path (never `-A`), then sanity-check:
```bash
git add <file1> <file2> ... <newdir>/
git diff --cached --name-only
git diff --cached --name-only | grep -iE "creden|\.env$" && echo "!!! SECRET STAGED — unstage it !!!" || echo "no secrets (ok)"
```

### CRLF gotcha (important)
WSL working-tree files are often **CRLF** while `HEAD` is **LF**. Editing them stages a whole-file line-ending flip → a commit with thousands of bogus +/- lines. Detect and fix before (or amend after) commit:
```bash
# real diff ignoring line endings should show ONLY your changes:
git diff --cached --ignore-cr-at-eol HEAD -- <file> | grep -E "^\+|^-" | head
# if the file-size numbers are huge, normalize the committed files to LF:
git show <commit> --name-only --format="" | while read -r f; do [ -f "$f" ] && sed -i 's/\r$//' "$f"; done
git add <same files>
git commit --amend --no-edit
git show HEAD:<file> | file -   # -> should say LF (no "CRLF")
```
Commit message: conventional prefix (`feat(...)`, `fix(...)`), and end with:
```
Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
```

## 3. Push to origin/master
Remote is **HTTPS** (`https://github.com/thucnc7/chatbot-saas`) with **no cached credentials, no gh CLI**; the `~/.ssh/id_ed25519` key is for the Mac mini, not GitHub. So a plain `git push` fails ("could not read Username"), and Windows GCM can't prompt headlessly ("/dev/tty: No such device").

Options, best first:
1. **User pushes from their own Windows terminal** (GCM opens a browser once, then caches): `git push origin master`.
2. **User supplies a short-lived PAT** (classic, `repo` scope) and you push without persisting it:
   ```bash
   git -c credential.helper= push "https://thucnc7:<TOKEN>@github.com/thucnc7/chatbot-saas" master
   ```
   Filter `ghp_` out of any echoed output; tell the user to **revoke the token afterward** (it appears in the chat/shell history).

### Divergence (non-fast-forward)
Local and origin can diverge (e.g. bge-m3 work committed twice with different hashes). Rebase local onto remote (unpushed local commits — safe); git auto-drops patch-identical duplicates:
```bash
git -c credential.helper= fetch "https://thucnc7:<TOKEN>@github.com/thucnc7/chatbot-saas" master
git rev-list --left-right --count FETCH_HEAD...HEAD   # inspect ahead/behind
git stash push -m noise         # rebase needs a clean tree; park the pre-existing noise
git rebase FETCH_HEAD           # skips duplicate commits by patch-id; may need conflict fixes
git -c credential.helper= push "https://thucnc7:<TOKEN>@github.com/..." master
git stash pop                   # restore the working-tree noise as you found it
```

## 4. Deploy on the Mac mini (prod mutation — confirm first)
SSH key setup (once per session — the `/mnt/c` key is 0777 so ssh rejects it; copy with tight perms):
```bash
mkdir -p ~/.ssh && cp "/mnt/c/Users/Le thuc/.ssh/id_ed25519" ~/.ssh/prod_key && chmod 600 ~/.ssh/prod_key && chmod 700 ~/.ssh
```
Run the deploy through a **login** shell (default ssh shell is non-login zsh → no Homebrew PATH, `node`/`pm2`/`psql` are "not found"):
```bash
ssh -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -i ~/.ssh/prod_key thuclesy@100.125.191.72 'zsh -l -s' <<'EOF'
set -e
cd ~/chatbot-saas
# 1. Reconcile git. `git pull --ff-only` works only if prod hasn't diverged. If you
#    rebased locally (rewrote hashes prod already had), prod diverges → ff-only FAILS.
#    Then reset hard to origin (content-safe: prod's commits are dupes; untracked
#    .env.bak*/CREDENTIALS.md are NOT touched by reset). Verify divergence first:
#      git fetch origin master && git rev-list --left-right --count HEAD...origin/master
git fetch origin master && git reset --hard origin/master   # or: git pull --ff-only origin master
# 2. ALL prisma CLI from repo ROOT (never cd apps/api) — otherwise "conflict between
#    ../../.env and .env". And migrate deploy does NOT regenerate the client.
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma   # apply pending migrations
npx prisma generate     --schema apps/api/prisma/schema.prisma   # REQUIRED before build if schema changed
# 3. Build (build will FAIL with "property X does not exist on Prisma client" if you
#    skipped generate above).
npm run build            # API
npm run web:build        # web — ONLY when apps/web changed
pm2 restart chatbot-api --update-env
sleep 3
curl -s -o /dev/null -w "health: %{http_code}\n" http://127.0.0.1:3000/api/v1/health
EOF
```
Notes:
- **`prisma migrate deploy` is NOT in the CLAUDE.md deploy flow** — run it explicitly whenever the commit adds a migration, or the app throws on the new table/column.
- **Always `prisma generate` after a schema change, before `npm run build`** — `migrate deploy` only runs SQL, it does NOT refresh the TS client, so the build fails on the new model's types otherwise.
- **Run every prisma CLI from `~/chatbot-saas` (root), not `apps/api`** — from apps/api it sees two `.env` files and aborts with an env-conflict error.
- New optional env belongs in prod `.env` (back up first: `cp .env .env.bak.$(date +%s)`); restart already picks it up via `--update-env`.
- Behavior changes apply to new traffic only; old rows are untouched (use the repo's backfill scripts if you need to fill historical data).
- Verify: `health: 200`, and `pm2 logs chatbot-api --lines 50` for errors.

## 5. Post-deploy
- Report the deployed commit hash + health code.
- Remind the user to revoke any PAT used in step 3.
- If this shipped a new admin surface (e.g. `/group-routing`), tell them what to configure there.
