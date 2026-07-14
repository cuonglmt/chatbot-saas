# Database Guide

Complete guide to the PostgreSQL database schema, Row Level Security (RLS) policies, migrations, and best practices.

## Database Setup

### Prerequisites

1. **PostgreSQL 14+** with extensions:
   - `uuid-ossp` - UUID generation
   - `vector` - Vector embeddings for pgvector

2. **Installation**
   ```bash
   # macOS
   brew install postgresql

   # Ubuntu
   sudo apt-get install postgresql postgresql-contrib

   # Create database
   createdb chatbot_saas
   ```

3. **Install Extensions**
   ```sql
   CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
   CREATE EXTENSION IF NOT EXISTS vector;
   ```

### Initial Setup

```bash
# Install dependencies
npm install

# Configure .env
DATABASE_URL=postgresql://user:password@localhost:5432/chatbot_saas

# Run migrations
npx prisma migrate deploy

# Seed development data (optional)
npx prisma db seed
```

## Schema Overview

### Core Tables

#### Organizations
Multi-tenant root - all data belongs to one organization.

```sql
CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  group_pattern TEXT,
  settings JSON DEFAULT '{}',
  subscription_tier TEXT DEFAULT 'basic',
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ
);
```

**Fields:**
- `id`: Unique identifier
- `name`: Organization display name
- `slug`: URL-friendly identifier
- `group_pattern`: Pattern for team grouping (e.g., "[Công ty A]")
- `settings`: JSON configuration
- `subscription_tier`: Plan level (basic, pro, enterprise)

**Usage:**
```typescript
// Always include organization context
const org = await prisma.organization.findUnique({
  where: { id: organizationId }
});
```

#### Users
Team members with role-based access.

```sql
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  department_id UUID REFERENCES departments(id),
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  role TEXT NOT NULL,
  settings JSON DEFAULT '{}',
  chatwoot_agent_id TEXT,
  last_active TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

**Fields:**
- `role`: 'admin', 'agent', 'viewer'
- `chatwoot_agent_id`: Maps to Chatwoot agent ID
- `settings`: User preferences

**Indexes:**
- (organization_id) - Tenant filtering
- (department_id) - Department access
- (email) - Unique user lookup

#### Departments
Organizational subdivisions.

```sql
CREATE TABLE departments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  settings JSON DEFAULT '{}',
  can_access_shared_kb BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(organization_id, slug)
);
```

### Chatwoot Integration Tables

#### ChatwootContact
Represents a contact from Chatwoot platform.

```sql
CREATE TABLE chatwoot_contacts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  chatwoot_contact_id TEXT NOT NULL,
  chatwoot_inbox_id TEXT NOT NULL,
  chatwoot_source_id TEXT,
  pubsub_token TEXT,
  external_id TEXT,
  name TEXT,
  email TEXT,
  phone_number TEXT,
  avatar_url TEXT,
  custom_attributes JSON DEFAULT '{}',
  metadata JSON DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ,
  UNIQUE(chatwoot_contact_id, chatwoot_inbox_id),
  UNIQUE(organization_id, external_id)
);

CREATE INDEX idx_chatwoot_contacts_org ON chatwoot_contacts(organization_id);
CREATE INDEX idx_chatwoot_contacts_chatwoot_id ON chatwoot_contacts(chatwoot_contact_id);
CREATE INDEX idx_chatwoot_contacts_external_id ON chatwoot_contacts(external_id);
```

**Fields:**
- `chatwoot_contact_id`: Chatwoot platform ID
- `chatwoot_inbox_id`: Inbox where contact is stored
- `external_id`: Zalo sender_id for deduplication
- `custom_attributes`: Fields from Chatwoot

**Unique Constraints:**
- `(chatwoot_contact_id, chatwoot_inbox_id)` - No duplicates per inbox
- `(organization_id, external_id)` - One per external ID per org

#### ChatwootConversation
Represents a conversation thread.

```sql
CREATE TABLE chatwoot_conversations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  contact_id UUID NOT NULL REFERENCES chatwoot_contacts(id),
  chatwoot_conversation_id TEXT UNIQUE NOT NULL,
  chatwoot_inbox_id TEXT NOT NULL,
  chatwoot_account_id TEXT NOT NULL,
  status TEXT DEFAULT 'open',
  last_message_by TEXT,
  custom_attributes JSON DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ
);

CREATE INDEX idx_chatwoot_conversations_org ON chatwoot_conversations(organization_id);
CREATE INDEX idx_chatwoot_conversations_contact ON chatwoot_conversations(contact_id);
```

**Fields:**
- `status`: 'open', 'resolved', 'pending', 'snoozed'
- `last_message_by`: Who sent the last message (customer, agent)
- `custom_attributes`: Metadata from Chatwoot

**Unique Constraints:**
- `chatwoot_conversation_id` - Unique per Chatwoot account

#### ChatwootMessage
Individual messages in a conversation.

```sql
CREATE TABLE chatwoot_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  conversation_id UUID NOT NULL REFERENCES chatwoot_conversations(id),
  chatwoot_message_id TEXT,
  content TEXT NOT NULL,
  message_type TEXT NOT NULL,
  sender_type TEXT NOT NULL,
  source_channel TEXT,
  metadata JSON DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_chatwoot_messages_org ON chatwoot_messages(organization_id);
CREATE INDEX idx_chatwoot_messages_conv ON chatwoot_messages(conversation_id);
CREATE INDEX idx_chatwoot_messages_created ON chatwoot_messages(created_at DESC);
```

**Fields:**
- `message_type`: 'incoming', 'outgoing', 'private_note'
- `sender_type`: 'customer', 'agent', 'bot'
- `source_channel`: 'zalo', 'web', 'api'

#### Attachments
File attachments in messages.

```sql
CREATE TABLE attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  message_id UUID NOT NULL REFERENCES chatwoot_messages(id),
  file_name TEXT NOT NULL,
  file_url TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_attachments_message ON attachments(message_id);
```

## Row Level Security (RLS)

### How RLS Works

RLS automatically filters data based on organization context:

```sql
-- Policy example
CREATE POLICY org_isolation ON chatwoot_contacts
  USING (organization_id = current_user_id());

-- Effect: All queries automatically add WHERE organization_id = 'user-org-id'
```

### Setting Organization Context

The Prisma middleware sets RLS context before every query:

```typescript
// In PrismaService
prisma.$use(async (params, next) => {
  if (/* needs organization context */) {
    // Set RLS context variable
    await prisma.$executeRawUnsafe(
      `SELECT set_config('app.current_user_id', $1, false)`,
      [organizationId]
    );
  }
  return next(params);
});
```

### RLS Policies for Chatwoot Tables

**ChatwootContact Policy**
```sql
ALTER TABLE chatwoot_contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_isolation ON chatwoot_contacts
  USING (organization_id = current_user_id());
```

**ChatwootConversation Policy**
```sql
ALTER TABLE chatwoot_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_isolation ON chatwoot_conversations
  USING (organization_id = current_user_id());
```

**ChatwootMessage Policy**
```sql
ALTER TABLE chatwoot_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_isolation ON chatwoot_messages
  USING (organization_id = current_user_id());
```

### Testing RLS

```typescript
// Unit test for RLS
it('should not leak data across organizations', async () => {
  // Set context to org1
  const org1Contacts = await prisma.chatbotContact.findMany();

  // Switch context to org2
  // org1Contacts should be empty
  const org2Contacts = await prisma.chatbotContact.findMany();

  expect(org2Contacts).not.toContain(org1Contacts[0]);
});
```

## Migrations

### Creating Migrations

```bash
# Create migration based on schema changes
npx prisma migrate dev --name add_chatwoot_tables

# This creates:
# - prisma/migrations/[timestamp]_add_chatwoot_tables/migration.sql
# - Applies migration to local database
```

### Migration File Structure

```sql
-- prisma/migrations/20260512120000_add_chatwoot_tables/migration.sql

-- Create chatwoot_contacts table
CREATE TABLE "chatwoot_contacts" (
  "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
  "organization_id" UUID NOT NULL,
  ...
  PRIMARY KEY ("id")
);

-- Create indexes
CREATE INDEX "idx_chatwoot_contacts_org" ON "chatwoot_contacts"("organization_id");

-- Enable RLS
ALTER TABLE "chatwoot_contacts" ENABLE ROW LEVEL SECURITY;

-- Create RLS policy
CREATE POLICY "org_isolation" ON "chatwoot_contacts"
  USING ("organization_id" = current_user_id());
```

### Deploying Migrations

```bash
# Production deployment
npx prisma migrate deploy

# Manual verification
psql -U user -d chatbot_saas -c "\dt chatwoot_*"

# Check RLS is enabled
psql -U user -d chatbot_saas -c "SELECT schemaname, tablename, rowsecurity FROM pg_tables WHERE tablename LIKE 'chatwoot_%';"
```

### Rolling Back Migrations

```bash
# List migrations
npx prisma migrate status

# Revert last migration (local development only)
npx prisma migrate resolve --rolled-back "20260512120000_add_chatwoot_tables"

# Production: Manual SQL rollback
psql -U user -d chatbot_saas < rollback.sql
```

## Querying with RLS

### Basic Queries

```typescript
// All queries automatically filtered by organization
const contacts = await prisma.chatbotContact.findMany();
// Equivalent to:
// SELECT * FROM chatwoot_contacts
// WHERE organization_id = current_setting('app.current_user_id')::uuid

const contact = await prisma.chatbotContact.findUnique({
  where: { id: contactId }
});
// RLS prevents access to contacts from other orgs
```

### Querying with Includes

```typescript
// Include related data
const conversation = await prisma.chatbotConversation.findUnique({
  where: { chatwootConversationId },
  include: {
    contact: true,
    messages: {
      take: 10,
      orderBy: { createdAt: 'desc' }
    }
  }
});
// RLS applied to all related tables
```

### Complex Queries

```typescript
// Aggregate queries
const stats = await prisma.chatbotMessage.groupBy({
  by: ['senderType'],
  where: {
    conversation: {
      organization: { id: organizationId }
    }
  },
  _count: { id: true }
});

// This works because RLS is applied at table level
```

### Raw SQL with RLS

```typescript
// Raw queries still respect RLS
const messages = await prisma.$queryRaw`
  SELECT * FROM chatwoot_messages
  WHERE conversation_id = ${conversationId}
`;
// RLS policy still applies
```

## Performance Optimization

### Index Strategy

**Required Indexes:**
```sql
-- Foreign keys (auto-created)
CREATE INDEX idx_chatwoot_contacts_org ON chatwoot_contacts(organization_id);
CREATE INDEX idx_chatwoot_conversations_org ON chatwoot_conversations(organization_id);
CREATE INDEX idx_chatwoot_messages_org ON chatwoot_messages(organization_id);

-- Lookups
CREATE INDEX idx_chatwoot_contacts_chatwoot_id ON chatwoot_contacts(chatwoot_contact_id);
CREATE INDEX idx_chatwoot_conversations_chatwoot_id ON chatwoot_conversations(chatwoot_conversation_id);

-- Time-based queries
CREATE INDEX idx_chatwoot_messages_created ON chatwoot_messages(created_at DESC);

-- Full-text search (future)
CREATE INDEX idx_chatwoot_messages_content ON chatwoot_messages USING GIN(to_tsvector('english', content));
```

### Query Optimization

```typescript
// ❌ Bad: N+1 query problem
const conversations = await prisma.chatbotConversation.findMany();
for (const conv of conversations) {
  const messages = await prisma.chatbotMessage.findMany({
    where: { conversationId: conv.id }
  });
}

// ✅ Good: Load with includes
const conversations = await prisma.chatbotConversation.findMany({
  include: {
    messages: { take: 10 }
  }
});

// ✅ Better: Limit results
const conversations = await prisma.chatbotConversation.findMany({
  take: 100,
  include: {
    messages: {
      take: 5,
      orderBy: { createdAt: 'desc' }
    }
  }
});
```

### Monitoring Query Performance

```bash
# Enable slow query logging
ALTER SYSTEM SET log_min_duration_statement = 1000;
SELECT pg_reload_conf();

# View slow queries
tail -f /var/log/postgresql/postgresql.log | grep duration
```

## Maintenance

### Backup Strategy

```bash
# Full backup
pg_dump chatbot_saas > backup_20260515.sql

# Compressed backup
pg_dump chatbot_saas | gzip > backup_20260515.sql.gz

# Restore
psql chatbot_saas < backup_20260515.sql
```

### Monitoring

```typescript
// Health check
async function checkDatabaseHealth() {
  try {
    const result = await prisma.$queryRaw`SELECT 1`;
    return { status: 'healthy', timestamp: new Date() };
  } catch (error) {
    return { status: 'unhealthy', error: error.message };
  }
}
```

### Cleanup

```typescript
// Archive old messages (older than 1 year)
async function archiveOldMessages(daysOld: number = 365) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysOld);

  const archived = await prisma.chatbotMessage.deleteMany({
    where: {
      createdAt: { lt: cutoffDate },
      conversation: { status: 'resolved' }
    }
  });

  return archived.count;
}
```

## Troubleshooting

### RLS Policy Not Working

```typescript
// Debug: Check if context is set
const result = await prisma.$queryRaw`
  SELECT current_setting('app.current_user_id') as context;
`;

// If NULL, context not set - check middleware
```

### Slow Queries

```bash
# Analyze query plan
EXPLAIN ANALYZE
SELECT * FROM chatwoot_messages
WHERE organization_id = 'org-uuid'
ORDER BY created_at DESC
LIMIT 10;
```

### Connection Pool Issues

```typescript
// Monitor connections
const result = await prisma.$queryRaw`
  SELECT datname, count(*)
  FROM pg_stat_activity
  GROUP BY datname;
`;
```

### Data Corruption

```bash
# Check table integrity
VACUUM FULL ANALYZE chatwoot_messages;

# Reindex
REINDEX TABLE chatwoot_messages;
```

## Best Practices

### ✅ Do

- ✅ Always include organization context
- ✅ Use Prisma's type safety
- ✅ Test RLS policies regularly
- ✅ Monitor slow queries
- ✅ Use transactions for atomic operations
- ✅ Index foreign keys
- ✅ Limit result sets
- ✅ Back up regularly

### ❌ Don't

- ❌ Bypass RLS with raw SQL
- ❌ Store sensitive data in plain text
- ❌ Ignore connection limits
- ❌ Skip migrations
- ❌ Run schema changes in production without testing
- ❌ Keep databases without backups
- ❌ Forget to set organization context
- ❌ Use SELECT * in production

---

**Last Updated**: May 15, 2026
**Version**: 1.0.0
