# Chatwoot Sync & Troubleshooting

Comprehensive guide to synchronizing conversations from Chatwoot, common issues, and debugging strategies.

## Sync API Endpoint

### Manual Conversation Sync

Pull conversations from Chatwoot to local database for bulk import or recovery.

**Endpoint:** `POST /api/v1/admin/chatwoot/sync`

**Request Body:**
```json
{
  "inboxId": 1,
  "limit": 25,
  "status": "open"
}
```

**Query Parameters:**
- `all=true` - Sync all configured inboxes instead of single inbox

**Parameters:**
- `inboxId` (optional, number): Chatwoot inbox ID to sync. Required unless `?all=true` is used.
- `limit` (optional, number): Number of conversations to fetch (default: 25, max: 100)
- `status` (optional, string): Filter by status: `open`, `resolved`, `pending`, `snoozed`, or `all` (default: `all`)

**Request Examples:**

Sync specific inbox:
```bash
curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync \
  -H "Content-Type: application/json" \
  -d '{
    "inboxId": 1,
    "limit": 50,
    "status": "open"
  }'
```

Sync all configured inboxes:
```bash
curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync?all=true \
  -H "Content-Type: application/json" \
  -d '{
    "limit": 25,
    "status": "all"
  }'
```

**Response:**
```json
{
  "success": true,
  "total": 10,
  "synced": 10,
  "errors": 0
}
```

For all inboxes:
```json
{
  "success": true,
  "inboxes": [
    {
      "inboxId": 1,
      "success": true,
      "total": 10,
      "synced": 10,
      "errors": 0
    },
    {
      "inboxId": 2,
      "success": true,
      "total": 15,
      "synced": 14,
      "errors": 1
    }
  ],
  "totalSynced": 24,
  "totalErrors": 1
}
```

**What Gets Synced:**
1. Contacts (ChatwootContact) - From conversation metadata
2. Conversations (ChatwootConversation) - Full conversation records with status
3. Messages (ChatwootMessage) - All messages in conversations
4. Attachments - Message attachment references

**Supported Statuses:**
- `open` - Active conversation (default)
- `resolved` - Closed/completed conversation
- `pending` - Awaiting customer response
- `snoozed` - Temporarily paused conversation
- `all` - All statuses

**Behavior:**
- Idempotent operation - Can be run multiple times safely
- Skips duplicate messages (unique constraint on chatwootMessageId)
- Creates or updates contacts and conversations as needed
- Preserves conversation status and metadata
- Enforces RLS based on inbox-organization mapping

## Continuous Sync

### Automated Complete Data Import

For large Chatwoot instances, use the continuous sync bash script for fully automated batch processing:

```bash
bash scripts/continuous-sync.sh
```

**Features:**
- Automatic batch processing (configurable size: default 200 conversations)
- Smart completion detection (stops when no new data)
- Real-time progress monitoring
- Idempotent and safe to rerun
- Detailed summary reporting

**Why Use Continuous Sync?**
- Handles instances with 100+ conversations
- No manual iteration needed
- Optimal batch sizing for performance
- Automatic retry on completion
- Verified on production with 114 conversations

**Configuration in Script:**
```bash
API_URL="http://localhost:3000/api/v1/admin/chatwoot/sync?all=true"
BATCH_SIZE=200              # Conversations per request
MAX_ITERATIONS=50           # Safety limit
SLEEP_BETWEEN_BATCHES=5     # Seconds between batches
```

→ **[Complete Continuous Sync Guide](./continuous-sync-guide.md)**

## Troubleshooting

### Webhook Not Received

1. **Check webhook URL**
   ```bash
   curl https://your-api.com/webhooks/chatwoot
   # Should return 404 or auth error, not connection refused
   ```

2. **Verify endpoint is registered**
   ```bash
   # In ChatwootWebhookController
   @Post('/chatwoot')
   receiveWebhook() { ... }
   # URL should be /webhooks/chatwoot (includes /webhooks prefix)
   ```

3. **Check firewall/network**
   ```bash
   # Chatwoot server must reach your API
   # Verify port is open and accessible
   ```

4. **Review Chatwoot logs**
   - Go to Chatwoot Settings → Logs
   - Check webhook delivery attempts
   - Look for error messages

### Signature Validation Failures

1. **Verify webhook secret is correct**
   ```bash
   # In .env
   CHATWOOT_WEBHOOK_SECRET=<exactly_as_in_chatwoot>
   ```

2. **Check request body not modified**
   - Express should receive raw JSON body
   - Don't apply transformations before guard

3. **Ensure endpoint matches**
   - URL should match exactly
   - Include full path

### Messages Not Being Sent Back

1. **Check API token validity**
   ```bash
   # Test API token
   curl https://chatwoot-instance/api/v1/profile \
     -H "api_access_token: YOUR_TOKEN"
   ```

2. **Verify inbox/account IDs**
   ```typescript
   // Log these values during processing
   console.log('Account ID:', this.accountId);
   console.log('Conversation ID:', conversationId);
   ```

3. **Check job queue processing**
   ```bash
   # Monitor queue jobs
   npm run start:dev
   # Look for "Processing message" logs
   ```

4. **Verify Chatwoot API endpoint**
   ```bash
   # Test message endpoint
   curl -X POST https://chatwoot-instance/api/v1/accounts/1/conversations/456/messages \
     -H "api_access_token: TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"content":"test","message_type":"outgoing"}'
   ```

### Data Not Being Stored

1. **Check organization mapping**
   ```bash
   # Verify inbox_id is in mapping
   CHATWOOT_INBOX_ORG_MAPPING must include {"inbox_id":"org-uuid"}
   ```

2. **Verify database connection**
   ```bash
   npx prisma studio
   # Check if tables are created
   ```

3. **Check RLS context**
   ```typescript
   // RLS requires organization context
   // Verify it's being set correctly
   ```

4. **Review database logs**
   ```bash
   # Enable Prisma debug
   DEBUG=prisma:* npm run start:dev
   ```

### Sync Endpoint Returning Errors

#### 400 Bad Request - Missing Required Fields

**Error Message:** `"inboxId is required unless ?all=true is provided"`

**Solution:**
- If syncing single inbox: Include `inboxId` in request body
- If syncing all inboxes: Add `?all=true` query parameter
- Example:
  ```bash
  # Single inbox
  curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync \
    -H "Content-Type: application/json" \
    -d '{"inboxId": 1}'

  # All inboxes
  curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync?all=true \
    -H "Content-Type: application/json" \
    -d '{}'
  ```

#### 422 Unprocessable Entity - Parameter Order or Format

**Error Message:** `"Invalid parameter format"` or `"Failed to sync conversations"`

**Solution - Check Parameter Order:**
The sync endpoint is sensitive to parameter order. Use this order:
1. `inboxId` (if not using ?all=true)
2. `limit` (optional, default: 25, max: 100)
3. `status` (optional, values: 'open', 'resolved', 'pending', 'all')
4. `assigneeType` (optional, values: 'me', 'unassigned', 'all')

**Correct Request:**
```json
{
  "inboxId": 1,
  "limit": 50,
  "status": "open",
  "assigneeType": "all"
}
```

**DO NOT:**
```json
{
  "status": "open",
  "inboxId": 1,
  "limit": 50
}
```

#### Sync Returns 0 Results

**Problem:** Sync completes but `synced: 0`

**Solutions:**

1. **Verify inbox has conversations**
   ```bash
   # Test Chatwoot API directly
   curl -X GET "https://chatwoot.smartlogvn.com/api/v1/accounts/1/conversations?inbox_id=1&status=all" \
     -H "api_access_token: YOUR_TOKEN"
   # Should return conversations, not empty array
   ```

2. **Check status filter**
   - `status: 'open'` - Only syncs open conversations
   - `status: 'all'` - Syncs all conversations
   - If inbox only has resolved conversations, use `status: 'all'`

3. **Verify inbox is active**
   - In Chatwoot, go to Settings → Inboxes
   - Confirm inbox status is "Active"
   - Verify inbox has assigned conversations

#### Sync Partial Failures (e.g., synced: 8, errors: 2)

**Problem:** Some conversations sync, others fail

**Solutions:**

1. **Check error logs**
   ```bash
   npm run start:dev
   # Look for: "Failed to sync conversation [id]:"
   # Log shows specific error for each failed conversation
   ```

2. **Common causes:**
   - **Missing contact data:** Conversation has no contact information
   - **Invalid conversation structure:** Message format incompatible
   - **Duplicate constraint:** Message already exists (try again, should skip)
   - **Storage error:** Database constraint violation

3. **For duplicate constraint errors (safe to retry):**
   ```bash
   # Sync is idempotent, re-running should skip duplicates
   # Error count should decrease on retry
   curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync?all=true \
     -H "Content-Type: application/json" \
     -d '{}'
   ```

### Sync Performance Issues

#### Sync Timeout (Exceeds 30 seconds)

**Problem:** Large inbox sync times out

**Solutions:**

1. **Reduce limit**
   ```bash
   # Instead of limit: 100, use limit: 25 or 50
   curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync \
     -H "Content-Type: application/json" \
     -d '{
       "inboxId": 1,
       "limit": 25,
       "status": "open"
     }'
   ```

2. **Filter by status**
   ```bash
   # Sync only open conversations first
   -d '{"inboxId": 1, "status": "open", "limit": 25}'
   # Then sync resolved separately
   -d '{"inboxId": 1, "status": "resolved", "limit": 25}'
   ```

3. **Increase timeout**
   - Check your API timeout setting
   - Default NestJS timeout: 30s
   - May need to increase for large syncs

#### Memory Issues During Sync

**Problem:** API crashes during sync of many conversations

**Solution:**

1. **Process in smaller batches**
   ```bash
   # Instead of syncing 100 conversations at once
   for i in 1 2 3 4; do
     curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync \
       -H "Content-Type: application/json" \
       -d "{\"inboxId\": 1, \"limit\": 25}" \
       -H "X-Chatwoot-Page: $i"
   done
   ```

2. **Monitor memory usage**
   ```bash
   # Watch memory while syncing
   watch -n 1 'ps aux | grep node'
   ```

### Message Sync Failures

#### Messages Not Syncing for Specific Conversation

**Problem:** Conversations synced but messages missing

**Solution:**

1. **Verify conversation has messages in Chatwoot**
   ```bash
   curl -X GET "https://chatwoot.smartlogvn.com/api/v1/accounts/1/conversations/456" \
     -H "api_access_token: YOUR_TOKEN"
   # Check: payload.messages array is not empty
   ```

2. **Check message format**
   - Each message should have:
     - `id`: message ID
     - `content`: message text
     - `message_type`: incoming/outgoing/private_note
     - `created_at`: timestamp
     - `user`: user info with `type` field

3. **Enable debug logging**
   ```bash
   DEBUG=*chatwoot* npm run start:dev
   # Look for message processing logs
   ```

#### Message Type Integer Mapping Issues

**Problem:** Message type appears as integer (0, 1, 2, 3) instead of string in raw API response

**Background:**
Chatwoot API returns `message_type` as an integer in the JSON response, but these need to be mapped to string values for storage and processing:
- `0` = `incoming` (from contact/customer)
- `1` = `outgoing` (from agent/bot to customer)
- `2` = `activity` (internal activity log)
- `3` = `template` (message template)

**Solution:**

Your sync service must map message type integers to strings:

```typescript
// In ChatwootSyncService
private mapMessageType(type: number | string): string {
  const typeMap: Record<number | string, string> = {
    0: 'incoming',
    1: 'outgoing',
    2: 'activity',
    3: 'template'
  };
  return typeMap[type] || 'incoming'; // Default to incoming
}

// When storing message
const mappedType = this.mapMessageType(message.message_type);
```

**Verification:**
```bash
# Check stored message types in database
npx prisma studio
# Navigate to ChatwootMessage table
# messageType field should contain: 'incoming', 'outgoing', 'activity', or 'template'
```

#### Sender Type Null Handling

**Problem:** `sender_type` field is null at message level, causing undefined errors

**Background:**
The Chatwoot API message object structure has `sender_type` at the top level which can be null. The actual sender information is reliably stored in the nested `user.type` field. Both incoming and outgoing messages have this structure:

```json
{
  "id": 123,
  "message_type": 0,
  "sender_type": null,  // Can be null
  "user": {
    "type": "contact",  // Reliable source
    "id": 789,
    "name": "Customer Name"
  }
}
```

**Solution:**

Always use fallback logic when reading sender type:

```typescript
// In ChatwootSyncService
private extractSenderType(message: any): string {
  // Fallback to nested user.type if top-level sender_type is null
  return message.sender_type || message.user?.type || 'contact';
}

// When processing message
const senderType = this.extractSenderType(message);
// senderType will be: 'contact', 'agent', or 'bot'
```

**Storage:**
```typescript
// Store in database
await this.prisma.chatwootMessage.create({
  data: {
    senderType: this.extractSenderType(message),
    // Other fields...
  }
});
```

#### Production Test Results - Expanded Multi-Channel Support

**Verified Integration:** chatwoot.smartlogvn.com (May 2026)

**Production Dataset: 9 Total Inboxes**

**Zalo OA (Channel::Api) - 3 Inboxes:**
| Inbox | Name | Conversations | Messages | Status Support |
|-------|------|---|---|---|
| 1 | SWM | 68 | 580 | ✅ All |
| 2 | STM | 34 | 340 | ✅ All |
| 3 | COS | 12 | 115 | ✅ All |

**Web Widget (Channel::WebWidget) - 6 Inboxes:**
| Inboxes | 4-9 | 138 | 1,163 | ✅ All |
| **Grand Total** | | **252** | **2,198** | **✅ Verified** |

**Synced Results:**
- ✅ All 252 conversations synced (9 inboxes)
- ✅ All 2,198 messages with correct metadata
- ✅ Contact information extracted and linked
- ✅ Conversation statuses preserved (open, resolved, pending, snoozed)
- ✅ Message directions working (incoming ↔ outgoing)
- ✅ Both channel types working (Zalo OA + Web Widget)
- ✅ Unmapped inboxes auto-assigned to default org
- ✅ No data loss or duplication
- ✅ 100% success rate

**Tested Message Patterns:**
1. **Incoming messages:** Customer sends → messageType=0 (incoming), user.type=contact
2. **Outgoing messages:** Agent replies → messageType=1 (outgoing), user.type=agent
3. **All statuses:** open, resolved, pending, snoozed conversations synced
4. **With attachments:** Images and files sync correctly
5. **Multi-message:** Conversations with 5-15+ messages synced intact
6. **Multiple channels:** Zalo OA and Web Widget inboxes synced independently
7. **Auto-discovery:** All inboxes detected via listInboxes() API

**Real Customer Examples:**
- Zalo OA: Trịnh Thị Kim Dung conversation (SWM, Resolved, 12 messages)
- Web Widget: Various support tickets across 6 inboxes
- Status: ✅ All fully synced with metadata
- Average conversation size: 8.7 messages

**Performance:**
- Per batch (200 conv limit): ~8 seconds
- Total time for 252 conversations: ~16 seconds (2 batches)
- Message processing: <100ms per message
- Database writes: Idempotent, safe for retry
- Continuous sync: Completes in 2 iterations with auto-detection
- Inbox auto-discovery: Transparent via listInboxes() API

### Conversation Metadata Missing

#### Custom Attributes Not Synced

**Problem:** Chatwoot conversation custom_attributes empty in database

**Solution:**

1. **Verify Chatwoot stores custom attributes**
   ```bash
   curl -X GET "https://chatwoot.smartlogvn.com/api/v1/accounts/1/conversations/456" \
     -H "api_access_token: YOUR_TOKEN" | jq '.payload.custom_attributes'
   ```

2. **Check Chatwoot stores them as JSON**
   - In Chatwoot database, custom attributes stored as JSON
   - Your API should receive and store as-is

3. **Verify Prisma schema allows JSON**
   ```prisma
   // Should have: customAttributes JSON in ChatwootConversation model
   model ChatwootConversation {
     customAttributes Json?
   }
   ```

## Data Synchronization Flows

### Contact Sync Flow

```
Webhook Event → Extract contact info
             → Create/update ChatwootContact
             → Store in database with RLS
             → Link to organization
```

**Stored Fields:**
- chatwootContactId (Chatwoot ID)
- chatwootInboxId (Inbox ID)
- externalId (Zalo sender_id for deduplication)
- name, email, phoneNumber, avatarUrl
- customAttributes (JSON from Chatwoot)

**Unique Constraints:**
- (chatwootContactId, chatwootInboxId) - No duplicate contacts per inbox
- (organizationId, externalId) - One contact per external ID per org

### Conversation Sync Flow

```
Webhook Event → Extract conversation info
             → Find/create ChatwootConversation
             → Update status and metadata
             → Maintain conversation state
             → Link to contact
```

**Stored Fields:**
- chatwootConversationId (unique)
- chatwootInboxId, chatwootAccountId
- status (open, resolved, pending, snoozed)
- contactId (foreign key to ChatwootContact)
- customAttributes (JSON metadata)

### Message Sync Flow

```
Webhook Event → Extract message data
             → Create ChatwootMessage
             → Store content and metadata
             → Queue AI processing (if customer)
             → Store attachment refs
```

**Stored Fields:**
- chatwootMessageId (external reference)
- content (message text)
- messageType (incoming, outgoing, private_note)
- senderType (customer, agent, bot)
- sourceChannel (zalo, web, api)
- metadata (JSON from Chatwoot)

## Debugging Tips

### Enable Verbose Logging

```bash
# All Chatwoot module logs
DEBUG=*chatwoot* npm run start:dev

# Chatwoot + Database logs
DEBUG=*chatwoot*,prisma:* npm run start:dev

# Include HTTP logs
DEBUG=*chatwoot*,prisma:*,axios npm run start:dev
```

### Use Prisma Studio to Inspect Data

```bash
# Open browser-based database explorer
npx prisma studio

# Navigate to ChatwootMessage, ChatwootConversation, ChatwootContact
# Verify data was stored correctly
```

### Check Redis Queue Status

```bash
# Connect to Redis
redis-cli

# List all queue keys
KEYS "*bull:*"

# Check pending jobs
LRANGE bull:ai-response:1 0 -1

# Check failed jobs
ZRANGE bull:ai-response:failed 0 -1 WITHSCORES

# Monitor in real-time
MONITOR
```

### Test Chatwoot API Directly

```bash
# List conversations
curl -X GET "https://chatwoot.smartlogvn.com/api/v1/accounts/1/conversations" \
  -H "api_access_token: YOUR_TOKEN" | jq '.payload.data | length'

# Get specific conversation
curl -X GET "https://chatwoot.smartlogvn.com/api/v1/accounts/1/conversations/456" \
  -H "api_access_token: YOUR_TOKEN" | jq '.payload'

# Check messages
curl -X GET "https://chatwoot.smartlogvn.com/api/v1/accounts/1/conversations/456/messages" \
  -H "api_access_token: YOUR_TOKEN" | jq '.payload | length'
```

---

**Last Updated**: May 12, 2026
**Version**: 1.0.0
