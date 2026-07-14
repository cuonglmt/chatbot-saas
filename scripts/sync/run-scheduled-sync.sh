#!/bin/bash

# Scheduled Chatwoot Sync Script
# Runs the sync via NestJS application context

set -euo pipefail

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$SCRIPT_DIR/../.."
LOG_FILE="${LOG_FILE:-/var/log/chatbot-saas-sync.log}"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

log() {
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "${GREEN}Starting scheduled Chatwoot sync...${NC}"

cd "$PROJECT_ROOT"

# Load environment if exists
if [ -f ".env" ]; then
    export $(cat .env | grep -v '^#' | grep -v '^\s*$' | xargs)
fi

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    log "${RED}❌ node_modules not found. Run npm install first.${NC}"
    exit 1
fi

# Run sync script
log "Executing sync script..."
START_TIME=$(date +%s)

if npx ts-node apps/api/src/integrations/chatwoot/scripts/run-sync.ts >> "$LOG_FILE" 2>&1; then
    END_TIME=$(date +%s)
    DURATION=$((END_TIME - START_TIME))
    log "${GREEN}✅ Sync completed successfully (${DURATION}s)${NC}"
    exit 0
else
    END_TIME=$(date +%s)
    DURATION=$((END_TIME - START_TIME))
    log "${RED}❌ Sync failed after ${DURATION}s${NC}"
    exit 1
fi
