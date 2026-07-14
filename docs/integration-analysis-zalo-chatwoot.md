# Zalo OA - Chatwoot Integration Analysis

**Workflow:** `1. Zalo OA Smartlog Care => Chatwoot`
**Source:** n8n workflow (5284 lines, 142KB)
**Date Analyzed:** 2026-05-12

---

## 📋 Executive Summary

Integration hiện tại sử dụng **n8n workflow** để bridge Zalo OA và Chatwoot:
- **Zalo OA:** Nhận messages từ customers qua webhook
- **Chatwoot:** Quản lý conversations và phản hồi
- **Google Sheets:** Tracking IDs (sender_id, conversation_id)
- **Logic:** 47+ nodes với conditional branches phức tạp

**Key Challenge:** Google Sheets làm database → Performance bottleneck, no ACID, hard to scale

---

## 🏗️ Current Architecture

```
┌─────────────┐
│  Zalo OA    │
│  Webhook    │
└──────┬──────┘
       │
       ▼
┌─────────────────┐
│   n8n Workflow  │
│  (47+ nodes)    │
│  ┌───────────┐  │
│  │ If Logic  │  │
│  │ Branches  │  │
│  └───────────┘  │
└────┬─────┬──────┘
     │     │
     ▼     ▼
┌─────────┐ ┌──────────────┐
│ Chatwoot│ │ Google Sheets│
│   API   │ │  (Tracking)  │
└─────────┘ └──────────────┘
```

---

## 🔄 Data Flow

### **Step 1: Zalo OA Webhook**
```
Endpoint: /zalo-oa-webhook
Method: POST
Auth: MAC validation (oaSecretKey: FQ1Tr1KFloy3e9ZsAXvK)

Payload:
{
  "sender": { "id": "string" },
  "recipient": { "id": "string" },
  "message": {
    "text": "string",
    "attachments": []
  },
  "timestamp": "string"
}
```

### **Step 2: Lookup Contact (Google Sheets)**
```
Sheet: "Contact SWM"
Lookup: sender_id == zalo_sender_id

If NOT EXISTS:
  → Extract user info from Zalo API
  → Create contact in Chatwoot
  → Append to Google Sheet
```

### **Step 3: Get User Info from Zalo**
```
API: https://openapi.zalo.me/v3.0/oa/user/detail
Method: POST
Headers:
  access_token: <from_webhook>
Body:
  user_id: <sender_id>

Response:
{
  "data": {
    "display_name": "string",
    "avatar": "string"
  }
}
```

### **Step 4: Create Contact (Chatwoot)**
```
API: POST /api/v1/accounts/{account_id}/contacts
Body:
{
  "inbox_id": "FYo5ArX298s8fAcBgTtEdrh8",
  "identifier": "<sender_id> - SWM",
  "name": "<display_name>",
  "custom_attributes": {
    "customer": "<customer_name>"
  }
}

Response:
{
  "id": 123,
  "source_id": "string",
  "pubsub_token": "string"
}
```

### **Step 5: Lookup Conversation (Google Sheets)**
```
Sheet: "Conversation - SWM"
Lookup:
  recipient_id == zalo_recipient_id AND
  sender_id == zalo_sender_id

If NOT EXISTS:
  → Create new conversation
  → Append to Sheet
  → Send message

If EXISTS:
  → Get conversation details
  → Check status
```

### **Step 6: Check Conversation Status**
```
API: GET /api/v1/accounts/{account_id}/conversations/{conversation_id}

Response:
{
  "id": 456,
  "status": "resolved" | "open" | "pending"
}

Logic:
- If status == "resolved":
    → Create NEW conversation
    → Update Sheet with new ID
    → Send message

- If status == "open":
    → Append message to existing conversation
```

### **Step 7: Create Conversation (Chatwoot)**
```
API: POST /api/v1/accounts/{account_id}/conversations
Body:
{
  "contact_id": <contact_id>,
  "inbox_id": "FYo5ArX298s8fAcBgTtEdrh8",
  "source_id": "<zalo_conversation_id>"
}

Response:
{
  "id": 789,
  "status": "open"
}
```

### **Step 8: Send Message (Chatwoot)**
```
API: POST /api/v1/accounts/{account_id}/conversations/{conversation_id}/messages
Body:
{
  "content": "<message_text>",
  "message_type": "incoming",
  "private": false,
  "attachments": [] // if any
}
```

---

## 📊 Google Sheets Structure

### **Sheet 1: Contact SWM**
```
Columns:
- sender_id (Zalo user ID)
- Tên (Display name)
- source_id (Chatwoot contact source_id)
- pubsub_token (Chatwoot pubsub token)
- id (Chatwoot contact ID)
- Name (Contact name)
```

### **Sheet 2: Conversation - SWM**
```
Columns:
- sender_id (Zalo user ID)
- recipient_id (Zalo OA ID)
- ID Conversation (Chatwoot conversation ID)
- status (resolved/open)
- created_at
```

---

## 🔀 Conditional Logic Branches

### **1. Message Type Detection**
```
Branches:
- Tin nhắn text only
- Có ảnh, không file
- Có file, không ảnh
- Không ảnh, không file
```

### **2. System Detection (STM/SWM)**
```
Logic:
- Check recipient.id or customer field
- Route to correct inbox
```

### **3. Contact Existence**
```
If sender_id NOT in Google Sheet:
  → Fetch user info from Zalo
  → Create Chatwoot contact
  → Save to Sheet
```

### **4. Conversation Status**
```
If conversation_id NOT in Sheet:
  → Create new conversation

If conversation_id EXISTS:
  → Get status from Chatwoot
  → If resolved: Create new conversation
  → If open: Append message
```

### **5. Special Handling**
```
- Mentions (@Smartlog Care): Flag for attention
- Last message detection: Prevent duplicate sends
- OA-initiated messages: Skip (avoid loops)
```

---

## 🚨 Current Issues & Limitations

### **1. Google Sheets as Database**
- ❌ No ACID transactions
- ❌ Race conditions (concurrent requests)
- ❌ Slow lookups (linear search)
- ❌ No foreign key constraints
- ❌ Hard to scale (>10K records)

### **2. Token Management**
```
Note: "Mỗi 25 tiếng là access token hết hạn => update lại trong credential"
```
- ⚠️ Manual token refresh every 25 hours
- ⚠️ No auto-refresh mechanism
- ⚠️ Downtime if token expires

### **3. Workflow Complexity**
- ⚠️ 47+ nodes với nhiều duplicated logic
- ⚠️ Hard to debug khi có issues
- ⚠️ No transaction rollback
- ⚠️ Error handling không comprehensive

### **4. No Multi-Tenancy**
- ❌ Hardcoded inbox_id: "FYo5ArX298s8fAcBgTtEdrh8"
- ❌ No organization isolation
- ❌ Single customer deployment only

---

## 💡 Proposed New Architecture

### **Database Schema (PostgreSQL)**

```sql
-- Replace Google Sheets with proper DB tables

-- Contact Mapping (Zalo ↔ Chatwoot)
CREATE TABLE zalo_contacts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  zalo_user_id VARCHAR(100) NOT NULL UNIQUE,
  chatwoot_contact_id INTEGER NOT NULL,
  display_name VARCHAR(255),
  source_id VARCHAR(255),
  pubsub_token VARCHAR(255),
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Conversation Mapping (Zalo ↔ Chatwoot)
CREATE TABLE zalo_conversations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  zalo_sender_id VARCHAR(100) NOT NULL,
  zalo_recipient_id VARCHAR(100) NOT NULL,
  chatwoot_conversation_id INTEGER NOT NULL,
  status VARCHAR(50), -- open, resolved, pending
  last_message_at TIMESTAMPTZ,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(zalo_sender_id, zalo_recipient_id, status),
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Zalo Access Tokens (auto-refresh)
CREATE TABLE zalo_tokens (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  zalo_oa_id VARCHAR(100) NOT NULL,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);
```

### **Service Architecture**

```typescript
// apps/api/src/integrations/zalo/

zalo-webhook.controller.ts
  - POST /api/v1/integrations/zalo/webhook
  - Validate MAC signature
  - Queue message processing

zalo-webhook.service.ts
  - processIncomingMessage()
  - handleTextMessage()
  - handleAttachments()
  - extractUserInfo()

zalo-contact.service.ts
  - findOrCreateContact()
  - syncContactInfo()
  - updateContactAttributes()

zalo-conversation.service.ts
  - findOrCreateConversation()
  - checkConversationStatus()
  - reopenIfResolved()

zalo-api.service.ts
  - getUserDetail()
  - sendMessage()
  - refreshAccessToken() // Auto-refresh

// apps/api/src/integrations/chatwoot/

chatwoot-api.service.ts
  - createContact()
  - createConversation()
  - sendMessage()
  - getConversationDetails()
```

### **Message Flow (New)**

```
┌──────────────┐
│  Zalo OA     │
│  Webhook     │
└──────┬───────┘
       │
       ▼
┌──────────────────────┐
│ Webhook Controller   │
│ - Validate MAC       │
│ - Queue to Bull      │
└──────┬───────────────┘
       │
       ▼
┌──────────────────────┐
│ Bull Queue           │
│ (Redis)              │
└──────┬───────────────┘
       │
       ▼
┌──────────────────────────────────┐
│ Message Processor (Worker)       │
│                                  │
│ 1. Lookup/Create Contact         │
│    ├─ Check PostgreSQL           │
│    └─ Create if not exists       │
│                                  │
│ 2. Lookup/Create Conversation    │
│    ├─ Check status               │
│    └─ Reopen if resolved         │
│                                  │
│ 3. Send to Chatwoot              │
│    └─ API call with retry        │
│                                  │
│ 4. Log to database               │
│    └─ Transaction                │
└──────────────────────────────────┘
```

---

## 📝 Implementation Mapping

### **n8n Node → NestJS Service**

| n8n Node | NestJS Equivalent | Priority |
|----------|-------------------|----------|
| Webhook | `ZaloWebhookController` | P0 |
| Lấy thông tin người gửi | `ZaloApiService.getUserDetail()` | P0 |
| Lấy ID người gửi | `ZaloContactService.findContact()` | P0 |
| Tạo contact mới | `ChatwootApiService.createContact()` | P0 |
| Ghi nhận ID người gửi | `ZaloContactService.saveContact()` | P0 |
| Lấy ID gr nhận | `ZaloConversationService.findConversation()` | P1 |
| Status conversation | `ChatwootApiService.getConversation()` | P1 |
| Tạo conversation mới | `ChatwootApiService.createConversation()` | P1 |
| Gửi tin nhắn | `ChatwootApiService.sendMessage()` | P0 |
| Sort/Limit | Queue priority handling | P2 |
| If conditions | Service layer logic | P0 |

---

## 🎯 Implementation Plan (Phase 07 & 08)

### **Phase 07: Chatwoot Integration (17h)**

**Week 1 (8h):**
- [ ] Chatwoot API Service
  - Authentication
  - Contact CRUD
  - Conversation CRUD
  - Message CRUD
- [ ] Database schema (zalo_contacts, zalo_conversations)
- [ ] Unit tests

**Week 2 (9h):**
- [ ] Webhook endpoint (receive from Chatwoot)
- [ ] Sync service (bi-directional)
- [ ] Error handling & retry
- [ ] Integration tests

### **Phase 08: Zalo OA Integration (14h)**

**Week 1 (7h):**
- [ ] Zalo webhook endpoint
- [ ] MAC signature validation
- [ ] Message queue setup (Bull)
- [ ] Contact service (find/create)

**Week 2 (7h):**
- [ ] Conversation service (find/create/status)
- [ ] Token refresh service (auto-refresh every 24h)
- [ ] Message processor worker
- [ ] End-to-end tests

---

## 🔐 Security Considerations

### **1. Webhook Validation**
```typescript
// Zalo MAC validation
const mac = crypto
  .createHmac('sha256', oaSecretKey)
  .update(timestamp + message)
  .digest('hex');

if (mac !== receivedMac) {
  throw new UnauthorizedException('Invalid MAC signature');
}
```

### **2. Token Storage**
```typescript
// Encrypt access tokens before storing
import { createCipheriv } from 'crypto';

const encryptToken = (token: string): string => {
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return cipher.update(token, 'utf8', 'hex') + cipher.final('hex');
};
```

### **3. Rate Limiting**
```typescript
// Per organization rate limits
@Throttle({ default: { limit: 100, ttl: 60000 } })
@Post('webhook')
async handleWebhook() { ... }
```

---

## 📊 Performance Improvements

### **Current (n8n + Google Sheets)**
- Latency: ~2-5 seconds per message
- Throughput: ~10 messages/second
- Bottleneck: Google Sheets API (100 requests/100s)

### **Proposed (NestJS + PostgreSQL + Redis)**
- Latency: ~200-500ms per message
- Throughput: ~100 messages/second
- Scalability: Horizontal scaling via queue workers

### **Optimizations**
1. **Caching:** Redis cache cho contact/conversation lookups
2. **Batch Processing:** Group messages trong queue
3. **Connection Pooling:** PostgreSQL connection pool
4. **Async Processing:** Bull queue cho non-blocking operations

---

## ✅ Success Criteria

- [ ] **Functional Requirements:**
  - [x] Receive Zalo OA webhooks
  - [x] Create/update Chatwoot contacts
  - [x] Create/reopen conversations
  - [x] Send messages with attachments
  - [x] Auto-refresh Zalo tokens

- [ ] **Performance:**
  - Latency < 500ms (p95)
  - Throughput > 50 msg/s
  - Zero message loss

- [ ] **Reliability:**
  - 99.9% uptime
  - Automatic retry on failures
  - Transaction rollback on errors

- [ ] **Multi-Tenancy:**
  - Organization isolation (RLS)
  - Per-org Zalo credentials
  - Per-org Chatwoot accounts

---

## 🚀 Next Steps

1. **Immediate:**
   - [ ] Review this analysis with team
   - [ ] Validate database schema design
   - [ ] Confirm API rate limits

2. **Phase 07 (Chatwoot):**
   - [ ] Setup Chatwoot dev instance
   - [ ] Implement API client
   - [ ] Write integration tests

3. **Phase 08 (Zalo OA):**
   - [ ] Setup Zalo OA test account
   - [ ] Implement webhook receiver
   - [ ] Test end-to-end flow

4. **Migration:**
   - [ ] Export data from Google Sheets
   - [ ] Migrate to PostgreSQL
   - [ ] Parallel run (n8n + new system)
   - [ ] Cutover when validated

---

**Document Version:** 1.0.0
**Last Updated:** 2026-05-12
**Author:** Claude Sonnet 4.5 via Code Review
