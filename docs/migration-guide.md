# Phase A Migration Guide

Complete guide for migrating top 20 customers from existing Supabase database to new multi-tenant schema.

## Overview

**Goal:** Migrate 20 organizations (~105 groups) from legacy single-tenant database to new multi-tenant architecture.

**Scope:**
- Organizations: 20 (top customers by group count)
- Departments: ~105 (Zalo OA groups)
- Users: ~20 (admin users from PICs)
- Data preserved: Zalo group IDs, Jira project IDs, PIC information

**Timeline:** ~30 minutes migration + validation

---

## Prerequisites

### 1. Environment Setup

Ensure you have:
- PostgreSQL with pgvector running (local or Supabase)
- Node.js 20+ with TypeScript
- Access to existing Supabase database (credentials)

### 2. Database Credentials

Create `.env` file in `apps/api/`:

```env
# New database (migration target)
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/chatbot_dev?schema=public"

# Old database (migration source)
OLD_DATABASE_URL="postgresql://postgres:[PASSWORD]@db.jdsginzjqmgdbpqxgfsg.supabase.co:5432/postgres"

# Or use REST API
SUPABASE_OLD_URL="https://jdsginzjqmgdbpqxgfsg.supabase.co"
SUPABASE_OLD_SERVICE_ROLE_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
```

---

## Step-by-Step Migration

### Step 1: Extract Data from Old Database

Extract top 20 customers with all their groups:

```bash
# Option A: Using psql
psql "$OLD_DATABASE_URL" -f scripts/extract-phase-a-data.sql -o data/phase-a-extract.json

# Option B: Using REST API (if psql not available)
curl "https://jdsginzjqmgdbpqxgfsg.supabase.co/rest/v1/rpc/extract_phase_a" \
  -H "apikey: $SUPABASE_OLD_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_OLD_SERVICE_ROLE_KEY" \
  > data/phase-a-extract.json
```

**Expected output:**
```json
[
  {
    "group_id": "3dd6cbe74781aedff790",
    "name": "[STM] [SAGAWA (MB) - SLG] Hỗ trợ hệ thống",
    "khach_hang": "SAGAWA",
    "customer": "sagawa",
    "id_jira": "12028",
    "pic_name": "Mỹ Duyên",
    "pic_id_jira": "712020:511fd673...",
    ...
  },
  ...
]
```

### Step 2: Setup Target Database

Run migrations and setup scripts:

```bash
# Generate Prisma client
npm run prisma:generate

# Run migrations to create tables
npm run prisma:migrate

# Setup extensions, functions, indexes, RLS
npm run db:setup
```

**Verify setup:**
```bash
psql "$DATABASE_URL" -c "
  SELECT tablename FROM pg_tables
  WHERE schemaname = 'public'
  ORDER BY tablename;
"
```

Should show 10+ tables including:
- organizations
- departments
- users
- knowledge_base
- conversations
- sla_policies
- etc.

### Step 3: Run Migration

Migrate Phase A data:

```bash
npm run migrate:phase-a
```

**Expected output:**
```
🚀 Starting Phase A Migration
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

📥 Loading Phase A data...
   ✅ Loaded 105 groups

📦 Processing 20 customers...

──────────────────────────────────────────────────
📦 SBC (38 groups)
──────────────────────────────────────────────────
   ✅ Organization: SBC
      Slug: sbc
      Systems: STM, SWM

   📁 Creating 38 departments:
      • Củ Chi - Hỗ trợ Dock Scheduling
      • Miền Đông - Hỗ trợ Customer portal
      ...

   👤 Admin User: [PIC Name]
      Email: [generated]@migrated.temp.com

   ⏱️  SLA Policy: Default Policy

...

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 Migration Summary
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Organizations:    20
Departments:      105
Users:            20
SLA Policies:     20
Errors:           0
Skipped:          0
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

✅ Phase A migration completed successfully!
```

### Step 4: Validate Migration

Run validation tests:

```bash
npm run validate:migration
```

**Validation checks:**
- ✅ Data counts match source
- ✅ No orphaned records
- ✅ RLS policies working
- ✅ Database size < 500 MB
- ✅ Migration metadata preserved

**Expected output:**
```
🔍 Phase A Migration Validation
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

📊 Validating data counts...
🔍 Validating data integrity...
🔐 Validating RLS policies...
💾 Validating database size...
📋 Validating migration metadata...

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 Validation Results
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

✅ Organizations Count
   Expected 20 organizations, got 20
   Expected: 20, Actual: 20

✅ Departments Count
   Expected 105 departments, got 105
   Expected: 105, Actual: 105

✅ RLS Organization Isolation
   Org1 context cannot access Org2 data
   Expected: 0, Actual: 0

✅ Database Size
   Database size 45.23 MB is well within free tier (500 MB)
   Expected: 500, Actual: 45

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Total Tests:  15
✅ Passed:    15
❌ Failed:    0
⚠️  Warnings:  0
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

✅ All validation tests PASSED!
```

---

## Data Mapping Reference

### Customer → Organization

| Source Field | Target Field | Transformation |
|--------------|--------------|----------------|
| `khach_hang` | `Organization.name` | Direct copy |
| `customer` | `Organization.slug` | Lowercase slug |
| `id_jira` | `settings.jira_project_id` | Preserved in JSON |
| `he_thong` | `settings.systems[]` | Array of systems (STM/SWM) |

### Group → Department

| Source Field | Target Field | Transformation |
|--------------|--------------|----------------|
| `name` | `Department.name` | Cleaned (remove prefixes) |
| `group_id` | `settings.zalo_group_id` | Preserved in JSON |
| `group_link` | `settings.zalo_group_link` | Preserved in JSON |
| - | `settings.region` | Extracted from name (MB/MN/MT) |
| - | `settings.function` | Extracted from name (support type) |

### PIC → User

| Source Field | Target Field | Transformation |
|--------------|--------------|----------------|
| `pic_name` | `User.fullName` | Direct copy |
| `pic_id_jira` | `settings.jira_user_id` | Preserved in JSON |
| - | `User.email` | Generated: slugify(name)@migrated.temp.com |
| - | `User.role` | Set to 'admin' |

---

## Troubleshooting

### Issue: Extract data fails with authentication error

**Symptom:**
```
psql: FATAL: password authentication failed
```

**Solution:**
- Verify `OLD_DATABASE_URL` has correct password
- Use service_role key for Supabase (not anon key)
- Check network access (IP whitelist on Supabase)

### Issue: Migration fails with duplicate slug error

**Symptom:**
```
Error: Unique constraint failed on the constraint: `organizationId_slug`
```

**Solution:**
- Migration script handles duplicates automatically
- If error persists, check `data/phase-a-extract.json` for duplicate customers
- Clear database and retry: `npx prisma migrate reset`

### Issue: Validation shows RLS not working

**Symptom:**
```
❌ RLS Organization Isolation
   Org1 context can still see 5 Org2 departments
```

**Solution:**
1. Verify RLS enabled:
   ```sql
   SELECT tablename, rowsecurity
   FROM pg_tables
   WHERE schemaname = 'public';
   ```

2. Re-run RLS setup:
   ```bash
   psql "$DATABASE_URL" -f scripts/create-rls-policies.sql
   ```

### Issue: Database size exceeds 500 MB

**Symptom:**
```
❌ Database Size
   Database size 512.34 MB exceeds free tier limit (500 MB)
```

**Solution:**
1. Run archival:
   ```sql
   SELECT * FROM archive_old_conversations(3); -- 3 months
   SELECT vacuum_tables();
   ```

2. Check table sizes:
   ```sql
   SELECT * FROM database_size_report();
   ```

3. Consider upgrading to Supabase Pro ($25/month) for 8 GB

---

## Rollback Plan

If migration fails or issues discovered:

### Quick Rollback (Development)

```bash
# Drop all data and reset
npx prisma migrate reset --force

# Restore seed data
npm run prisma:seed
```

### Production Rollback

1. **Stop application** to prevent new writes

2. **Restore from backup:**
   ```bash
   pg_restore -d $DATABASE_URL backup_pre_migration.dump
   ```

3. **Verify restoration:**
   ```bash
   psql "$DATABASE_URL" -c "SELECT COUNT(*) FROM organizations;"
   ```

4. **Update DNS/config** to point back to old database if needed

---

## Post-Migration Tasks

### 1. Update Application Config

Update `.env` or deployment config:

```env
# Switch from old to new database
DATABASE_URL="postgresql://new-database-url"

# Enable multi-tenant mode
MULTI_TENANT_ENABLED=true
```

### 2. Test Integration Points

Verify:
- ✅ Chatwoot webhooks work with new org/dept structure
- ✅ Zalo OA integration uses correct group IDs
- ✅ Jira API calls use preserved project IDs
- ✅ n8n workflows updated with new schema

### 3. Monitor Performance

Check:
- Query performance (should be < 100ms for vector search)
- Database size growth rate
- RLS policy overhead (minimal impact expected)

### 4. Document Customer Mapping

Create reference for support team:

```
Old Zalo Group ID → New Department ID
3dd6cbe74781aedff790 → uuid-of-dept-1
e9072536a950400e1941 → uuid-of-dept-2
...
```

Save to: `docs/customer-mapping.csv`

---

## Phase B & C Planning

After successful Phase A:

### Phase B: Next 30 Customers

**Trigger:** When Phase A proves stable (1-2 weeks)

**Process:**
1. Update `extract-phase-a-data.sql` to select customers 21-50
2. Run same migration process
3. Validate incrementally

### Phase C: Remaining 35 Customers

**Trigger:**
- Business demand OR
- Approaching free tier limit (need Supabase Pro)

**Total capacity:**
- All 85 customers ≈ 300-400 MB (with archival)
- Requires Supabase Pro ($25/month) if > 500 MB

---

## Support

For issues during migration:

1. **Check logs:** Migration scripts output detailed error messages
2. **Run validation:** `npm run validate:migration`
3. **Review this guide:** Most common issues covered above
4. **Database inspection:**
   ```bash
   psql "$DATABASE_URL"
   # Check data:
   SELECT * FROM organizations LIMIT 5;
   SELECT * FROM departments LIMIT 10;
   ```

---

## Success Criteria Checklist

- [ ] Phase A data extracted (105 groups, 20 customers)
- [ ] Migration completed without errors
- [ ] All validation tests pass (15/15)
- [ ] Database size < 500 MB (free tier)
- [ ] RLS policies verified working
- [ ] Zero data loss (100% accuracy)
- [ ] Application connects successfully
- [ ] Integration tests pass (Chatwoot, Zalo, Jira)
- [ ] Performance acceptable (< 100ms queries)
- [ ] Documentation updated

---

**Last Updated:** 2026-05-12
**Version:** 1.0.0
