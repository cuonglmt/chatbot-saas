# Disaster Recovery Plan (DRP)

**Project:** Multi-Tenant AI Chatbot SaaS
**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Owner:** DevOps Team
**Review Cycle:** Quarterly

---

## Executive Summary

Comprehensive disaster recovery plan cho chatbot-saas platform với RTO (Recovery Time Objective) 30 phút và RPO (Recovery Point Objective) 24 giờ.

**Scope:** Database failures, application crashes, infrastructure outages, data corruption, security incidents.

**Key Systems:**
- PostgreSQL Database (primary data store)
- Redis Queue (message processing)
- NestJS API Server (application logic)
- Chatwoot Integration (external dependency)

---

## Table of Contents

1. [Recovery Objectives](#recovery-objectives)
2. [Risk Assessment](#risk-assessment)
3. [Backup Strategy](#backup-strategy)
4. [Recovery Procedures](#recovery-procedures)
5. [Team Roles & Responsibilities](#team-roles--responsibilities)
6. [Communication Plan](#communication-plan)
7. [Testing & Maintenance](#testing--maintenance)
8. [Appendices](#appendices)

---

## Recovery Objectives

### RTO (Recovery Time Objective)

**Definition:** Maximum acceptable downtime

| System | RTO | Impact |
|--------|-----|--------|
| Database | 30 minutes | High - no data access |
| API Server | 15 minutes | High - service unavailable |
| Redis Queue | 10 minutes | Medium - delayed message processing |
| Chatwoot Integration | 1 hour | Low - manual fallback available |

### RPO (Recovery Point Objective)

**Definition:** Maximum acceptable data loss

| System | RPO | Backup Frequency |
|--------|-----|------------------|
| Database | 24 hours | Daily at 2 AM |
| Application Config | 0 hours | Version controlled (Git) |
| Redis Queue | 1 hour | Persistent disk, not backed up |
| User Files/Attachments | 24 hours | Included in database backup |

### Business Impact

**Tier 1 - Critical (RTO <30 min):**
- Database failure
- Complete API outage
- Data corruption

**Tier 2 - High (RTO <2 hours):**
- Regional outage
- Partial service degradation
- Third-party integration failures

**Tier 3 - Medium (RTO <4 hours):**
- Non-critical feature failures
- Performance degradation
- Monitoring system failures

---

## Risk Assessment

### Threat Analysis

| Threat | Likelihood | Impact | Priority | Mitigation |
|--------|-----------|--------|----------|------------|
| Database corruption | Medium | Critical | P1 | Daily backups + verification |
| Accidental data deletion | Medium | High | P1 | RLS policies + audit logs |
| Hardware failure | Low | Critical | P1 | Cloud hosting (auto-failover) |
| Cyber attack | Medium | Critical | P1 | Security hardening + monitoring |
| Software bug | High | Medium | P2 | Comprehensive testing + rollback |
| Human error | High | Medium | P2 | Access controls + confirmation prompts |
| Natural disaster | Low | Critical | P3 | Multi-region backups |
| Third-party outage | Medium | Medium | P3 | Graceful degradation |

### Single Points of Failure

**Identified:**
1. ❌ Database (single instance) → **Mitigation:** Daily backups + replication
2. ❌ API Server (single instance) → **Mitigation:** Load balancer + auto-scaling
3. ❌ Redis Queue (single instance) → **Mitigation:** Redis Sentinel/Cluster
4. ❌ Cloud provider (vendor lock-in) → **Mitigation:** Multi-cloud strategy

**Addressed:**
1. ✅ Git repository (GitHub) → Multiple clones
2. ✅ Secrets management → Environment variables + vault
3. ✅ Monitoring → Multiple alerting channels

---

## Backup Strategy

### Database Backups

**Implementation:** PostgreSQL pg_dump với automated scripts

**Backup Schedule:**
```
Daily:   2 AM (retention: 30 days)
Weekly:  Sunday 3 AM (retention: 4 weeks)
Monthly: 1st of month 4 AM (retention: 12 months)
```

**Backup Location:**
- **Primary:** Local server `/var/backups/chatbot-saas/`
- **Secondary:** S3/R2 cloud storage (optional)

**Backup Format:**
- Plain SQL dump
- Gzip compression (70-90% reduction)
- Optional AES-256 encryption
- MD5 checksum verification

**Backup Verification:**
- Automated restore test to temporary database
- Schema validation
- Row count checks
- Daily verification reports

**Storage Requirements:**
- Daily: ~20MB compressed per backup
- Monthly total: ~600MB (30 days)
- Annual total: ~7GB (with weekly/monthly archives)

### Application Backups

**Code Repository:**
- Git version control (GitHub)
- Protected main/master branch
- Automated CI/CD pipelines

**Configuration:**
- `.env` files (NOT committed to git)
- Stored in secure vault
- Documented in disaster recovery runbook

**Infrastructure as Code:**
- Docker configurations
- Kubernetes manifests (if applicable)
- Nginx configurations

---

## Recovery Procedures

### Scenario 1: Database Corruption

**Detection:**
- Application errors accessing database
- Data integrity check failures
- Database crash logs

**Recovery Steps:**

**1. Assess Damage (5 min)**
```bash
# Check database status
psql -U postgres -c "SELECT version();"

# Check for corruption
psql chatbot_dev -c "SELECT COUNT(*) FROM organizations;"

# Check logs
tail -100 /var/log/postgresql/postgresql.log
```

**2. Stop Application (2 min)**
```bash
pm2 stop chatbot-api
pm2 stop chatbot-worker
```

**3. Identify Latest Valid Backup (3 min)**
```bash
cd /var/backups/chatbot-saas
ls -lht daily/ | head -5

# Verify checksum
md5sum -c daily/latest.sql.gz.md5
```

**4. Restore Database (15 min)**
```bash
cd /path/to/chatbot-saas/scripts/backup

# Restore from local backup
./restore-database.sh ../../backups/daily/chatbot_dev_2026-05-12_02-00-00.sql.gz

# Confirm: Type "RESTORE" when prompted
```

**5. Verify Restoration (3 min)**
```bash
# Check table counts
psql chatbot_dev -c "SELECT COUNT(*) FROM organizations;"
psql chatbot_dev -c "SELECT COUNT(*) FROM chatwoot_messages;"

# Check latest records
psql chatbot_dev -c "SELECT * FROM organizations ORDER BY created_at DESC LIMIT 5;"
```

**6. Restart Application (2 min)**
```bash
pm2 start chatbot-api
pm2 start chatbot-worker

# Check health
curl http://localhost:3000/api/v1/health
```

**Total Time:** ~30 minutes (meets RTO)

---

### Scenario 2: Accidental Data Deletion

**Detection:**
- User reports missing data
- Monitoring alerts on row count drop
- Audit logs showing DELETE operations

**Recovery Steps:**

**1. Identify Deletion Time (5 min)**
```bash
# Check audit logs
psql chatbot_dev -c "SELECT * FROM audit_log WHERE action='DELETE' ORDER BY timestamp DESC LIMIT 10;"

# Or application logs
grep "DELETE" /var/log/chatbot-api/application.log | tail -20
```

**2. Find Backup Before Deletion (5 min)**
```bash
# List backups with timestamps
ls -lt /var/backups/chatbot-saas/daily/

# If deletion was today, use yesterday's backup
BACKUP_DATE=$(date -d "yesterday" +%Y-%m-%d)
BACKUP_FILE="/var/backups/chatbot-saas/daily/chatbot_dev_${BACKUP_DATE}_02-00-00.sql.gz"
```

**3. Restore to Temporary Database (10 min)**
```bash
# Create temp database
psql -U postgres -c "CREATE DATABASE chatbot_temp;"

# Restore backup to temp
gunzip -c "$BACKUP_FILE" | psql chatbot_temp

# Verify deleted data exists
psql chatbot_temp -c "SELECT * FROM organizations WHERE id='deleted-org-id';"
```

**4. Extract and Restore Deleted Data (10 min)**
```bash
# Export deleted records
psql chatbot_temp -c "\COPY (SELECT * FROM organizations WHERE id='deleted-org-id') TO '/tmp/deleted_org.csv' CSV HEADER;"

# Import to production
psql chatbot_dev -c "\COPY organizations FROM '/tmp/deleted_org.csv' CSV HEADER;"

# Verify restoration
psql chatbot_dev -c "SELECT * FROM organizations WHERE id='deleted-org-id';"
```

**5. Cleanup (2 min)**
```bash
psql -U postgres -c "DROP DATABASE chatbot_temp;"
rm /tmp/deleted_org.csv
```

**Total Time:** ~32 minutes

---

### Scenario 3: Complete Data Center Failure

**Detection:**
- Entire infrastructure unreachable
- All health checks failing
- Cloud provider status page shows outage

**Recovery Steps:**

**1. Assess Situation (10 min)**
- Check cloud provider status page
- Verify if multi-region failover possible
- Determine if new infrastructure needed

**2. Provision New Infrastructure (30 min)**
```bash
# On new server
# Install dependencies
sudo apt-get update
sudo apt-get install postgresql-14 redis-server nodejs npm

# Clone repository
git clone https://github.com/your-org/chatbot-saas.git
cd chatbot-saas
npm install

# Configure environment
cp .env.example .env
# Edit .env with production values
```

**3. Download Latest Backup from Cloud (15 min)**
```bash
cd scripts/backup

# List available backups
./download-from-cloud.sh

# Download latest
./download-from-cloud.sh daily/chatbot_dev_latest.sql.gz
```

**4. Restore Database (15 min)**
```bash
# Create database
sudo -u postgres createdb chatbot_dev

# Restore backup
./restore-database.sh ../../backups/daily/chatbot_dev_latest.sql.gz
```

**5. Deploy Application (20 min)**
```bash
# Build application
npm run build

# Start services
pm2 start ecosystem.config.js

# Verify health
curl http://localhost:3000/api/v1/health
```

**6. Update DNS/Load Balancer (10 min)**
- Update DNS records to point to new server
- Update load balancer configuration
- Test from external network

**Total Time:** ~100 minutes (1h 40min)
**Exceeds RTO** - Consider:
- Pre-provisioned standby infrastructure
- Multi-region active-active setup
- Automated failover

---

### Scenario 4: Ransomware Attack

**Detection:**
- Files encrypted/inaccessible
- Ransom note on server
- Database connection failures
- Monitoring alerts

**Recovery Steps:**

**1. Isolate Systems (IMMEDIATE - 5 min)**
```bash
# Disconnect from network
sudo ip link set eth0 down

# Stop all services
pm2 stop all
sudo systemctl stop postgresql
sudo systemctl stop redis

# Preserve evidence
sudo dd if=/dev/sda of=/media/backup/forensic_image.dd bs=4M
```

**2. Assess Damage (15 min)**
- Identify affected files/databases
- Check if backups are compromised
- Document timeline of infection

**3. Notify Stakeholders (10 min)**
- Security team
- Management
- Users (if data breach)
- Law enforcement (if required)

**4. Clean Slate Recovery (60 min)**
```bash
# On new/clean server
# Verify backups are pre-infection
cd /secure/backup/location

# Check backup dates
ls -lh daily/

# Use backup from before infection
CLEAN_BACKUP="chatbot_dev_2026-05-10_02-00-00.sql.gz"

# Restore to new infrastructure
./restore-database.sh "$CLEAN_BACKUP"
```

**5. Security Hardening (30 min)**
- Update all passwords
- Rotate API keys
- Update security patches
- Enable 2FA
- Review access logs
- Implement additional monitoring

**6. Post-Incident Review (24 hours)**
- Root cause analysis
- Update security policies
- Implement preventive measures
- Document lessons learned

**Total Time:** ~2 hours + security review

---

## Team Roles & Responsibilities

### Incident Commander
**Primary:** DevOps Lead
**Backup:** Senior Backend Engineer

**Responsibilities:**
- Declare disaster
- Coordinate recovery efforts
- Make critical decisions
- Communicate with stakeholders

### Database Recovery Lead
**Primary:** Database Administrator
**Backup:** Backend Engineer

**Responsibilities:**
- Execute database recovery
- Verify data integrity
- Coordinate with Incident Commander

### Application Recovery Lead
**Primary:** Backend Team Lead
**Backup:** Senior Backend Engineer

**Responsibilities:**
- Deploy application
- Configure services
- Run smoke tests

### Communication Lead
**Primary:** Product Manager
**Backup:** CTO

**Responsibilities:**
- Internal communications
- Customer notifications
- Status page updates
- Post-mortem report

### Security Lead
**Primary:** Security Engineer
**Backup:** DevOps Lead

**Responsibilities:**
- Security assessment
- Incident investigation
- Preventive recommendations

---

## Communication Plan

### Internal Communication

**During Incident:**
- **Slack:** #incidents channel (real-time updates)
- **Email:** incidents@company.com (major updates)
- **Phone:** For critical escalations (on-call rotation)

**Update Frequency:**
- Every 15 minutes during active recovery
- Every hour during stabilization
- Final post-mortem within 48 hours

### External Communication

**Status Page:** status.chatbot-saas.com
- Update every 30 minutes
- Clear incident description
- Expected resolution time

**Customer Notifications:**
- Email for incidents >1 hour
- In-app notification for service degradation
- Post-mortem summary (optional)

### Escalation Path

```
Level 1: On-call Engineer (0-15 min)
    ↓
Level 2: DevOps Lead (15-30 min)
    ↓
Level 3: CTO (30-60 min)
    ↓
Level 4: CEO (>60 min or data breach)
```

---

## Testing & Maintenance

### Testing Schedule

**Monthly:**
- [ ] Backup restore test (random backup)
- [ ] Verify backup automation running
- [ ] Check disk space availability

**Quarterly:**
- [ ] Full disaster recovery drill
- [ ] Update contact information
- [ ] Review and update procedures
- [ ] Test communication channels

**Annually:**
- [ ] Tabletop exercise with leadership
- [ ] Update risk assessment
- [ ] Review insurance coverage
- [ ] External audit (if applicable)

### Testing Checklist

**Backup Restore Test:**
```bash
# 1. Select random backup
BACKUP=$(ls -1 /var/backups/chatbot-saas/daily/*.sql.gz | shuf -n1)

# 2. Restore to test database
./scripts/backup/verify-backup.sh "$BACKUP"

# 3. Check verification report
cat /var/backups/chatbot-saas/verification-reports/latest.log

# 4. Document results
echo "$(date): Backup test PASSED" >> /var/log/dr-tests.log
```

**Full DR Drill:**
1. Schedule maintenance window
2. Simulate complete failure
3. Execute recovery procedures
4. Measure actual RTO/RPO
5. Document gaps and improvements
6. Update this document

### Maintenance Tasks

**Weekly:**
- Review backup logs
- Check monitoring alerts
- Verify cron jobs running

**Monthly:**
- Update emergency contacts
- Review access permissions
- Check cloud storage costs

**Quarterly:**
- Update this document
- Training for new team members
- Review insurance requirements

---

## Appendices

### A. Emergency Contacts

| Role | Primary | Phone | Email | Backup |
|------|---------|-------|-------|--------|
| Incident Commander | [Name] | [Phone] | [Email] | [Name] |
| Database Lead | [Name] | [Phone] | [Email] | [Name] |
| Application Lead | [Name] | [Phone] | [Email] | [Name] |
| Security Lead | [Name] | [Phone] | [Email] | [Name] |

**External Contacts:**
- Cloud Provider Support: [Phone/Email]
- Database Vendor Support: [Phone/Email]
- Security Firm: [Phone/Email]

### B. Critical Credentials

**Storage Location:** [Secure Vault URL]

**Required Access:**
- Database admin credentials
- Cloud provider credentials
- Git repository access
- Monitoring system access
- DNS management credentials

### C. System Inventory

| System | Version | Location | Backup Freq |
|--------|---------|----------|-------------|
| PostgreSQL | 14.x | [IP/Region] | Daily |
| Redis | 6.x | [IP/Region] | Persistent |
| API Server | Node 20.x | [IP/Region] | N/A (stateless) |
| Load Balancer | Nginx 1.x | [IP/Region] | Config in Git |

### D. Quick Reference Commands

**Check System Status:**
```bash
# Database
psql -U postgres -c "SELECT version();"
systemctl status postgresql

# Application
pm2 status
curl http://localhost:3000/api/v1/health

# Redis
redis-cli ping
```

**Emergency Stop:**
```bash
pm2 stop all
sudo systemctl stop postgresql
sudo systemctl stop redis
```

**View Logs:**
```bash
# Application
tail -100 /var/log/chatbot-api/application.log

# Database
tail -100 /var/log/postgresql/postgresql.log

# System
journalctl -u chatbot-api -n 100
```

### E. Backup Script Locations

```
/path/to/chatbot-saas/scripts/backup/
├── backup-database.sh          # Main backup script
├── verify-backup.sh            # Verification script
├── restore-database.sh         # Restore script
├── cleanup-old-backups.sh      # Retention policy
├── upload-to-cloud.sh          # Cloud upload
├── download-from-cloud.sh      # Cloud download
├── backup-config.env           # Configuration template
└── README.md                   # Documentation
```

### F. Runbook Links

- [System Architecture](./system-architecture.md)
- [Backup System README](../scripts/backup/README.md)
- [Code Standards](./code-standards.md)
- [Monitoring Setup](./monitoring/index.md)

---

## Document History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0.0 | 2026-05-12 | DevOps Team | Initial disaster recovery plan |

---

## Approval

| Role | Name | Signature | Date |
|------|------|-----------|------|
| CTO | | | |
| DevOps Lead | | | |
| Security Lead | | | |

---

**Next Review Date:** 2026-08-12 (Quarterly)
**Document Owner:** DevOps Team
**Status:** Active ✅
