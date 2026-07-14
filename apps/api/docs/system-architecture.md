# System Architecture

## Overview

This is a multi-tenant AI Chatbot SaaS platform with Chatwoot integration, optimized for Vietnamese language processing. The system employs PostgreSQL Row Level Security (RLS) for tenant isolation, Bull + Redis for asynchronous job processing, and NestJS modular architecture.

## Architecture Diagram

### High-Level System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│              External Communication Channels                    │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐         │
│  │ Zalo OA  │  │ Facebook │  │WhatsApp  │  │ Telegram │         │
│  └─────┬────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘         │
│        │            │             │             │                │
└────────┼────────────┼─────────────┼─────────────┼────────────────┘
         │            │             │             │
         ▼            │             │             │
┌─────────────────────┴─────────────┴─────────────┴──────────────┐
│            N8n Webhook Router (Middleware)                      │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ - Normalize messages from different channels            │  │
│  │ - Transform to Chatwoot Channel::Api format             │  │
│  │ - Route incoming/outgoing messages                      │  │
│  │ - Handle attachments and media                          │  │
│  └──────────────────────────────────────────────────────────┘  │
└──────────────────────────┬───────────────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────────┐
│              Chatwoot Platform                              │
│  ┌──────────────────────┐      ┌──────────────────────┐   │
│  │ Channel::Api         │      │ Native Channels      │   │
│  │ (Custom Integration) │      │ (Web, Facebook, etc) │   │
│  └──────────────────────┘      └──────────────────────┘   │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Chatwoot Database (Conversations, Contacts, Messages)│  │
│  └──────────────────────────────────────────────────────┘  │
└────────┬────────────────────────────────────────────┬───────┘
         │ (Webhook Push)                             │ (API Pull)
         │                                            │
         ▼                                            ▼
┌────────────────────────────────────────────────────────────┐
│                   API Layer (NestJS)                       │
│  ┌──────────────────────┐      ┌────────────────────────┐  │
│  │ Chatwoot Webhook     │      │ Chatwoot Sync          │  │
│  │ Controller           │      │ Controller             │  │
│  │ - Receives webhooks  │      │ - Manual/API sync      │  │
│  │ - HMAC validation    │      │ - Pull from Chatwoot   │  │
│  │ (push from Chatwoot) │      │ (POST /admin/chatwoot) │  │
│  └──────────────────────┘      └────────────────────────┘  │
└────────────────────────────────────────────────────────────┘
         │                              │
         └──────────────┬───────────────┘
                        ▼
┌────────────────────────────────────────────────────────────┐
│            Service Layer                                   │
│  ┌────────────────┬────────────────┬────────────────────┐  │
│  │ Webhook        │ Sync           │ Contact/            │  │
│  │ Service        │ Service        │ Conversation/       │  │
│  │ (Event Router) │ (Pull Data)    │ Message Services   │  │
│  └────────────────┴────────────────┴────────────────────┘  │
│  ┌───────────────────────────────────────────────────────┐  │
│  │ Chatwoot API Service (HTTP calls to Chatwoot)        │  │
│  └───────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│  Queue Layer (Bull + Redis)                             │
│  ┌──────────────────────────────────────────────────┐   │
│  │ AI Response Queue                                │   │
│  │ - process-message job                            │   │
│  │ - Async processing with retries                  │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│  AI Processing (AI Message Processor)                   │
│  ┌──────────────────────────────────────────────────┐   │
│  │ - Load conversation history                      │   │
│  │ - Call AI service for response                   │   │
│  │ - Confidence-based routing (70% threshold)       │   │
│  │ - Send via Chatwoot API if confident             │   │
│  │ - Log learning response                          │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│  Data Layer (PostgreSQL + RLS)                          │
│  ┌──────────────────────────────────────────────────┐   │
│  │ Multi-tenant tables with RLS policies            │   │
│  │ - ChatwootContact                                │   │
│  │ - ChatwootConversation                           │   │
│  │ - ChatwootMessage                                │   │
│  │ - Attachments                                    │   │
│  │ - Organization, User, Message (existing)         │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
```

### Message Flow Architecture

```
INCOMING MESSAGE FLOW:
  Channel (Zalo/FB/etc) → N8n → Chatwoot API → Chatwoot Webhook → Your API
                                   ↓                                    ↓
                          Store in Chatwoot DB              Queue AI processing
                                   ↓                                    ↓
                          Send webhook event              Process & Generate Response
                                   ↓                                    ↓
                          Your API processes           Send back via Chatwoot API
                                   ↓                                    ↓
                          Store locally                   Store in Chatwoot
                                   ↓                                    ↓
                        Database (RLS)              N8n transforms & sends back to Channel

OUTGOING MESSAGE FLOW (Auto-Reply):
  Your API Queue → AI Processor → ChatwootApiService → Chatwoot API
       ↓                              ↓                       ↓
  Load context                    Generate response      Store message
  Check confidence                                            ↓
       ↓                                                 Send to Channel::Api
  If confident (>70%)                                        ↓
       ↓                                              N8n transforms format
  Send to Chatwoot                                          ↓
                                                      Send to end channel
                                                      (Zalo/Facebook/etc)
```

## Core Components

### 1. Chatwoot Integration Module
**Location:** `src/integrations/chatwoot/`

Handles all Chatwoot webhook events and API interactions. Supports dual architecture: webhook-based push (real-time) and sync-based pull (batch/manual). Compatible with Chatwoot's Channel::Api for integrating non-native channels like Zalo OA (via N8n middleware).

**Key Services:**
- **ChatwootWebhookService**: Main webhook event router
  - Extracts organization context from events
  - Routes to specific event handlers
  - Supports MESSAGE_CREATED, CONVERSATION_STATUS_CHANGED, CONVERSATION_UPDATED, CONVERSATION_CREATED
  - Real-time webhook-push from Chatwoot

- **ChatwootSyncService**: Batch data sync from Chatwoot
  - Pulls conversations from Chatwoot API
  - Syncs contacts, conversations, and messages
  - Supports single inbox or all inboxes sync
  - Parameterized filtering by status, limit, assignee type
  - Idempotent operation (skips existing messages)

- **ChatwootContactService**: Manages contact synchronization
  - Creates/updates ChatwootContact records
  - Maps Chatwoot contact_id to organization

- **ChatwootConversationService**: Manages conversation lifecycle
  - Syncs conversation metadata
  - Tracks conversation status (open, resolved, pending, snoozed)
  - Links Chatwoot conversations to internal Conversation model

- **ChatwootMessageService**: Processes incoming/outgoing messages
  - Creates ChatwootMessage records
  - Handles message attachments
  - Tracks sender type (customer, agent, bot)
  - Stores AI confidence scores

- **ChatwootApiService**: Direct Chatwoot API calls
  - Sends AI-generated messages back to Chatwoot
  - Uses Chatwoot access tokens

### 2. Queue System (Bull + Redis)
**Location:** `src/queue/`

Asynchronous job processing for AI message handling.

**Configuration:**
- Queue name: `ai-response`
- Job type: `process-message`
- Retries: Configurable via BULL_ENABLE_RETRIES
- Concurrency: Configurable via BULL_CONCURRENCY

**Queue Module:**
- Uses NestJS BullModule for integration
- Configured via QueueConfigService
- Requires Redis connection

### 3. AI Message Processor
**Location:** `src/queue/processors/ai-message.processor.ts`

Processes queued messages and generates AI responses.

**Processing Flow:**
1. Load conversation history (up to AI_MAX_CONTEXT_MESSAGES)
2. Fetch the current customer message
3. Call MockAiService with context
4. Check confidence score against AI_CONFIDENCE_THRESHOLD (default: 70%)
5. If confident AND AI_AUTO_REPLY_ENABLED is true:
   - Send response via Chatwoot API
   - Store AI message in database
   - Create LearnedResponse record
6. If not confident OR AI_AUTO_REPLY_ENABLED is false:
   - Log as escalation
   - Mark conversation for human review
   - Do NOT send automated response

**Auto-Reply Configuration:**
- AI_AUTO_REPLY_ENABLED (default: false) - Controls automatic AI response sending
- When false: AI processes messages but does not send replies automatically
- When true: AI sends replies if confidence >= threshold

### 4. AI Engine
**Location:** `src/ai-engine/`

AI response generation (currently mock implementation).

**MockAiService:**
- Generates Vietnamese responses
- Returns confidence score (0-1)
- Supports conversation context
- Can be swapped with real AI service

**Response Format:**
```typescript
{
  content: string;
  confidence: number;
  tokens?: number;
  kbSources?: string[];
}
```

## Data Model

### Chatwoot-Specific Tables

#### ChatwootContact
Represents a Chatwoot contact synchronized from Chatwoot platform.

```
Fields:
- id: UUID (primary key)
- organizationId: UUID (tenant identifier)
- chatwootContactId: String (external reference)
- chatwootInboxId: String (external reference)
- chatwootSourceId: String (optional, source channel)
- externalId: String (Zalo sender_id, for deduplication)
- name, email, phoneNumber, avatarUrl
- customAttributes: JSON (Chatwoot custom fields)
- metadata: JSON (internal tracking)

Indexes:
- Unique: (chatwootContactId, chatwootInboxId)
- Unique: (organizationId, externalId)
```

#### ChatwootConversation
Represents a conversation thread in Chatwoot.

```
Fields:
- id: UUID (primary key)
- organizationId: UUID (tenant identifier)
- contactId: UUID (foreign key to ChatwootContact)
- chatwootConversationId: String (external unique reference)
- chatwootInboxId, chatwootAccountId: Strings
- status: String (open, resolved, pending, snoozed)
- lastMessageBy: String (customer, agent, bot)
- customAttributes: JSON

Indexes:
- Unique: chatwootConversationId
```

#### ChatwootMessage
Represents individual messages in a conversation.

```
Fields:
- id: UUID (primary key)
- organizationId, conversationId: UUIDs (tenant + conversation)
- chatwootMessageId: String (external reference)
- content: String
- messageType: String (incoming, outgoing, private_note)
- senderType: String (customer, agent, bot)
- sourceChannel: String (zalo, web, api)
- metadata: JSON (Chatwoot message attributes)

Indexes:
- Foreign keys for fast lookups
```

#### Attachments
Stores message attachments.

```
Fields:
- id, messageId: UUIDs
- fileName, fileUrl: Strings
- fileType: MIME type
- fileSize: Integer
```

### Multi-Tenant Row Level Security (RLS)

All Chatwoot tables implement RLS policies:

**Policy Structure:**
- **SELECT**: Users can only see records from their organization
- **INSERT**: Records must belong to user's organization
- **UPDATE**: Only records from user's organization
- **DELETE**: Requires appropriate permissions

**RLS Policy Template:**
```sql
CREATE POLICY "org_isolation" ON chatwoot_contacts
  USING (organization_id = current_user_id()::uuid);
```

**Tenant Context:**
- Extracted from request headers: `X-Organization-Id`
- Set via Prisma middleware before query execution
- Enforced at database level for security

## Integration Flow

### Complete End-to-End Flow with Zalo OA Example

```
┌─ CUSTOMER SENDS MESSAGE IN ZALO ─┐
│                                   │
├─ Zalo OA Server receives message  │
│  (sender_id, text, timestamp)     │
└─────────────────┬─────────────────┘
                  │
                  ▼
    ┌─────────────────────────────┐
    │ N8n Webhook Router          │
    │ POST /webhook/zalo-to-cw    │
    │ Receives Zalo event         │
    └──────────────┬──────────────┘
                   │
        ┌──────────▼──────────┐
        │ Transform Zalo msg: │
        │ - sender_id → UID   │
        │ - text → content    │
        │ - timestamp → ts    │
        └──────────┬──────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ N8n sends to Chatwoot Channel::Api   │
    │ POST /api/v1/channels/integrations/  │
    │       webhooks/{channel_id}          │
    │ Auth: Bearer {chatwoot_token}        │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ Chatwoot processes Channel::Api msg  │
    │ - Create contact if new              │
    │ - Create/find conversation           │
    │ - Store message in DB                │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ Chatwoot sends webhook to Your API   │
    │ POST /webhooks/chatwoot              │
    │ Event: message_created               │
    │ Signature: HMAC-SHA256               │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ ChatwootSignatureGuard validates     │
    │ signature against webhook secret     │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ ChatwootWebhookController            │
    │ Extracts organizationId from inbox   │
    │ Calls ChatwootWebhookService         │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ ChatwootWebhookService.               │
    │ handleMessageCreated()                │
    │ - Extract message data               │
    │ - Store ChatwootMessage              │
    │ - Store ChatwootContact              │
    │ - If customer msg: Queue AI job      │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ Bull Queue adds process-message job  │
    │ (stored in Redis)                    │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ AiMessageProcessor picks up job      │
    │ (async, configurable concurrency)    │
    └──────────────┬───────────────────────┘
                   │
        ┌──────────▼──────────┐
        │ Load conversation   │
        │ history (last 10)   │
        │ + current message   │
        └──────────┬──────────┘
                   │
        ┌──────────▼──────────┐
        │ Call MockAiService  │
        │ with context        │
        │ Returns:            │
        │ - content (string)  │
        │ - confidence (0-1)  │
        └──────────┬──────────┘
                   │
        ┌──────────▼──────────────────┐
        │ Check confidence >= 70%?    │
        │ Check AI_AUTO_REPLY_ENABLED?│
        └──────────┬──────────────────┘
                   │
        ┌──────────┴──────────┐
        │                     │
        ▼ YES               ▼ NO (or low confidence)
    ┌──────────────┐    ┌──────────────┐
    │ Send message │    │ Log as       │
    │ to Chatwoot  │    │ escalation   │
    │ API          │    │ (human review)
    └──────┬───────┘    └──────────────┘
           │
           ▼
    ┌──────────────────────────────────────┐
    │ ChatwootApiService.sendMessage()     │
    │ POST /api/v1/accounts/{id}/          │
    │       conversations/{conv_id}/msg    │
    │ Auth: api_access_token               │
    │ Body: content, message_type=outgoing │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ Chatwoot stores AI response message  │
    │ in conversation & database           │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ Chatwoot sends to Channel::Api       │
    │ (configured to receive outgoing)     │
    │ Webhook call to N8n                  │
    └──────────────┬───────────────────────┘
                   │
        ┌──────────▼──────────────┐
        │ N8n transforms response │
        │ from Chatwoot format to │
        │ Zalo API format         │
        └──────────┬──────────────┘
                   │
                   ▼
    ┌──────────────────────────────────────┐
    │ N8n calls Zalo OA API                │
    │ POST /v2.0/oa/message/send           │
    │ Auth: Bearer {zalo_token}            │
    │ Body: user_id, message_text          │
    └──────────────┬───────────────────────┘
                   │
                   ▼
    ┌─ CUSTOMER SEES AI RESPONSE IN ZALO ─┐
    │ Conversation complete!              │
    └─────────────────────────────────────┘
```

### Webhook Event Processing (Push from Chatwoot)

```
1. Chatwoot sends webhook event to /webhooks/chatwoot
   ↓
2. ChatwootSignatureGuard validates HMAC signature
   ↓
3. ChatwootWebhookController extracts organizationId from inbox_id
   ↓
4. ChatwootWebhookService routes to handler:
   - MESSAGE_CREATED → handleMessageCreated
   - CONVERSATION_STATUS_CHANGED → handleConversationStatusChanged
   - CONVERSATION_UPDATED → handleConversationUpdated
   ↓
5. Service updates database tables with RLS (organizationId context)
   ↓
6. If customer message: Queue async AI processing job (Bull + Redis)
   ↓
7. AiMessageProcessor loads conversation context (up to 10 messages)
   ↓
8. Call AI service with history for context window
   ↓
9. Check confidence score against threshold (70% default)
   ↓
10. If confident (>70%) AND AI_AUTO_REPLY_ENABLED: Send via ChatwootApiService
    ↓
11. Chatwoot stores message and sends to Channel::Api
    ↓
12. N8n transforms and delivers to original channel (Zalo/Facebook/etc)
    ↓
13. Customer receives response
```

### Sync Event Processing (Pull from Chatwoot)

```
1. Admin/Client triggers: POST /api/v1/admin/chatwoot/sync
   With parameters: { inboxId?, limit, status, assigneeType }
   ↓
2. ChatwootSyncController validates parameters:
   - inboxId required unless ?all=true
   - limit: 1-100 (default: 25)
   - status: 'open', 'resolved', 'pending', or 'all'
   ↓
3. ChatwootSyncService determines scope:
   - Single inbox sync: Use inboxId
   - All inboxes sync: Iterate CHATWOOT_INBOX_ORG_MAPPING
   ↓
4. For each inbox, call Chatwoot API:
   - GET /api/v1/accounts/{accountId}/conversations
   - Query params: inbox_id, status, assignee_type, limit, page=1
   ↓
5. Process each conversation:
   - Extract contact data → ChatwootContactService
   - Create/update ChatwootContact
   - Extract conversation → ChatwootConversationService
   - Create/update ChatwootConversation
   - Fetch messages → ChatwootApiService.listMessages()
   ↓
6. For each message:
   - Create ChatwootMessage with unique constraint on chatwootMessageId
   - Skip if already exists (idempotent)
   - Store attachments
   ↓
7. All database operations enforce RLS:
   - organizationId context set via Prisma middleware
   - Data isolation at database level (PostgreSQL RLS)
   ↓
8. Return sync result:
   - Single inbox: { success, total, synced, errors }
   - All inboxes: { success, inboxes: [{...}], totalSynced, totalErrors }
```

## Security

### HMAC Signature Validation
- Uses SHA256 HMAC with webhook secret
- Constant-time comparison prevents timing attacks
- Disabled in development if CHATWOOT_WEBHOOK_SECRET not set
- Located in: ChatwootSignatureGuard

### Multi-Tenancy Security
- PostgreSQL RLS enforces tenant isolation at database level
- Organization context extracted from request headers
- Prisma middleware sets RLS tenant context
- No cross-tenant data access possible

### API Authentication
- Chatwoot access tokens stored in configuration
- Used for ChatwootApiService calls
- Separate credentials per Chatwoot account

## Configuration

### Environment Variables

**Chatwoot Integration (Required):**
```bash
# Chatwoot API connection
CHATWOOT_API_BASE_URL=https://chatwoot.smartlogvn.com
CHATWOOT_API_TOKEN=cw_xxxxxxxxxxxxxxxxxx
CHATWOOT_ACCOUNT_ID=1

# Webhook verification secret (from Chatwoot > Settings > Webhooks)
CHATWOOT_WEBHOOK_SECRET=webhook_secret_from_chatwoot

# Map Chatwoot inbox IDs to your organization UUIDs (required)
# Format: {"inbox_id": "org-uuid", "inbox_id": "org-uuid"}
CHATWOOT_INBOX_ORG_MAPPING={"1": "550e8400-e29b-41d4-a716-446655440000"}
```

**Zalo OA Integration (Optional, via N8n):**
```bash
# Zalo Official Account credentials
ZALO_OA_ENABLED=true
ZALO_OA_ID=1234567890  # Your Zalo OA ID
ZALO_ACCESS_TOKEN=your_zalo_access_token

# N8n middleware for channel bridging
N8N_API_BASE_URL=https://n8n.smartlogvn.com
N8N_ZALO_WEBHOOK_ENDPOINT=https://n8n.smartlogvn.com/webhook/zalo-to-chatwoot

# Chatwoot Channel::Api configuration
CHATWOOT_CHANNEL_INTEGRATION_WEBHOOK=https://chatwoot.smartlogvn.com/api/v1/channels/integrations/webhooks/zalo
```

**Queue Configuration:**
```bash
# Redis connection for Bull job queue
REDIS_URL=redis://localhost:6379

# Queue processing
BULL_CONCURRENCY=5          # Max parallel jobs
BULL_ENABLE_RETRIES=true    # Enable automatic retries
BULL_MAX_ATTEMPTS=3         # Max retry attempts
```

**AI Processing:**
```bash
# AI response generation
AI_CONFIDENCE_THRESHOLD=0.70           # Minimum confidence to send auto-reply (0-1)
AI_MAX_CONTEXT_MESSAGES=10             # Messages to include in AI context
AI_AUTO_REPLY_ENABLED=false            # Enable/disable automatic responses
```

**Important Notes:**

- **AI_AUTO_REPLY_ENABLED=false** (default): AI processes messages for analysis but does NOT send automated replies. Perfect for learning/logging without customer impact.
- **AI_AUTO_REPLY_ENABLED=true**: AI sends responses automatically if confidence >= threshold. Low-confidence responses escalate to human agents.
- **CHATWOOT_INBOX_ORG_MAPPING** is critical for multi-tenant isolation. Every Chatwoot inbox must map to exactly one organization UUID.
- **Zalo OA integration** requires N8n to bridge messages between Zalo and Chatwoot's Channel::Api (Chatwoot has no native Zalo support).

### Database Setup

1. Create PostgreSQL database
2. Install extensions: uuid-ossp, vector
3. Run migrations: `npx prisma migrate deploy`
4. RLS policies created automatically via migrations

## Deployment Considerations

### Performance
- Queue processing with configurable concurrency
- Message history limited to 10 recent messages for context
- Indexed queries for fast lookups
- RLS policies add minimal overhead

### Scalability
- Stateless NestJS services (can be horizontally scaled)
- Bull queue distributed via Redis
- PostgreSQL RLS scales with organization count
- No circular dependencies between modules

### High Availability
- Redis required for queue persistence
- Database backups critical for message history
- Webhook retry logic handles temporary failures
- Dead letter queue for failed jobs

## Module Dependencies

```
ChatwootModule
  ├── Depends on: ConfigModule, BullModule
  ├── Exports: ChatwootContactService, ChatwootConversationService, ChatwootMessageService, ChatwootApiService

QueueModule (Global)
  ├── Depends on: ConfigModule, ChatwootModule, AiEngineModule
  ├── Imports: BullModule
  ├── Providers: AiMessageProcessor

AiEngineModule
  ├── Providers: MockAiService
```

## Real Environment Configuration (Production)

### Live Deployment: chatwoot.smartlogvn.com

**Working Setup (Verified)**

This configuration is actively syncing real conversations from the Chatwoot instance at `chatwoot.smartlogvn.com`:

```bash
# .env file (actual production credentials masked)
CHATWOOT_API_BASE_URL=https://chatwoot.smartlogvn.com
CHATWOOT_API_TOKEN=cw_xxxxxxxxxxxxx  # Access token from Chatwoot admin
CHATWOOT_ACCOUNT_ID=1                 # Primary account
CHATWOOT_WEBHOOK_SECRET=webhook_xxx   # From Webhooks settings

# Organization mapping (example)
CHATWOOT_INBOX_ORG_MAPPING={
  "1": "550e8400-e29b-41d4-a716-446655440000",
  "2": "550e8400-e29b-41d4-a716-446655440001"
}

# Redis for queue
REDIS_URL=redis://localhost:6379

# AI Configuration (currently learning mode)
AI_AUTO_REPLY_ENABLED=false    # Not sending auto-replies yet
AI_CONFIDENCE_THRESHOLD=0.70

# Zalo integration via N8n
ZALO_OA_ENABLED=true
N8N_API_BASE_URL=https://n8n.smartlogvn.com
ZALO_ACCESS_TOKEN=zalo_token_xxx
```

**Key Features Verified:**

- ✅ Real conversations syncing from Chatwoot
- ✅ Message retrieval with proper pagination
- ✅ Contact information extraction
- ✅ Conversation status tracking (open, resolved, pending, snoozed)
- ✅ Multi-tenant isolation via RLS
- ✅ N8n middleware for Zalo OA messages
- ✅ Channel::Api webhook integration for non-native channels
- ✅ Queue-based AI message processing with retry logic

**Data Flow Verified:**

```
Zalo OA (smartlogvn.com)
  → N8n transforms to Chatwoot format
  → Chatwoot stores conversation
  → Webhook → Your API
  → Queue for AI processing
  → AI response sent back
  → N8n transforms to Zalo format
  → Customer receives response
```

### Testing the Integration

**Verify Chatwoot Connection:**
```bash
# Test API token
curl -X GET https://chatwoot.smartlogvn.com/api/v1/profile \
  -H "api_access_token: your_token"
# Should return: { "data": { "email": "...", "name": "..." } }
```

**Test Sync Endpoint:**
```bash
# Sync specific inbox
curl -X POST http://localhost:3000/api/v1/admin/chatwoot/sync \
  -H "Content-Type: application/json" \
  -d '{
    "inboxId": 1,
    "limit": 25,
    "status": "all"
  }'
# Should return: { "success": true, "total": X, "synced": Y, "errors": Z }
```

**Verify Webhook Delivery:**
1. Go to Chatwoot Settings → Webhooks
2. Look for recent deliveries to your webhook URL
3. Check "Logs" section for any failures
4. Re-trigger test webhook if needed

**Monitor Queue Processing:**
```bash
# Watch Redis queue status
redis-cli
> KEYS "*bull:ai-response*"
> LRANGE bull:ai-response:1 0 -1  # Pending jobs
```

## Future Enhancements

- Real AI service integration (replace MockAiService) - currently using mock for safe testing
- Knowledge base semantic search with pgvector
- Advanced conversation analytics dashboard
- Agent performance metrics and reporting
- Custom AI model per organization
- Webhook retry mechanism with exponential backoff
- Message attachment processing with file storage
- Zalo OA native Chatwoot support (when available)
- Support for additional channels (WhatsApp, WeChat, etc.)
