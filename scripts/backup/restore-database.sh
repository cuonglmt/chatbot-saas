#!/bin/bash

# PostgreSQL Database Restore Script
# Restores database from backup with safety checks

set -e

# Source config if exists
if [ -f "$(dirname "$0")/backup-config.env" ]; then
  source "$(dirname "$0")/backup-config.env"
fi

# Configuration
BACKUP_ROOT="${BACKUP_ROOT:-$(pwd)/backups}"
DB_NAME="${POSTGRES_DB:-chatbot_dev}"
DB_HOST="${POSTGRES_HOST:-localhost}"
DB_PORT="${POSTGRES_PORT:-5432}"
DB_USER="${POSTGRES_USER:-postgres}"
TIMESTAMP=$(date +%Y-%m-%d_%H-%M-%S)
LOG_FILE="$BACKUP_ROOT/logs/restore_${TIMESTAMP}.log"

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
  exit 1
}

# Warning prompt
warn() {
  echo -e "${YELLOW}⚠️  WARNING: $1${NC}"
}

# Get backup file to restore
BACKUP_FILE="$1"

if [ -z "$BACKUP_FILE" ]; then
  echo "Usage: $0 <backup-file>"
  echo ""
  echo "Available backups:"
  find "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly" "$BACKUP_ROOT/monthly" -type f \( -name "*.sql.gz" -o -name "*.sql.gz.enc" \) 2>/dev/null | tail -10
  exit 1
fi

if [ ! -f "$BACKUP_FILE" ]; then
  error_exit "Backup file not found: $BACKUP_FILE"
fi

log "${GREEN}🔄 Database Restore${NC}"
log "Backup file: $(basename "$BACKUP_FILE")"
log "Target database: $DB_NAME"
log "Host: $DB_HOST"

# Safety confirmation
warn "This will OVERWRITE the current database: $DB_NAME"
warn "All existing data will be LOST!"
echo ""
read -p "Type 'RESTORE' to confirm: " CONFIRM

if [ "$CONFIRM" != "RESTORE" ]; then
  log "Restore cancelled by user"
  exit 0
fi

# Step 1: Create safety backup of current database
log "📦 Creating safety backup of current database..."
SAFETY_BACKUP="$BACKUP_ROOT/safety/pre_restore_${DB_NAME}_${TIMESTAMP}.sql.gz"
mkdir -p "$BACKUP_ROOT/safety"

PGPASSWORD="${POSTGRES_PASSWORD}" pg_dump \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USER" \
  -d "$DB_NAME" \
  --format=plain \
  --no-owner \
  --no-acl | gzip -9 > "$SAFETY_BACKUP" || error_exit "Safety backup failed"

SAFETY_SIZE=$(du -h "$SAFETY_BACKUP" | cut -f1)
log "✅ Safety backup created (${SAFETY_SIZE})"

# Step 2: Decompress and decrypt backup file
log "📦 Preparing backup file..."
TEMP_SQL_FILE="/tmp/restore_backup_${TIMESTAMP}.sql"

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

# Step 3: Terminate all connections
log "🔌 Terminating active connections..."
PGPASSWORD="${POSTGRES_PASSWORD}" psql \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USER" \
  -d "postgres" \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB_NAME' AND pid <> pg_backend_pid();" \
  2>/dev/null || true

log "✅ Connections terminated"

# Step 4: Drop and recreate database
log "🗑️  Dropping existing database..."
PGPASSWORD="${POSTGRES_PASSWORD}" dropdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME" --if-exists || error_exit "Failed to drop database"

log "🏗️  Creating new database..."
PGPASSWORD="${POSTGRES_PASSWORD}" createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME" || error_exit "Failed to create database"

# Step 5: Restore backup
log "📥 Restoring backup..."
START_TIME=$(date +%s)

PGPASSWORD="${POSTGRES_PASSWORD}" psql \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USER" \
  -d "$DB_NAME" \
  -f "$TEMP_SQL_FILE" \
  2>>"$LOG_FILE" || {
    log "${RED}❌ Restore failed! Rolling back...${NC}"

    # Rollback: Restore safety backup
    PGPASSWORD="${POSTGRES_PASSWORD}" dropdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME" --if-exists
    PGPASSWORD="${POSTGRES_PASSWORD}" createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME"
    gunzip -c "$SAFETY_BACKUP" | PGPASSWORD="${POSTGRES_PASSWORD}" psql \
      -h "$DB_HOST" \
      -p "$DB_PORT" \
      -U "$DB_USER" \
      -d "$DB_NAME" \
      -q 2>>"$LOG_FILE"

    error_exit "Restore failed. Rolled back to safety backup."
  }

END_TIME=$(date +%s)
RESTORE_DURATION=$((END_TIME - START_TIME))
log "✅ Database restored successfully (${RESTORE_DURATION}s)"

# Step 6: Validate restoration
log "🔍 Validating database..."

# Check table count
TABLE_COUNT=$(PGPASSWORD="${POSTGRES_PASSWORD}" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -t -c "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';")
TABLE_COUNT=$(echo $TABLE_COUNT | xargs)

if [ "$TABLE_COUNT" -eq 0 ]; then
  error_exit "No tables found after restore"
fi

log "✅ Found $TABLE_COUNT tables"

# Cleanup
log "🧹 Cleaning up..."
rm -f "$TEMP_SQL_FILE"

# Final summary
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "${GREEN}✅ RESTORE COMPLETED SUCCESSFULLY${NC}"
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "Database: $DB_NAME"
log "Restored from: $(basename "$BACKUP_FILE")"
log "Backup size: $BACKUP_SIZE"
log "Restore time: ${RESTORE_DURATION}s"
log "Tables restored: $TABLE_COUNT"
log "Safety backup: $SAFETY_BACKUP"
log "Restore log: $LOG_FILE"

echo ""
echo -e "${GREEN}✅ Database restored successfully!${NC}"
echo "Safety backup saved at: $SAFETY_BACKUP"
