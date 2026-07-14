#!/bin/bash

# Cloud Backup Upload Script
# Uploads backups to S3/R2 compatible storage (optional)

set -e

# Source config if exists
if [ -f "$(dirname "$0")/backup-config.env" ]; then
  source "$(dirname "$0")/backup-config.env"
fi

# Configuration
BACKUP_ROOT="${BACKUP_ROOT:-$(pwd)/backups}"
ENABLE_CLOUD="${ENABLE_CLOUD_UPLOAD:-false}"
S3_BUCKET="${S3_BUCKET:-}"
S3_REGION="${S3_REGION:-auto}"
AWS_ACCESS_KEY="${AWS_ACCESS_KEY_ID:-}"
AWS_SECRET_KEY="${AWS_SECRET_ACCESS_KEY:-}"
DATE=$(date +%Y-%m-%d)
LOG_FILE="$BACKUP_ROOT/logs/cloud_upload_${DATE}.log"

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

# Check if cloud upload is enabled
if [ "$ENABLE_CLOUD" != "true" ]; then
  log "Cloud upload disabled (ENABLE_CLOUD_UPLOAD=false)"
  exit 0
fi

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

log "${GREEN}☁️  Starting cloud backup upload${NC}"
log "Bucket: $S3_BUCKET"
log "Region: $S3_REGION"

# Get backup file to upload
BACKUP_FILE="$1"

if [ -z "$BACKUP_FILE" ]; then
  # Upload latest backup if not specified
  LATEST_BACKUP=$(find "$BACKUP_ROOT/daily" -type f \( -name "*.sql.gz" -o -name "*.sql.gz.enc" \) -printf '%T@ %p\n' | sort -rn | head -1 | cut -d' ' -f2)
  if [ -z "$LATEST_BACKUP" ]; then
    error_exit "No backup files found"
  fi
  BACKUP_FILE="$LATEST_BACKUP"
fi

if [ ! -f "$BACKUP_FILE" ]; then
  error_exit "Backup file not found: $BACKUP_FILE"
fi

# Get file info
FILE_NAME=$(basename "$BACKUP_FILE")
FILE_SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
FILE_TYPE="daily"

if [[ "$BACKUP_FILE" == *"/weekly/"* ]]; then
  FILE_TYPE="weekly"
elif [[ "$BACKUP_FILE" == *"/monthly/"* ]]; then
  FILE_TYPE="monthly"
fi

log "File: $FILE_NAME (${FILE_SIZE})"
log "Type: $FILE_TYPE"

# Set S3 path
S3_PATH="s3://${S3_BUCKET}/${FILE_TYPE}/${FILE_NAME}"
CHECKSUM_FILE="${BACKUP_FILE%.enc}.md5"

# Upload backup file
log "📤 Uploading backup to cloud..."
START_TIME=$(date +%s)

AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
aws s3 cp "$BACKUP_FILE" "$S3_PATH" \
  --region "$S3_REGION" \
  --storage-class STANDARD_IA \
  2>>"$LOG_FILE" || error_exit "Upload failed"

END_TIME=$(date +%s)
UPLOAD_DURATION=$((END_TIME - START_TIME))

log "✅ Backup uploaded (${UPLOAD_DURATION}s)"

# Upload checksum file if exists
if [ -f "$CHECKSUM_FILE" ]; then
  log "📤 Uploading checksum..."
  CHECKSUM_S3_PATH="s3://${S3_BUCKET}/${FILE_TYPE}/$(basename "$CHECKSUM_FILE")"

  AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
  aws s3 cp "$CHECKSUM_FILE" "$CHECKSUM_S3_PATH" \
    --region "$S3_REGION" \
    2>>"$LOG_FILE" || log "${YELLOW}⚠️  Checksum upload failed${NC}"

  log "✅ Checksum uploaded"
fi

# Verify upload
log "🔍 Verifying upload..."
CLOUD_SIZE=$(AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
aws s3 ls "$S3_PATH" --region "$S3_REGION" | awk '{print $3}')

LOCAL_SIZE=$(stat -c%s "$BACKUP_FILE" 2>/dev/null || stat -f%z "$BACKUP_FILE")

if [ "$CLOUD_SIZE" != "$LOCAL_SIZE" ]; then
  error_exit "Upload verification failed: size mismatch (local: $LOCAL_SIZE, cloud: $CLOUD_SIZE)"
fi

log "✅ Upload verified"

# List cloud backups
log ""
log "☁️  Cloud backups summary:"
for type in daily weekly monthly; do
  COUNT=$(AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$AWS_SECRET_KEY" \
  aws s3 ls "s3://${S3_BUCKET}/${type}/" --region "$S3_REGION" 2>/dev/null | wc -l || echo "0")
  log "  • $type: $COUNT files"
done

# Final summary
log ""
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "${GREEN}✅ CLOUD UPLOAD COMPLETED${NC}"
log "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "File: $FILE_NAME"
log "Size: $FILE_SIZE"
log "S3 path: $S3_PATH"
log "Upload time: ${UPLOAD_DURATION}s"
log "Upload log: $LOG_FILE"

echo ""
echo "✅ Backup uploaded to cloud successfully"
echo "S3 path: $S3_PATH"
