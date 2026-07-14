#!/bin/bash

# PostgreSQL Backup Cleanup Script
# Enforces retention policy: Daily (30d), Weekly (4w), Monthly (12m)

set -e

# Source config if exists
if [ -f "$(dirname "$0")/backup-config.env" ]; then
  source "$(dirname "$0")/backup-config.env"
fi

# Configuration
BACKUP_ROOT="${BACKUP_ROOT:-$(pwd)/backups}"
DAILY_RETENTION="${DAILY_RETENTION:-30}"      # Days
WEEKLY_RETENTION="${WEEKLY_RETENTION:-28}"    # Days (4 weeks)
MONTHLY_RETENTION="${MONTHLY_RETENTION:-365}" # Days (12 months)
DATE=$(date +%Y-%m-%d)
LOG_FILE="$BACKUP_ROOT/logs/cleanup_${DATE}.log"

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

log "${GREEN}🧹 Starting backup cleanup${NC}"
log "Retention policy:"
log "  • Daily backups: ${DAILY_RETENTION} days"
log "  • Weekly backups: ${WEEKLY_RETENTION} days"
log "  • Monthly backups: ${MONTHLY_RETENTION} days"

# Check if backup directories exist
if [ ! -d "$BACKUP_ROOT" ]; then
  error_exit "Backup root directory not found: $BACKUP_ROOT"
fi

# Statistics
DELETED_COUNT=0
FREED_SPACE=0

# Function to clean directory
cleanup_directory() {
  local DIR="$1"
  local RETENTION_DAYS="$2"
  local TYPE="$3"

  if [ ! -d "$DIR" ]; then
    log "${YELLOW}⚠️  Directory not found: $DIR${NC}"
    return
  fi

  log ""
  log "📂 Cleaning $TYPE backups ($DIR)..."

  # Find files older than retention period
  OLD_FILES=$(find "$DIR" -type f -mtime +$RETENTION_DAYS 2>/dev/null)

  if [ -z "$OLD_FILES" ]; then
    log "✅ No old files to delete"
    return
  fi

  # Calculate space before deletion
  SPACE_BEFORE=$(du -sb "$DIR" 2>/dev/null | cut -f1)

  # Process each old file
  echo "$OLD_FILES" | while read -r file; do
    if [ -f "$file" ]; then
      FILE_SIZE=$(du -h "$file" | cut -f1)
      FILE_NAME=$(basename "$file")
      FILE_AGE=$(find "$file" -type f -printf '%TY-%Tm-%Td')

      log "  🗑️  Deleting: $FILE_NAME (${FILE_SIZE}, created: $FILE_AGE)"

      # Delete file
      rm -f "$file"

      # Also delete associated checksum file
      CHECKSUM_FILE="${file%.enc}.md5"
      if [ -f "$CHECKSUM_FILE" ]; then
        rm -f "$CHECKSUM_FILE"
      fi

      DELETED_COUNT=$((DELETED_COUNT + 1))
    fi
  done

  # Calculate freed space
  SPACE_AFTER=$(du -sb "$DIR" 2>/dev/null | cut -f1)
  SPACE_FREED=$((SPACE_BEFORE - SPACE_AFTER))
  FREED_SPACE=$((FREED_SPACE + SPACE_FREED))

  if [ $SPACE_FREED -gt 0 ]; then
    FREED_MB=$((SPACE_FREED / 1024 / 1024))
    log "✅ Freed ${FREED_MB}MB from $TYPE backups"
  fi
}

# Clean daily backups
cleanup_directory "$BACKUP_ROOT/daily" "$DAILY_RETENTION" "daily"

# Clean weekly backups
cleanup_directory "$BACKUP_ROOT/weekly" "$WEEKLY_RETENTION" "weekly"

# Clean monthly backups
cleanup_directory "$BACKUP_ROOT/monthly" "$MONTHLY_RETENTION" "monthly"

# Clean verification reports older than 90 days
log ""
log "📂 Cleaning verification reports..."
if [ -d "$BACKUP_ROOT/verification-reports" ]; then
  REPORTS_DELETED=$(find "$BACKUP_ROOT/verification-reports" -type f -mtime +90 -delete -print | wc -l)
  if [ $REPORTS_DELETED -gt 0 ]; then
    log "✅ Deleted $REPORTS_DELETED verification reports"
  else
    log "✅ No old verification reports to delete"
  fi
fi

# Clean safety backups older than 7 days
log ""
log "📂 Cleaning safety backups..."
if [ -d "$BACKUP_ROOT/safety" ]; then
  SAFETY_DELETED=$(find "$BACKUP_ROOT/safety" -type f -mtime +7 -delete -print | wc -l)
  if [ $SAFETY_DELETED -gt 0 ]; then
    log "✅ Deleted $SAFETY_DELETED safety backups"
  else
    log "✅ No old safety backups to delete"
  fi
fi

# Calculate total space usage
log ""
log "📊 Current backup storage:"

for dir in daily weekly monthly; do
  if [ -d "$BACKUP_ROOT/$dir" ]; then
    DIR_SIZE=$(du -sh "$BACKUP_ROOT/$dir" 2>/dev/null | cut -f1)
    FILE_COUNT=$(find "$BACKUP_ROOT/$dir" -type f \( -name "*.sql.gz" -o -name "*.sql.gz.enc" \) | wc -l)
    log "  • $dir: ${DIR_SIZE} ($FILE_COUNT files)"
  fi
done

TOTAL_SIZE=$(du -sh "$BACKUP_ROOT" 2>/dev/null | cut -f1)
log "  • Total: ${TOTAL_SIZE}"

# Check disk space
AVAILABLE_SPACE=$(df -h "$BACKUP_ROOT" | tail -1 | awk '{print $4}')
log "  • Available: ${AVAILABLE_SPACE}"

# Final summary
FREED_MB=$((FREED_SPACE / 1024 / 1024))

log ""
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "${GREEN}✅ CLEANUP COMPLETED${NC}"
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "Files deleted: $DELETED_COUNT"
log "Space freed: ${FREED_MB}MB"
log "Total backup size: $TOTAL_SIZE"
log "Cleanup log: $LOG_FILE"

echo ""
echo "✅ Backup cleanup completed"
echo "Deleted $DELETED_COUNT files, freed ${FREED_MB}MB"
