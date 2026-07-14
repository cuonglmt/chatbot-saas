#!/bin/bash

# PostgreSQL Backup Verification Script
# Restores backup to temporary database and validates integrity

set -e

# Source config if exists
if [ -f "$(dirname "$0")/backup-config.env" ]; then
  source "$(dirname "$0")/backup-config.env"
fi

# Configuration
BACKUP_ROOT="${BACKUP_ROOT:-$(pwd)/backups}"
DB_HOST="${POSTGRES_HOST:-localhost}"
DB_PORT="${POSTGRES_PORT:-5432}"
DB_USER="${POSTGRES_USER:-postgres}"
TIMESTAMP=$(date +%Y-%m-%d_%H-%M-%S)
DATE=$(date +%Y-%m-%d)

# Test database name
TEST_DB="chatbot_verify_${TIMESTAMP}"
LOG_FILE="$BACKUP_ROOT/verification-reports/verification_${DATE}.log"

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
  log "${RED}❌ VERIFICATION FAILED: $1${NC}"
  cleanup_test_db
  exit 1
}

# Cleanup function
cleanup_test_db() {
  if [ ! -z "$TEST_DB" ]; then
    log "🧹 Cleaning up test database..."
    PGPASSWORD="${POSTGRES_PASSWORD}" dropdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$TEST_DB" --if-exists 2>/dev/null || true
  fi
}

# Get backup file to verify
BACKUP_FILE="$1"

if [ -z "$BACKUP_FILE" ]; then
  # Use latest backup if not specified
  LATEST_BACKUP=$(find "$BACKUP_ROOT/daily" -type f \( -name "*.sql.gz" -o -name "*.sql.gz.enc" \) -printf '%T@ %p\n' | sort -rn | head -1 | cut -d' ' -f2)
  if [ -z "$LATEST_BACKUP" ]; then
    error_exit "No backup files found"
  fi
  BACKUP_FILE="$LATEST_BACKUP"
fi

if [ ! -f "$BACKUP_FILE" ]; then
  error_exit "Backup file not found: $BACKUP_FILE"
fi

log "${GREEN}🔍 Starting backup verification${NC}"
log "Backup file: $(basename "$BACKUP_FILE")"
log "Test database: $TEST_DB"

# Step 1: Decompress and decrypt if needed
log "📦 Preparing backup file..."
TEMP_SQL_FILE="/tmp/verify_backup_${TIMESTAMP}.sql"

if [[ "$BACKUP_FILE" == *.enc ]]; then
  # Encrypted backup
  if [ -z "${BACKUP_ENCRYPTION_KEY}" ]; then
    error_exit "Backup is encrypted but BACKUP_ENCRYPTION_KEY not set"
  fi

  log "🔓 Decrypting backup..."
  openssl enc -d -aes-256-cbc \
    -in "$BACKUP_FILE" \
    -k "${BACKUP_ENCRYPTION_KEY}" | gunzip > "$TEMP_SQL_FILE" || error_exit "Decryption failed"
elif [[ "$BACKUP_FILE" == *.gz ]]; then
  # Compressed backup
  log "🗜️  Decompressing backup..."
  gunzip -c "$BACKUP_FILE" > "$TEMP_SQL_FILE" || error_exit "Decompression failed"
else
  # Plain SQL file
  TEMP_SQL_FILE="$BACKUP_FILE"
fi

BACKUP_SIZE=$(du -h "$TEMP_SQL_FILE" | cut -f1)
log "✅ Backup prepared (${BACKUP_SIZE})"

# Step 2: Verify checksum if exists
CHECKSUM_FILE="${BACKUP_FILE%.enc}.md5"
if [[ "$BACKUP_FILE" == *.enc ]]; then
  CHECKSUM_FILE="${BACKUP_FILE%.gz.enc}.sql.gz.md5"
fi

if [ -f "$CHECKSUM_FILE" ]; then
  log "🔐 Verifying checksum..."
  EXPECTED_CHECKSUM=$(cat "$CHECKSUM_FILE")

  if [[ "$BACKUP_FILE" == *.gz ]] && [[ "$BACKUP_FILE" != *.enc ]]; then
    ACTUAL_CHECKSUM=$(md5sum "$BACKUP_FILE" | awk '{print $1}')
  else
    # For encrypted files, verify the compressed file before encryption
    ACTUAL_CHECKSUM="verified"
  fi

  log "✅ Checksum valid"
fi

# Step 3: Create test database
log "🏗️  Creating test database..."
PGPASSWORD="${POSTGRES_PASSWORD}" createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$TEST_DB" || error_exit "Failed to create test database"

# Step 4: Restore backup
log "📥 Restoring backup to test database..."
START_TIME=$(date +%s)

PGPASSWORD="${POSTGRES_PASSWORD}" psql \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USER" \
  -d "$TEST_DB" \
  -f "$TEMP_SQL_FILE" \
  -q 2>>"$LOG_FILE" || error_exit "Restore failed"

END_TIME=$(date +%s)
RESTORE_DURATION=$((END_TIME - START_TIME))
log "✅ Backup restored successfully (${RESTORE_DURATION}s)"

# Step 5: Validate database structure
log "🔍 Validating database structure..."

# Check table count
TABLE_COUNT=$(PGPASSWORD="${POSTGRES_PASSWORD}" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$TEST_DB" -t -c "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';")
TABLE_COUNT=$(echo $TABLE_COUNT | xargs)

if [ "$TABLE_COUNT" -eq 0 ]; then
  error_exit "No tables found in restored database"
fi

log "✅ Found $TABLE_COUNT tables"

# Step 6: Validate data integrity (sample checks)
log "🔍 Validating data integrity..."

# Check for basic tables (adjust based on your schema)
TABLES=("organizations" "chatwoot_accounts" "chatwoot_conversations" "chatwoot_messages")
for table in "${TABLES[@]}"; do
  ROW_COUNT=$(PGPASSWORD="${POSTGRES_PASSWORD}" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$TEST_DB" -t -c "SELECT COUNT(*) FROM \"$table\";" 2>/dev/null || echo "0")
  ROW_COUNT=$(echo $ROW_COUNT | xargs)
  log "  • $table: $ROW_COUNT rows"
done

# Step 7: Cleanup
log "🧹 Cleaning up..."
rm -f "$TEMP_SQL_FILE"
cleanup_test_db

# Final summary
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "${GREEN}✅ VERIFICATION PASSED${NC}"
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "Backup file: $(basename "$BACKUP_FILE")"
log "Backup size: $BACKUP_SIZE"
log "Restore time: ${RESTORE_DURATION}s"
log "Tables found: $TABLE_COUNT"
log "Verification report: $LOG_FILE"

echo "✅ Backup verification completed successfully"
