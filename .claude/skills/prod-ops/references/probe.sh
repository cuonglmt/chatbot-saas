#!/usr/bin/env zsh
# Read-only prod health probe for chatbot-saas. Run via:
#   ssh -i ~/.ssh/prod_key thuclesy@100.125.191.72 'zsh -l -s' < probe.sh
set -e
cd ~/chatbot-saas
set -a; . ./.env 2>/dev/null; set +a
PGURL="${DATABASE_URL%%\?*}"

echo "=== git ===";        git rev-parse --abbrev-ref HEAD; git log --oneline -1
echo "=== flags ===";      grep -hiE "^EMBEDDING_PROVIDER|^OLLAMA_URL|^OLLAMA_EMBED|^GEMINI_EMBEDDING_MODEL|^OLLAMA_EMBED_PREFIX|^KB_LEARNING_ENABLED|^AI_ENABLED_INBOXES|^AI_AUTO_REPLY_ENABLED|^SCHEDULER_ENABLED|^EMAIL_INBOXES" .env

echo "=== KB by source_type x processing_status ==="
psql "$PGURL" -Atc "SELECT source_type||' | '||processing_status||' | '||count(*) FROM knowledge_base GROUP BY 1,2 ORDER BY 1,2;"

echo "=== learned-draft backlog (pending review) ==="
psql "$PGURL" -Atc "SELECT count(*) FROM knowledge_base WHERE source_type='learned' AND processing_status='draft';"

echo "=== totals ==="
psql "$PGURL" -Atc "SELECT 'chunks='||(SELECT count(*) FROM knowledge_chunks)||' active_indexed='||(SELECT count(*) FROM knowledge_base WHERE is_active AND processing_status='indexed')||' problems='||(SELECT count(*) FROM problems);"

echo "=== Ollama health (embed) ==="
curl -s -m 8 "${OLLAMA_URL:-http://127.0.0.1:11435}/api/version" && echo " <- ollama up" || echo "(ollama DOWN / no response)"

echo "=== recent embedding errors ==="
grep -iE "Embedding failed|ECONNREFUSED|ollama" ~/.pm2/logs/chatbot-api-error.log 2>/dev/null | tail -5 || echo "(none)"

echo "=== pm2 ==="; pm2 status
echo "=== health endpoint ==="; curl -s -o /dev/null -w "http=%{http_code}\n" http://127.0.0.1:3000/api/v1/health
