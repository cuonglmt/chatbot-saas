# PostgreSQL Automated Backup System

Comprehensive backup solution với compression, encryption, verification, và cloud storage support.

## Tính năng

✅ **Automated Backups**
- pg_dump với compression (gzip -9)
- Optional AES-256 encryption
- MD5 checksum generation
- Disk space validation
- Slack/Email notifications

✅ **Backup Verification**
- Automated restore testing
- Schema validation
- Data integrity checks
- Verification reports

✅ **Disaster Recovery**
- Safe restore với rollback
- Safety backup creation
- Connection termination
- Database recreation

✅ **Retention Management**
- Daily: 30 days
- Weekly: 4 weeks
- Monthly: 12 months
- Automatic cleanup

✅ **Cloud Storage (Optional)**
- S3/R2 compatible
- Upload/Download automation
- Checksum validation
- Storage class optimization

---

## Cấu trúc thư mục

```
backups/
├── daily/                      # Backups hàng ngày
├── weekly/                     # Backups hàng tuần
├── monthly/                    # Backups hàng tháng
├── verification-reports/       # Báo cáo verification
├── safety/                     # Safety backups trước restore
└── logs/                       # Operation logs
```

---

## Cài đặt

### 1. Cấu hình

Copy file config template:
```bash
cp backup-config.env backup-config.local.env
```

Chỉnh sửa `backup-config.local.env`:
```bash
# Database Connection
POSTGRES_DB="chatbot_dev"
POSTGRES_USER="postgres"
POSTGRES_PASSWORD="your-password"
POSTGRES_HOST="localhost"
POSTGRES_PORT="5432"

# Backup Location
BACKUP_ROOT="./backups"

# Encryption (Optional)
ENABLE_ENCRYPTION="false"
BACKUP_ENCRYPTION_KEY=""

# Cloud Storage (Optional)
ENABLE_CLOUD_UPLOAD="false"
S3_BUCKET="your-bucket-name"
S3_REGION="auto"
AWS_ACCESS_KEY_ID="your-access-key"
AWS_SECRET_ACCESS_KEY="your-secret-key"

# Notifications (Optional)
SLACK_WEBHOOK_URL="https://hooks.slack.com/services/YOUR/WEBHOOK"
```

### 2. Tạo thư mục

```bash
mkdir -p backups/{daily,weekly,monthly,verification-reports,safety,logs}
```

### 3. Kiểm tra dependencies

```bash
# PostgreSQL client
which pg_dump psql

# Compression
which gzip

# Encryption (nếu dùng)
which openssl

# Cloud storage (nếu dùng)
which aws
```

---

## Sử dụng

### Backup Database

**Manual backup:**
```bash
./backup-database.sh
```

**Với custom config:**
```bash
POSTGRES_PASSWORD="mypass" ./backup-database.sh
```

**Output:**
```
🚀 Starting PostgreSQL backup
Database: chatbot_dev
📦 Dumping database...
✅ Database dumped successfully (125MB, 45s)
🗜️  Compressing backup...
✅ Backup compressed (18MB)
🔐 Generating checksum...
✅ Checksum: a1b2c3d4e5f6...
✅ Backup completed successfully!
```

### Verify Backup

**Verify latest backup:**
```bash
./verify-backup.sh
```

**Verify specific backup:**
```bash
./verify-backup.sh backups/daily/chatbot_dev_2026-05-12_10-30-00.sql.gz
```

**Output:**
```
🔍 Starting backup verification
📦 Preparing backup file...
✅ Backup prepared (125MB)
🏗️  Creating test database...
📥 Restoring backup to test database...
✅ Backup restored successfully (23s)
🔍 Validating database structure...
✅ Found 15 tables
🔍 Validating data integrity...
  • organizations: 3 rows
  • chatwoot_accounts: 2 rows
  • chatwoot_conversations: 252 rows
  • chatwoot_messages: 2198 rows
✅ VERIFICATION PASSED
```

### Restore Database

**⚠️ WARNING:** Restore sẽ OVERWRITE database hiện tại!

**List available backups:**
```bash
./restore-database.sh
```

**Restore specific backup:**
```bash
./restore-database.sh backups/daily/chatbot_dev_2026-05-12_10-30-00.sql.gz
```

**Interactive confirmation:**
```
⚠️  WARNING: This will OVERWRITE the current database: chatbot_dev
⚠️  WARNING: All existing data will be LOST!

Type 'RESTORE' to confirm: RESTORE
```

**Process:**
1. Tạo safety backup của database hiện tại
2. Decompress/decrypt backup file
3. Drop database hiện tại
4. Create database mới
5. Restore từ backup
6. Validate restoration
7. Nếu thất bại → rollback về safety backup

### Cleanup Old Backups

**Manual cleanup:**
```bash
./cleanup-old-backups.sh
```

**Output:**
```
🧹 Starting backup cleanup
Retention policy:
  • Daily backups: 30 days
  • Weekly backups: 28 days
  • Monthly backups: 365 days

📂 Cleaning daily backups...
  🗑️  Deleting: chatbot_dev_2026-04-01_10-00-00.sql.gz (15MB, created: 2026-04-01)
✅ Freed 15MB from daily backups

📊 Current backup storage:
  • daily: 250MB (30 files)
  • weekly: 80MB (4 files)
  • monthly: 180MB (12 files)
  • Total: 510MB
  • Available: 50GB

✅ CLEANUP COMPLETED
Files deleted: 5
Space freed: 75MB
```

### Cloud Upload (Optional)

**Upload latest backup:**
```bash
./upload-to-cloud.sh
```

**Upload specific backup:**
```bash
./upload-to-cloud.sh backups/daily/chatbot_dev_2026-05-12_10-30-00.sql.gz
```

### Cloud Download (Optional)

**List available backups:**
```bash
./download-from-cloud.sh
```

**Download specific backup:**
```bash
./download-from-cloud.sh daily/chatbot_dev_2026-05-12_10-30-00.sql.gz
```

---

## Automation

### Cron Jobs

**Daily backup (2 AM):**
```cron
0 2 * * * cd /path/to/chatbot-saas && ./scripts/backup/backup-database.sh >> /var/log/backup-daily.log 2>&1
```

**Weekly backup (Sunday 3 AM):**
```cron
0 3 * * 0 cd /path/to/chatbot-saas && ./scripts/backup/backup-database.sh && mv backups/daily/*.sql.gz backups/weekly/
```

**Monthly backup (1st of month, 4 AM):**
```cron
0 4 1 * * cd /path/to/chatbot-saas && ./scripts/backup/backup-database.sh && mv backups/daily/*.sql.gz backups/monthly/
```

**Verify latest backup (Daily 5 AM):**
```cron
0 5 * * * cd /path/to/chatbot-saas && ./scripts/backup/verify-backup.sh >> /var/log/backup-verify.log 2>&1
```

**Cleanup old backups (Weekly, Sunday 6 AM):**
```cron
0 6 * * 0 cd /path/to/chatbot-saas && ./scripts/backup/cleanup-old-backups.sh >> /var/log/backup-cleanup.log 2>&1
```

**Upload to cloud (Daily 7 AM):**
```cron
0 7 * * * cd /path/to/chatbot-saas && ./scripts/backup/upload-to-cloud.sh >> /var/log/backup-cloud.log 2>&1
```

### Install cron jobs

**Edit crontab:**
```bash
crontab -e
```

**Copy-paste các cron jobs ở trên, điều chỉnh paths**

**Verify cron jobs:**
```bash
crontab -l
```

---

## Security

### Encryption

**Enable encryption:**
```bash
# Generate strong key
ENCRYPTION_KEY=$(openssl rand -base64 32)

# Add to config
echo "ENABLE_ENCRYPTION=true" >> backup-config.local.env
echo "BACKUP_ENCRYPTION_KEY=$ENCRYPTION_KEY" >> backup-config.local.env
```

**⚠️ Important:** Lưu encryption key an toàn! Mất key = mất backup!

**Store key securely:**
```bash
# Option 1: Environment variable
export BACKUP_ENCRYPTION_KEY="your-key-here"

# Option 2: Vault service (recommended)
vault kv put secret/backup encryption_key="your-key-here"

# Option 3: AWS Secrets Manager
aws secretsmanager create-secret --name backup-encryption-key --secret-string "your-key-here"
```

### File Permissions

```bash
# Config file - only owner can read
chmod 600 backup-config.local.env

# Scripts - owner can execute
chmod 700 *.sh

# Backup directory - only owner access
chmod 700 backups/
```

### Network Security

**PostgreSQL:**
- Sử dụng SSL connections: `PGSSLMODE=require`
- Restrict database user permissions
- Use strong passwords

**Cloud Storage:**
- Use IAM roles thay vì access keys (trên AWS EC2)
- Enable bucket encryption
- Set lifecycle policies
- Enable versioning

---

## Monitoring

### Check Logs

```bash
# Latest backup log
tail -f backups/logs/backup_$(date +%Y-%m-%d).log

# Latest verification log
tail -f backups/logs/verification_$(date +%Y-%m-%d).log

# Latest restore log
tail -f backups/logs/restore_*.log
```

### Slack Notifications

Backup system tự động gửi notifications về:
- ✅ Backup success
- ❌ Backup failures
- ⚠️ Low disk space
- 🔍 Verification results

**Setup:**
1. Tạo Slack webhook: https://api.slack.com/messaging/webhooks
2. Add webhook URL vào config:
   ```bash
   SLACK_WEBHOOK_URL="https://hooks.slack.com/services/YOUR/WEBHOOK"
   ```

### Metrics to Monitor

**Backup Health:**
- Backup success rate: >99%
- Backup duration: <5 minutes
- Backup size growth: track trends
- Verification pass rate: 100%

**Storage:**
- Disk usage: <80% capacity
- Backup retention compliance
- Cloud storage costs

**Operations:**
- Failed backup alerts
- Restore test frequency
- Recovery time objective (RTO)
- Recovery point objective (RPO)

---

## Troubleshooting

### Backup Failures

**Error: "pg_dump not found"**
```bash
# Install PostgreSQL client tools
# Ubuntu/Debian
sudo apt-get install postgresql-client

# macOS
brew install postgresql
```

**Error: "Insufficient disk space"**
```bash
# Check disk space
df -h backups/

# Run cleanup
./cleanup-old-backups.sh

# Increase retention if needed
```

**Error: "Connection refused"**
```bash
# Check PostgreSQL is running
psql -h localhost -U postgres -c "SELECT version();"

# Check credentials
echo $POSTGRES_PASSWORD

# Check firewall
telnet localhost 5432
```

### Verification Failures

**Error: "Restore failed"**
- Check backup file integrity (checksum)
- Verify disk space on test database
- Check PostgreSQL logs
- Try manual restore

**Error: "No tables found"**
- Backup file corrupted
- Wrong database format
- Encryption key incorrect

### Restore Failures

**Error: "Failed to drop database"**
```bash
# Manually terminate connections
psql -U postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'chatbot_dev';"
```

**Error: "Rollback failed"**
- Safety backup location: `backups/safety/`
- Manual restore from safety backup
- Contact DBA if critical

### Cloud Upload Failures

**Error: "AWS CLI not found"**
```bash
# Install AWS CLI
pip install awscli

# Configure credentials
aws configure
```

**Error: "Access denied"**
- Check AWS credentials
- Verify bucket permissions
- Check bucket region

---

## Performance Tuning

### Faster Backups

**Parallel compression:**
```bash
# Use pigz instead of gzip
sudo apt-get install pigz

# Modify backup-database.sh
# Replace: gzip -9 "$BACKUP_FILE"
# With: pigz -9 "$BACKUP_FILE"
```

**Network optimization:**
```bash
# If database on remote host
# Use compression in pg_dump
pg_dump --compress=9 ...
```

### Smaller Backups

**Exclude large tables:**
```bash
pg_dump --exclude-table=logs --exclude-table=audit_trail ...
```

**Compress better:**
```bash
# Use xz instead of gzip (slower but smaller)
xz -9 backup.sql  # ~50% smaller than gzip
```

---

## Disaster Recovery Plan

### RTO (Recovery Time Objective): 30 minutes

**Steps:**
1. Identify latest valid backup (5 min)
2. Download from cloud if needed (10 min)
3. Restore database (10 min)
4. Verify restoration (5 min)

### RPO (Recovery Point Objective): 24 hours

- Daily backups at 2 AM
- Maximum data loss: 1 day
- Consider hourly backups for critical systems

### Recovery Scenarios

**Scenario 1: Database corruption**
```bash
# 1. Stop application
pm2 stop chatbot-api

# 2. Restore latest backup
./restore-database.sh backups/daily/latest.sql.gz

# 3. Verify data
psql -c "SELECT COUNT(*) FROM organizations;"

# 4. Restart application
pm2 start chatbot-api
```

**Scenario 2: Accidental data deletion**
```bash
# 1. Identify deletion time
# 2. Find backup before deletion
ls -lt backups/daily/

# 3. Restore that backup
./restore-database.sh backups/daily/chatbot_dev_2026-05-11_02-00-00.sql.gz

# 4. Verify restored data
```

**Scenario 3: Complete data center failure**
```bash
# 1. Provision new server
# 2. Install PostgreSQL
# 3. Download backups from cloud
./download-from-cloud.sh daily/latest.sql.gz

# 4. Restore database
./restore-database.sh backups/daily/latest.sql.gz

# 5. Deploy application
# 6. Update DNS/load balancer
```

---

## Testing

### Test Backup

```bash
# Run manual backup
./backup-database.sh

# Check output
ls -lh backups/daily/

# Verify checksum
md5sum backups/daily/*.sql.gz
```

### Test Verification

```bash
# Verify latest backup
./verify-backup.sh

# Check verification report
cat backups/verification-reports/verification_$(date +%Y-%m-%d).log
```

### Test Restore (on test database)

```bash
# Create test config
cp backup-config.local.env backup-config.test.env

# Edit: POSTGRES_DB="chatbot_test"
# Run restore test
POSTGRES_DB="chatbot_test" ./restore-database.sh backups/daily/latest.sql.gz
```

### Test Cloud Storage

```bash
# Upload test
./upload-to-cloud.sh backups/daily/latest.sql.gz

# Verify upload
aws s3 ls s3://your-bucket/daily/

# Download test
./download-from-cloud.sh daily/latest.sql.gz

# Verify downloaded file
md5sum backups/daily/latest.sql.gz
```

---

## Best Practices

✅ **DO:**
- Test restore process monthly
- Monitor backup success rate
- Keep encryption keys secure
- Document recovery procedures
- Automate everything
- Test disaster recovery plan quarterly
- Monitor disk space
- Set up alerting
- Version control backup scripts

❌ **DON'T:**
- Store backups only locally
- Skip verification
- Ignore failed backups
- Hardcode credentials
- Forget to test restores
- Ignore disk space warnings
- Use weak encryption keys
- Commit backup files to git
- Store encryption keys in config files

---

## Maintenance

### Weekly Tasks
- [ ] Review backup logs
- [ ] Check disk space
- [ ] Verify latest backup
- [ ] Check cloud storage costs

### Monthly Tasks
- [ ] Test restore process
- [ ] Review retention policy
- [ ] Update documentation
- [ ] Audit access logs

### Quarterly Tasks
- [ ] Disaster recovery drill
- [ ] Security audit
- [ ] Performance review
- [ ] Update dependencies

---

## Support

**Documentation:**
- System Architecture: `../../docs/system-architecture.md`
- Code Standards: `../../docs/code-standards.md`

**Logs:**
- Backup logs: `backups/logs/`
- Verification reports: `backups/verification-reports/`

**Issues:**
- Check logs first
- Review troubleshooting section
- Contact DevOps team

---

## Version History

- **v1.0.0** (2026-05-12): Initial backup system
  - Automated backups với compression
  - Verification và restore scripts
  - Retention policy enforcement
  - Cloud storage support
  - Slack notifications

---

**Status:** Production Ready ✅
**Tested:** Yes ✅
**Documented:** Yes ✅
