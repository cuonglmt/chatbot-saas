# Modified Jira Workflow - PostgreSQL Version

## Changes from Original Workflow:

### 1. Replace Supabase Nodes → PostgreSQL

**Original Nodes:**

- "Lấy tin nhắn" (Supabase)
- "Lấy tên group + id jira" (Supabase)
- "Ghi tạm ticket" (Supabase)
- "Lấy các ticket không trùng" (Supabase)
- "Ghi lại theo tên ticket đã có" (Supabase)

**New Nodes:** PostgreSQL Execute Query

**Connection String:**

```
postgresql://user:password@localhost:5432/chatbot_dev
```

### 2. Replace Google Sheets → PostgreSQL

**Original Nodes:**

- "Ghi những ticket ko trùng ko null vào sheet"
- "Ghi những ticket ko trùng null vào sheet"
- "Lấy vừa trùng vừa null"

**New Nodes:** PostgreSQL Insert/Update

**Table:** `jira_tickets`

### 3. SQL Queries

#### Query 1: Lấy conversations & messages (last 2 days)

```sql
SELECT
  c.id as conversation_id,
  c.customer_name as khach_hang,
  c.customer_phone,
  u.settings->>'jira_user_id' as id_jira,
  u.settings->>'pic_jira_id' as pic_id_jira,
  json_agg(
    json_build_object(
      'sender_id', m.sender_id,
      'content', m.content,
      'created_at', m.created_at,
      'sender_type', m.sender_type
    ) ORDER BY m.created_at ASC
  ) as messages
FROM conversations c
LEFT JOIN messages m ON m.conversation_id = c.id
LEFT JOIN users u ON u.id = c.assigned_to
WHERE c.created_at >= NOW() - INTERVAL '2 days'
  AND c.organization_id = '{{ $json.organization_id }}'
GROUP BY c.id, c.customer_name, c.customer_phone, u.settings
```

#### Query 2: Check duplicate tickets

```sql
SELECT
  jira_issue_key,
  summary
FROM jira_tickets
WHERE organization_id = '{{ $json.organization_id }}'
  AND created_at >= NOW() - INTERVAL '2 days'
```

#### Query 3: Insert ticket (ko null)

```sql
INSERT INTO jira_tickets (
  organization_id,
  conversation_id,
  jira_issue_key,
  jira_issue_id,
  customer_name,
  customer_id_jira,
  summary,
  description,
  priority,
  issue_type,
  status,
  pic_id_jira,
  time_raised,
  time_response,
  is_duplicate,
  metadata
) VALUES (
  '{{ $json.organization_id }}',
  '{{ $json.conversation_id }}',
  '{{ $json.key }}',
  '{{ $json.id }}',
  '{{ $json.customer_name }}',
  '{{ $json.customer_id_jira }}',
  '{{ $json.summary }}',
  '{{ $json.issue }}',
  '{{ $json.priority }}',
  'Task',
  'open',
  '{{ $json.pic_id_jira }}',
  '{{ $json.time_raise }}',
  '{{ $json.time_response }}',
  false,
  '{{ $json }}'::jsonb
)
```

#### Query 4: Insert ticket (null response)

```sql
INSERT INTO jira_tickets (
  organization_id,
  conversation_id,
  jira_issue_key,
  jira_issue_id,
  customer_name,
  customer_id_jira,
  summary,
  description,
  priority,
  issue_type,
  status,
  pic_id_jira,
  time_raised,
  is_duplicate,
  metadata
) VALUES (
  '{{ $json.organization_id }}',
  '{{ $json.conversation_id }}',
  '{{ $json.key }}',
  '{{ $json.id }}',
  '{{ $json.customer_name }}',
  '{{ $json.customer_id_jira }}',
  '{{ $json.summary }}',
  '{{ $json.issue }}',
  '{{ $json.priority }}',
  'Task',
  'open',
  '{{ $json.pic_id_jira }}',
  '{{ $json.time_raise }}',
  false,
  '{{ $json }}'::jsonb
)
```

#### Query 5: Update time_response

```sql
UPDATE jira_tickets
SET time_response = '{{ $json.time_response }}'
WHERE jira_issue_key = '{{ $json.jira_issue_key }}'
```

### 4. Gemini Configuration

**Node:** Gemini Chat Model

**Settings:**

- Model: `gemini-1.5-flash-latest`
- API Key: `<YOUR_GEMINI_API_KEY>`
- Temperature: 0.1
- Max Tokens: 8192

**Prompt:** (Keep original prompt from workflow)

### 5. Environment Variables

Add to n8n `.env`:

```bash
DATABASE_URL=postgresql://user:password@localhost:5432/chatbot_dev
GEMINI_API_KEY=<your_gemini_api_key>
JIRA_EMAIL=<your_email@gosmartlog.vn>
JIRA_API_TOKEN=<your_jira_api_token>
```

### 6. Schedule

Keep original: Every 15 minutes

```
0,15,30,45 * * * *
```

## Modified Workflow Flow:

```
[Schedule Trigger (15 min)]
    ↓
[PostgreSQL: Get Conversations + Messages]
    ↓
[HTTP: Get Existing Jira Tickets]
    ↓
[Code: Format messages for AI]
    ↓
[Gemini 1.5 Flash: Analyze & Extract Issues]
    ↓
[Code: Check duplicates]
    ↓
[Split: Duplicate vs New]
    ↓
[HTTP: Create Jira Ticket (if new)]
    ↓
[PostgreSQL: Insert to jira_tickets table]
    ↓
[PostgreSQL: Update time_response (if exists)]
```

## Testing

1. **Manual test query:**

```bash
# In n8n UI
# Add "Execute Workflow" node
# Set "Test" execution mode
# Check PostgreSQL logs
docker logs n8n-jira -f
```

2. **Verify database:**

```bash
psql chatbot_dev -c "SELECT * FROM jira_tickets ORDER BY created_at DESC LIMIT 5;"
```

3. **Check Jira:**

- Go to https://gosmartlog.atlassian.net/browse/AM
- Filter: `project = AM AND created >= -1d`
- Verify tickets created by automation

## Troubleshooting

### Connection refused to PostgreSQL

```bash
# Check if PostgreSQL accepts connections from Docker
# Update postgresql.conf: listen_addresses = '*'
# Update pg_hba.conf: host all all 172.17.0.0/16 md5
```

### Gemini API quota exceeded

```bash
# Free tier: 15 RPM, 1M TPM/day
# Solution: Add rate limiting in workflow
# Or upgrade to paid tier: $0.075/1M input tokens
```

### Duplicate tickets

```bash
# Check duplicate detection logic
# Verify summary comparison in Code node
# Add UNIQUE constraint on (organization_id, summary, time_raised)
```
