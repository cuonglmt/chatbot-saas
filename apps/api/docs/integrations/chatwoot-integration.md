# Chatwoot Webhook Integration

Quick start guide to setting up Chatwoot webhooks and handling webhook events.

**See [Integrations Index](./index.md) for complete documentation on sync, Zalo OA, and troubleshooting.**

## Overview

This integration enables real-time message processing from Chatwoot:
- Receive webhook events from Chatwoot
- Process customer messages with AI
- Send automated responses back to Chatwoot
- Maintain conversation history and metadata

## Webhook Setup

### 1. Configure Chatwoot Webhook

In your Chatwoot instance:

1. Go to **Settings → Integrations → Webhooks**
2. Create new webhook with:
   - **URL**: `https://your-api.com/webhooks/chatwoot`
   - **Events**: Select:
     - `message_created`
     - `conversation_status_changed`
   - **Active**: Yes

3. Copy the **Webhook Secret** (you'll need this)

### 2. Set Environment Variables

```bash
# .env
CHATWOOT_API_BASE_URL=https://chatwoot.smartlogvn.com
CHATWOOT_API_TOKEN=cw_your_access_token
CHATWOOT_ACCOUNT_ID=1
CHATWOOT_WEBHOOK_SECRET=your_webhook_secret_from_chatwoot
CHATWOOT_INBOX_ORG_MAPPING={"1":"550e8400-e29b-41d4-a716-446655440000"}
```

**CHATWOOT_INBOX_ORG_MAPPING format:**
```json
{
  "inbox_id_from_chatwoot": "organization_uuid_in_your_db",
  "1": "550e8400-e29b-41d4-a716-446655440000",
  "2": "550e8400-e29b-41d4-a716-446655440001"
}
```

### 3. Test Webhook Configuration

```bash
# Generate valid HMAC signature
WEBHOOK_SECRET="your_webhook_secret"
BODY='{"event":"message_created","inbox_id":"1","message":{"id":"123"}}'
SIGNATURE=$(echo -n "$BODY" | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" | sed 's/(stdin)= //')

# Test webhook
curl -X POST http://localhost:3000/webhooks/chatwoot \
  -H "Content-Type: application/json" \
  -H "X-Chatwoot-Signature: $SIGNATURE" \
  -d "$BODY"
```

## Webhook Events

### Message Created

Received when customer sends message or agent replies.

**Payload Structure:**
```json
{
  "event": "message_created",
  "data": {
    "id": 123,
    "content": "Hello, I have a question",
    "account_id": 1,
    "conversation_id": 456,
    "inbox_id": 1,
    "message_type": 0,
    "private": false,
    "created_at": 1620000000,
    "sender_type": null,
    "user": {
      "id": 789,
      "name": "Customer Name",
      "email": "customer@example.com",
      "type": "contact"
    },
    "attachments": [
      {
        "id": 100,
        "file_url": "https://...",
        "thumb_url": "https://...",
        "file_name": "image.jpg",
        "message_type": "image"
      }
    ]
  }
}
```

**Important Notes:**
- `message_type` is returned as **integer** (0=incoming, 1=outgoing, 2=activity, 3=template) and must be mapped to strings
- `sender_type` at message level can be **null** - use `user.type` as reliable fallback
- See [Message Type Mapping](./chatwoot-sync-troubleshooting.md#message-type-integer-mapping-issues) and [Sender Type Handling](./chatwoot-sync-troubleshooting.md#sender-type-null-handling) for implementation details

**Processing:**
1. Extract conversation and message data
2. Store in database tables
3. Queue AI processing job
4. Return 200 OK immediately

**Handled by:** `ChatwootWebhookService.handleMessageCreated()`

### Conversation Status Changed

Received when conversation status changes.

**Payload Structure:**
```json
{
  "event": "conversation_status_changed",
  "data": {
    "id": 456,
    "account_id": 1,
    "status": "resolved",
    "inbox_id": 1,
    "contact": {
      "id": 789,
      "name": "Customer Name"
    },
    "timestamp": 1620000000
  }
}
```

**Status Values:**
- `open` - Active conversation
- `resolved` - Conversation closed
- `pending` - Waiting for customer response
- `snoozed` - Temporarily paused

**Handled by:** `ChatwootWebhookService.handleConversationStatusChanged()`

### Conversation Updated

Received when conversation metadata changes.

**Payload Structure:**
```json
{
  "event": "conversation_updated",
  "data": {
    "id": 456,
    "account_id": 1,
    "inbox_id": 1,
    "contact": {
      "id": 789,
      "name": "Customer Name",
      "email": "customer@example.com",
      "phone_number": "+1234567890"
    },
    "assignee": null,
    "custom_attributes": {},
    "timestamp": 1620000000
  }
}
```

**Handled by:** `ChatwootWebhookService.handleConversationUpdated()`

## API Methods

### Send Message to Chatwoot

Send AI-generated response back to conversation.

```typescript
// From your service
await this.chatwootApiService.sendMessage({
  conversationId: chatwootConversationId,
  content: "Thank you for your message. We can help with...",
  messageType: 'outgoing',
  private: false
});
```

**Implementation:**
```typescript
async sendMessage(params: {
  conversationId: number;
  content: string;
  messageType?: 'outgoing' | 'incoming';
  private?: boolean;
}) {
  const response = await this.httpClient.post(
    `/conversations/${params.conversationId}/messages`,
    {
      content: params.content,
      message_type: params.messageType,
      private: params.private
    }
  );
  return response.data;
}
```

**Parameters:**
- `conversationId`: Chatwoot conversation ID (number)
- `content`: Message text to send (string)
- `messageType`: 'outgoing' or 'incoming' (string, default: 'outgoing')
- `private`: Whether message is internal note (boolean, default: false)

**Errors:**
- `401`: Invalid access token
- `404`: Conversation not found
- `422`: Invalid message parameters

### Get Conversation Details

Retrieve full conversation history and metadata.

```typescript
async getConversation(conversationId: string) {
  const response = await this.httpClient.get(
    `/conversations/${conversationId}`
  );
  return response.data;
}
```

**Response:**
```json
{
  "payload": {
    "id": 456,
    "inbox_id": 1,
    "contact": { ... },
    "messages": [ ... ],
    "status": "open",
    "assignee": null,
    "custom_attributes": { ... }
  }
}
```

### Get Contact Details

Retrieve contact information by ID.

```typescript
async getContact(contactId: string) {
  const response = await this.httpClient.get(
    `/contacts/${contactId}`
  );
  return response.data;
}
```

## AI Auto-Reply Configuration

**Environment Variable:** `AI_AUTO_REPLY_ENABLED`

Controls whether AI-generated responses are automatically sent to Chatwoot.

**Default:** `false` (AI processes messages but does not send replies)

**When false:**
- AI analyzes incoming customer messages
- Confidence scores computed and logged
- Responses NOT sent back to Chatwoot
- Conversations marked for human agent review

**When true:**
- AI sends responses if confidence >= AI_CONFIDENCE_THRESHOLD (default: 70%)
- Low-confidence responses escalate to human agents
- All responses logged for analytics

**Configuration:**
```bash
# .env
AI_AUTO_REPLY_ENABLED=false  # Default: AI processes but doesn't auto-reply
# or
AI_AUTO_REPLY_ENABLED=true   # Enable automatic AI responses
```

## Error Handling

### Webhook Signature Validation

The `ChatwootSignatureGuard` validates all incoming webhooks automatically:

```typescript
@Post('/chatwoot')
@UseGuards(ChatwootSignatureGuard)
async receiveWebhook(@Body() event: ChatwootWebhookEventDto) {
  // Request is guaranteed to be authentic
  return this.service.handleWebhook(event);
}
```

**Validation Steps:**
1. Extract `X-Chatwoot-Signature` header
2. Compute HMAC-SHA256(body, secret)
3. Compare with constant-time algorithm
4. Throw UnauthorizedException if mismatch
5. Allow request if signatures match

### Handling API Errors

```typescript
try {
  await this.chatwootApiService.sendMessage({
    conversationId,
    content,
    messageType: 'outgoing',
    private: false
  });
} catch (error) {
  if (error.response?.status === 401) {
    this.logger.error('Invalid Chatwoot API token');
  } else if (error.response?.status === 404) {
    this.logger.error(`Conversation ${conversationId} not found`);
  } else {
    this.logger.error(`Failed to send message: ${error.message}`);
  }
}
```

## Data Synchronization Flows

### Message Processing Flow

```
Webhook Event → HMAC validation
             → Extract organization context
             → Store ChatwootMessage
             → Queue AI processing job
             → Return 200 OK immediately
             → AiMessageProcessor handles async
             → If confident: Send response
             → If not confident: Mark for review
```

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
- externalId (for deduplication)
- name, email, phoneNumber, avatarUrl
- customAttributes (JSON from Chatwoot)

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

## Multi-Tenant Considerations

### Organization Mapping

Each Chatwoot inbox must map to one organization:

```env
CHATWOOT_INBOX_ORG_MAPPING={
  "1": "org-uuid-1",
  "2": "org-uuid-2"
}
```

**Webhook Processing:**
1. Extract inbox_id from webhook
2. Look up organization_id from mapping
3. Pass organization context to services
4. Database RLS enforces isolation

### Tenant Safety

- All operations scoped to organization
- Impossible to access cross-tenant data
- RLS enforces at database level

## Troubleshooting

### Webhook Not Received

1. Check webhook URL is accessible
2. Verify endpoint is registered
3. Check firewall/network access
4. Review Chatwoot webhook logs

→ **[Full troubleshooting guide](./chatwoot-sync-troubleshooting.md#troubleshooting)**

### Messages Not Sending

1. Verify API token is valid
2. Check conversation ID exists
3. Monitor job queue processing
4. Test Chatwoot API directly

→ **[Debug Chatwoot API](./chatwoot-sync-troubleshooting.md#debugging-tips)**

## Related Guides

- **[Sync Conversations](./chatwoot-sync-troubleshooting.md)** - Pull data from Chatwoot
- **[Zalo OA Integration](./zalo-oa-integration.md)** - Add Zalo messaging via N8n
- **[System Architecture](../system-architecture.md)** - Full integration flow diagram
- **[Integrations Index](./index.md)** - Overview of all integrations

## Production Verification

**Verified on:** chatwoot.smartlogvn.com (May 2026)

**Production Scale Results:**

| Metric | Value | Status |
|--------|-------|--------|
| Conversations | 114 (across 3 inboxes) | ✅ Synced |
| Messages | 1,035 total | ✅ Verified |
| Conversation Statuses | open, resolved, pending, snoozed | ✅ All supported |
| Message Directions | incoming ↔ outgoing | ✅ Working |
| Data Integrity | 100% no loss/duplication | ✅ Verified |
| Zalo OA Integration | 3 inboxes (68+34+12 conv) | ✅ Live |

**Webhook Handling:**
- ✅ Real-time message processing
- ✅ Status change tracking
- ✅ Contact information extraction
- ✅ Message type mapping (0,1,2,3 → strings)
- ✅ Sender type null handling

**Real Customer Example:**
- Contact: Trịnh Thị Kim Dung (Zalo OA - SWM Inbox)
- Conversation: 12 messages, resolved status
- Sync Result: ✅ Complete with metadata

See [Production Test Results](./chatwoot-sync-troubleshooting.md#production-test-results---zalo-oa-integration) for details.

---

**Last Updated**: May 12, 2026
**Status**: Production-ready
**Verified Environment**: chatwoot.smartlogvn.com
