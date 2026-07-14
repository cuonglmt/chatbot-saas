#!/bin/bash

# PostgreSQL Automated Backup Script
# Performs pg_dump with compression, checksums, and optional encryption

set -e

# Source config if exists
if [ -f "$(dirname "$0")/backup-config.env" ]; then
  source "$(dirname "$0")/backup-config.env"
fi

# Configuration
BACKUP_ROOT="${BACKUP_ROOT:-$(pwd)/backups}"
DB_NAME="${POSTGRES_DB:-chatbot_dev}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_HOST="${POSTGRES_HOST:-localhost}"
DB_PORT="${POSTGRES_PORT:-5432}"
TIMESTAMP=$(date +%Y-%m-%d_%H-%M-%S)
DATE=$(date +%Y-%m-%d)

# Backup settings
ENABLE_ENCRYPTION="${ENABLE_ENCRYPTION:-false}"
ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
SLACK_WEBHOOK="${SLACK_WEBHOOK_URL:-}"

# File paths
BACKUP_FILE="$BACKUP_ROOT/daily/${DB_NAME}_${TIMESTAMP}.sql"
COMPRESSED_FILE="${BACKUP_FILE}.gz"
ENCRYPTED_FILE="${COMPRESSED_FILE}.enc"
CHECKSUM_FILE="${COMPRESSED_FILE}.md5"
LOG_FILE="$BACKUP_ROOT/logs/backup_${DATE}.log"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

# Logging function
log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# Error handler
error_exit() {
  log "${RED}❌ ERROR: $1${NC}"

  # Send alert if Slack webhook configured
  if [ -n "$SLACK_WEBHOOK" ]; then
    curl -X POST "$SLACK_WEBHOOK" \
      -H 'Content-Type: application/json' \
      -d "{\"text\":\"🚨 Database Backup Failed: $1\"}" \
      2>/dev/null || true
  fi

  exit 1
}

# Start backup
log "${GREEN}🚀 Starting PostgreSQL backup${NC}"
log "Database: $DB_NAME"
log "Backup root: $BACKUP_ROOT"

# Check if pg_dump is available
if ! command -v pg_dump &> /dev/null; then
  error_exit "pg_dump not found. Please install PostgreSQL client tools."
fi

# Check disk space (require at least 1GB free)
AVAILABLE_SPACE=$(df -k "$BACKUP_ROOT" | tail -1 | awk '{print $4}')
if [ "$AVAILABLE_SPACE" -lt 1048576 ]; then
  error_exit "Insufficient disk space. Required: 1GB, Available: $(($AVAILABLE_SPACE / 1024))MB"
fi

# Perform backup
log "📦 Dumping database..."
START_TIME=$(date +%s)

PGPASSWORD="${POSTGRES_PASSWORD}" pg_dump \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USER" \
  -d "$DB_NAME" \
  --format=plain \
  --no-owner \
  --no-acl \
  --verbose \
  > "$BACKUP_FILE" 2>>"$LOG_FILE" || error_exit "pg_dump failed"

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))
BACKUP_SIZE=$(du -h "$BACKUP_FILE" | cut -f1)

log "✅ Database dumped successfully (${BACKUP_SIZE}, ${DURATION}s)"

# Compress backup
log "🗜️  Compressing backup..."
gzip -9 "$BACKUP_FILE" || error_exit "Compression failed"

COMPRESSED_SIZE=$(du -h "$COMPRESSED_FILE" | cut -f1)
log "✅ Backup compressed (${COMPRESSED_SIZE})"

# Generate checksum
log "🔐 Generating checksum..."
md5sum "$COMPRESSED_FILE" | awk '{print $1}' > "$CHECKSUM_FILE"
CHECKSUM=$(cat "$CHECKSUM_FILE")
log "✅ Checksum: $CHECKSUM"

# Optional encryption
if [ "$ENABLE_ENCRYPTION" = "true" ]; then
  if [ -z "$ENCRYPTION_KEY" ]; then
    error_exit "Encryption enabled but BACKUP_ENCRYPTION_KEY not set"
  fi

  log "🔒 Encrypting backup..."
  openssl enc -aes-256-cbc \
    -salt \
    -in "$COMPRESSED_FILE" \
    -out "$ENCRYPTED_FILE" \
    -k "$ENCRYPTION_KEY" || error_exit "Encryption failed"

  ENCRYPTED_SIZE=$(du -h "$ENCRYPTED_FILE" | cut -f1)
  log "✅ Backup encrypted (${ENCRYPTED_SIZE})"

  # Remove unencrypted file
  rm -f "$COMPRESSED_FILE"
  FINAL_FILE="$ENCRYPTED_FILE"
else
  FINAL_FILE="$COMPRESSED_FILE"
fi

# Final summary
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "${GREEN}✅ Backup completed successfully!${NC}"
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "File: $(basename "$FINAL_FILE")"
log "Size: $(du -h "$FINAL_FILE" | cut -f1)"
log "Duration: ${DURATION}s"
log "Checksum: $CHECKSUM"

# Send success notification
if [ -n "$SLACK_WEBHOOK" ]; then
  curl -X POST "$SLACK_WEBHOOK" \
    -H 'Content-Type: application/json' \
    -d "{\"text\":\"✅ Database Backup Complete\n• Database: $DB_NAME\n• Size: $(du -h "$FINAL_FILE" | cut -f1)\n• Duration: ${DURATION}s\"}" \
    2>/dev/null || true
fi

# Return backup file path
echo "$FINAL_FILE"
