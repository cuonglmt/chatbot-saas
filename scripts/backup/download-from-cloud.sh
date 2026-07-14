#!/bin/bash

# Cloud Backup Download Script
# Downloads backups from S3/R2 compatible storage

set -e

# Source config if exists
if [ -f "$(dirname "$0")/backup-config.env" ]; then
  source "$(dirname "$0")/backup-config.env"
fi

# Configuration
BACKUP_ROOT="${BACKUP_ROOT:-$(pwd)/backups}"
S3_BUCKET="${S3_BUCKET:-}"
S3_REGION="${S3_REGION:-auto}"
AWS_ACCESS_KEY="${AWS_ACCESS_KEY_ID:-}"
AWS_SECRET_KEY="${AWS_SECRET_ACCESS_KEY:-}"
DATE=$(date +%Y-%m-%d)
LOG_FILE="$BACKUP_ROOT/logs/cloud_download_${DATE}.log"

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

# Validate configuration
if [ -z "$S3_BUCKET" ]; then
  error_exit "S3_BUCKET not configured"
fi

if [ -z "$AWS_ACCESS_KEY" ] || [ -z "$AWS_SECRET_KEY" ]; then
  error_exit "AWS credentials not configured"
fi

# Check if AWS CLI is installed
if ! command -v aws &> /dev/null; then
  error_exit "AWS CLI not installed. Install: https://aws.amazon.com/cli/"
fi

log "${GREEN}☁️  Cloud Backup Download${NC}"
log "Bucket: $S3_BUCKET"
log "Region: $S3_REGION"

# Parse arguments
BACKUP_FILE="$1"

if [ -z "$BACKUP_FILE" ]; then
  # List available backups
  echo ""
  echo "Available cloud backups:"
  echo ""
  echo "=== Daily Backups ==="
  AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
  aws s3 ls "s3://${S3_BUCKET}/daily/" --region "$S3_REGION" --human-readable 2>/dev/null | tail -10 || echo "No daily backups"

  echo ""
  echo "=== Weekly Backups ==="
  AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
  aws s3 ls "s3://${S3_BUCKET}/weekly/" --region "$S3_REGION" --human-readable 2>/dev/null | tail -10 || echo "No weekly backups"

  echo ""
  echo "=== Monthly Backups ==="
  AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
  aws s3 ls "s3://${S3_BUCKET}/monthly/" --region "$S3_REGION" --human-readable 2>/dev/null | tail -10 || echo "No monthly backups"

  echo ""
  echo "Usage: $0 <backup-type>/<filename>"
  echo "Example: $0 daily/chatbot_dev_2026-05-12_10-30-00.sql.gz"
  exit 0
fi

# Parse S3 path
S3_PATH="s3://${S3_BUCKET}/${BACKUP_FILE}"
FILE_NAME=$(basename "$BACKUP_FILE")
FILE_TYPE=$(dirname "$BACKUP_FILE")

# Determine local destination
LOCAL_PATH="$BACKUP_ROOT/$FILE_TYPE/$FILE_NAME"
mkdir -p "$(dirname "$LOCAL_PATH")"

log "Downloading: $FILE_NAME"
log "From: $S3_PATH"
log "To: $LOCAL_PATH"

# Check if file exists in cloud
log "🔍 Checking cloud backup..."
AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
aws s3 ls "$S3_PATH" --region "$S3_REGION" &>/dev/null || error_exit "Backup not found in cloud: $S3_PATH"

# Get file info
CLOUD_SIZE=$(AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
aws s3 ls "$S3_PATH" --region "$S3_REGION" | awk '{print $3}')

CLOUD_SIZE_MB=$((CLOUD_SIZE / 1024 / 1024))
log "✅ Found backup (${CLOUD_SIZE_MB}MB)"

# Download backup
log "📥 Downloading backup..."
START_TIME=$(date +%s)

AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
aws s3 cp "$S3_PATH" "$LOCAL_PATH" \
  --region "$S3_REGION" \
  2>>"$LOG_FILE" || error_exit "Download failed"

END_TIME=$(date +%s)
DOWNLOAD_DURATION=$((END_TIME - START_TIME))

log "✅ Backup downloaded (${DOWNLOAD_DURATION}s)"

# Download checksum file if exists
CHECKSUM_FILE="${FILE_NAME%.enc}.md5"
CHECKSUM_S3_PATH="s3://${S3_BUCKET}/${FILE_TYPE}/${CHECKSUM_FILE}"
CHECKSUM_LOCAL_PATH="$BACKUP_ROOT/$FILE_TYPE/$CHECKSUM_FILE"

if AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
aws s3 ls "$CHECKSUM_S3_PATH" --region "$S3_REGION" &>/dev/null; then
  log "📥 Downloading checksum..."

  AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
  aws s3 cp "$CHECKSUM_S3_PATH" "$CHECKSUM_LOCAL_PATH" \
    --region "$S3_REGION" \
    2>>"$LOG_FILE" || log "${YELLOW}⚠️  Checksum download failed${NC}"

  log "✅ Checksum downloaded"
fi

# Verify download
log "🔍 Verifying download..."
LOCAL_SIZE=$(stat -c%s "$LOCAL_PATH" 2>/dev/null || stat -f%z "$LOCAL_PATH")

if [ "$LOCAL_SIZE" != "$CLOUD_SIZE" ]; then
  error_exit "Download verification failed: size mismatch (cloud: $CLOUD_SIZE, local: $LOCAL_SIZE)"
fi

log "✅ Download verified"

# Verify checksum if available
if [ -f "$CHECKSUM_LOCAL_PATH" ]; then
  log "🔐 Verifying checksum..."
  EXPECTED_CHECKSUM=$(cat "$CHECKSUM_LOCAL_PATH")

  if [[ "$LOCAL_PATH" == *.gz ]] && [[ "$LOCAL_PATH" != *.enc ]]; then
    ACTUAL_CHECKSUM=$(md5sum "$LOCAL_PATH" | awk '{print $1}')

    if [ "$EXPECTED_CHECKSUM" != "$ACTUAL_CHECKSUM" ]; then
      error_exit "Checksum mismatch!"
    fi

    log "✅ Checksum valid"
  fi
fi

# Final summary
LOCAL_SIZE_HUMAN=$(du -h "$LOCAL_PATH" | cut -f1)

log ""
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "${GREEN}✅ CLOUD DOWNLOAD COMPLETED${NC}"
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "File: $FILE_NAME"
log "Size: $LOCAL_SIZE_HUMAN"
log "Local path: $LOCAL_PATH"
log "Download time: ${DOWNLOAD_DURATION}s"
log "Download log: $LOG_FILE"

echo ""
echo "✅ Backup downloaded successfully"
echo "Local path: $LOCAL_PATH"
echo ""
echo "To restore this backup, run:"
echo "  ./restore-database.sh $LOCAL_PATH"
