# Chatwoot Integration Guide

**Version:** 1.0.0
**Status:** Production Ready
**Last Updated:** 2026-05-12
**Implementation Phase:** Phase 02 Complete

---

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Database Schema](#database-schema)
4. [Webhook Implementation](#webhook-implementation)
5. [Webhook Events](#webhook-events)
6. [API Integration](#api-integration)
7. [Queue Processing](#queue-processing)
8. [Configuration](#configuration)
9. [Deployment](#deployment)
10. [Troubleshooting](#troubleshooting)

---

## Overview

This integration enables bi-directional communication between Chatwoot and our AI Chatbot SaaS platform. The system:

- **Receives** messages and conversation updates from Chatwoot via webhooks
- **Stores** contacts, conversations, messages, and attachments in PostgreSQL
- **Processes** messages asynchronously using Bull Queue
- **Sends** AI-generated responses back to Chatwoot
- **Enforces** multi-tenancy with Row-Level Security (RLS)

**Key Benefits:**
- Replaces Google Sheets with a scalable PostgreSQL database
- Enables async AI processing for high-volume scenarios
- Provides conversation history and analytics
- Maintains complete message audit trail
- Scales horizontally with worker processes

---

## Architecture

```
External Systems:                Chatwoot          Zalo OA
                                    │                 │
                                    └─ Webhook ──────┘
                                         │
                                         ▼
                         ┌──────────────────────────┐
                         │  NestJS API Gateway      │
                         │  POST /webhooks/chatwoot │
                         └───────┬──────────────────┘
                                 │
                    ┌────────────┼────────────┐
                    ▼            ▼            ▼
           ┌──────────────┐ ┌──────────┐ ┌────────┐
           │  PostgreSQL  │ │ Bull     │ │ Logger │
           │              │ │ Queue    │ │        │
           │ • Contacts   │ │ (Redis)  │ └────────┘
           │ • Convsns    │ │          │
           │ • Messages   │ │ 3 Queues │
           │ • Attmts     │ │ + Retry  │
           └──────────────┘ └────┬─────┘
                                 │
                                 ▼
                    ┌──────────────────────┐
                    │ Worker Process       │
                    │ - Load context       │
                    │ - Generate response  │
                    │ - Send to Chatwoot   │
                    │ - Update metrics     │
                    └──────────────────────┘
```

### Message Flow

```
1. Zalo OA / Chatwoot sends webhook
   └─ POST /api/v1/webhooks/chatwoot
   └─ Body: Webhook event (message_created, contact_updated, etc)
   └─ Headers: X-Chatwoot-Signature (HMAC SHA256)

2. Webhook Handler validates signature
   └─ Extract tenant context (from inbox_id mapping)
   └─ Check for idempotency (message already processed?)

3. Store in Database (RLS enforced)
   └─ Upsert contact in chatwoot_contacts
   └─ Upsert conversation in chatwoot_conversations
   └─ Insert message in chatwoot_messages
   └─ Insert attachments in attachments table

4. Queue AI Processing job
   └─ Create job in ai-response queue
   └─ Priority: High (VIP) / Normal / Low
   └─ Include conversation context

5. Return 200 OK (<100ms response time)

6. Worker processes job asynchronously
   └─ Load conversation history (last 10 messages)
   └─ Generate AI response (mock, confidence scoring)
   └─ Send to Chatwoot API
   └─ Update conversation metrics
   └─ Mark job completed
```

---

## Database Schema

### chatwoot_contacts

Maps Chatwoot contacts to organization tenants.

```sql
CREATE TABLE public.chatwoot_contacts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  inbox_id VARCHAR(255) NOT NULL,
  contact_id INTEGER NOT NULL,
  display_name VARCHAR(255),
  phone VARCHAR(20),
  email VARCHAR(255),
  avatar_url TEXT,
  custom_attributes JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Multi-tenant RLS policy
CREATE POLICY "Organizations can only see their own contacts"
ON chatwoot_contacts
FOR SELECT
USING (organization_id = current_setting('app.current_org_id')::uuid);
```

**Columns:**
- `id`: Unique identifier (UUID)
- `organization_id`: Tenant isolation (FK to organizations)
- `inbox_id`: Chatwoot inbox identifier
- `contact_id`: Chatwoot contact ID
- `display_name`: Contact name
- `phone`: Phone number
- `email`: Email address
- `avatar_url`: Profile picture URL
- `custom_attributes`: Custom fields (JSON)
- `created_at`, `updated_at`: Timestamps

**Indexes:**
```sql
CREATE INDEX idx_chatwoot_contacts_org ON chatwoot_contacts(organization_id);
CREATE INDEX idx_chatwoot_contacts_inbox ON chatwoot_contacts(inbox_id);
CREATE INDEX idx_chatwoot_contacts_contact_id ON chatwoot_contacts(contact_id);
```

### chatwoot_conversations

Tracks Chatwoot conversations and AI metrics.

```sql
CREATE TABLE public.chatwoot_conversations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id INTEGER NOT NULL,
  contact_id UUID REFERENCES chatwoot_contacts(id) ON DELETE CASCADE,
  inbox_id VARCHAR(255) NOT NULL,
  status VARCHAR(50) DEFAULT 'open',
  ai_handled_count INTEGER DEFAULT 0,
  ai_confidence_avg FLOAT DEFAULT 0.0,
  human_takeover_count INTEGER DEFAULT 0,
  metrics JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Multi-tenant RLS policy
CREATE POLICY "Organizations can only see their own conversations"
ON chatwoot_conversations
FOR SELECT
USING (organization_id = current_setting('app.current_org_id')::uuid);
```

**Columns:**
- `conversation_id`: Chatwoot conversation ID
- `contact_id`: FK to chatwoot_contacts
- `status`: open, resolved, pending
- `ai_handled_count`: Number of AI-handled messages
- `ai_confidence_avg`: Average AI confidence score
- `human_takeover_count`: Times escalated to humans
- `metrics`: Additional JSON data

### chatwoot_messages

All messages in conversations.

```sql
CREATE TABLE public.chatwoot_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES chatwoot_conversations(id),
  message_id INTEGER NOT NULL,
  sender_type VARCHAR(50), -- 'contact', 'agent', 'bot'
  sender_id VARCHAR(255),
  content TEXT,
  message_type VARCHAR(50), -- 'incoming', 'outgoing'
  created_at TIMESTAMPTZ DEFAULT now()
);
```

**Columns:**
- `message_id`: Chatwoot message ID
- `conversation_id`: FK to chatwoot_conversations
- `sender_type`: Who sent (contact, agent, bot)
- `sender_id`: ID of sender
- `content`: Message text
- `message_type`: incoming or outgoing

### attachments

Files, images, videos in messages.

```sql
CREATE TABLE public.attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES chatwoot_messages(id),
  attachment_id VARCHAR(255),
  file_type VARCHAR(50), -- 'image', 'video', 'file'
  file_url TEXT NOT NULL,
  file_name VARCHAR(255),
  file_size BIGINT,
  created_at TIMESTAMPTZ DEFAULT now()
);
```

**Columns:**
- `attachment_id`: Chatwoot attachment ID
- `file_type`: Type of attachment
- `file_url`: URL to download
- `file_name`: Original filename
- `file_size`: File size in bytes

---

## Webhook Implementation

### Webhook Endpoint

```
POST /api/v1/webhooks/chatwoot
Content-Type: application/json
X-Chatwoot-Signature: sha256=<HMAC_SHA256_SIGNATURE>

{
  "event": "message_created",
  "data": { ... }
}
```

### Signature Validation

Chatwoot sends HMAC SHA256 signature in `X-Chatwoot-Signature` header.

```typescript
// chatwoot-signature.guard.ts
@Injectable()
export class ChatwootSignatureGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const signature = request.headers['x-chatwoot-signature'];
    const body = request.rawBody || JSON.stringify(request.body);

    const secret = process.env.CHATWOOT_WEBHOOK_SECRET;
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(body)
      .digest('hex');

    // Constant-time comparison to prevent timing attacks
    const valid = timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature),
    );

    if (!valid) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    return true;
  }
}
```

### Webhook Handler

```typescript
// chatwoot-webhook.controller.ts
@Controller('api/v1/webhooks')
export class ChatwootWebhookController {
  constructor(private service: ChatwootWebhookService) {}

  @Post('chatwoot')
  @UseGuards(ChatwootSignatureGuard)
  @UseInterceptors(TenantInterceptor)
  async handleWebhook(
    @Body() payload: ChatwootWebhookEventDto,
    @Req() request: Request,
  ) {
    const orgId = request['tenantId'];

    try {
      await this.service.processWebhook(payload, orgId);
      return { status: 'received' };
    } catch (error) {
      this.logger.error('Webhook processing failed', error);
      throw new BadRequestException('Invalid webhook');
    }
  }
}
```

---

## Webhook Events

### message_created

Triggered when a new message is received.

```json
{
  "event": "message_created",
  "data": {
    "id": 123,
    "content": "Hello, I need help",
    "message_type": "incoming",
    "created_at": "2026-05-12T15:30:00Z",
    "sender": {
      "id": 456,
      "name": "John Doe",
      "email": "john@example.com"
    },
    "conversation": {
      "id": 789,
      "inbox_id": "FYo5ArX298s8fAcBgTtEdrh8"
    },
    "attachments": [
      {
        "id": 321,
        "file_type": "image",
        "file_url": "https://..."
      }
    ]
  }
}
```

**Processing Steps:**
1. Validate signature
2. Extract tenant from inbox_id
3. Upsert contact
4. Upsert conversation
5. Insert message
6. Insert attachments
7. Queue AI response job (if from contact)
8. Return 200 OK

### conversation_updated

Triggered when conversation status changes.

```json
{
  "event": "conversation_updated",
  "data": {
    "id": 789,
    "status": "resolved",
    "updated_at": "2026-05-12T15:45:00Z"
  }
}
```

**Processing Steps:**
1. Update conversation status in chatwoot_conversations
2. Log status change
3. Update metrics

### contact_updated

Triggered when contact info changes.

```json
{
  "event": "contact_updated",
  "data": {
    "id": 456,
    "name": "John Doe Updated",
    "email": "john.new@example.com",
    "custom_attributes": {
      "customer": "Acme Corp"
    }
  }
}
```

**Processing Steps:**
1. Update contact in chatwoot_contacts
2. Update custom attributes
3. Log update

---

## API Integration

### Chatwoot API Service

```typescript
// chatwoot-api.service.ts
@Injectable()
export class ChatwootApiService {
  private readonly httpService = inject(HttpService);
  private readonly logger = new Logger(ChatwootApiService.name);

  constructor() {
    this.baseUrl = process.env.CHATWOOT_BASE_URL;
    this.apiToken = process.env.CHATWOOT_API_TOKEN;
  }

  // Send outgoing message to Chatwoot
  async sendMessage(
    conversationId: number,
    content: string,
    orgId: string,
  ): Promise<ChatwootMessage> {
    const url = `${this.baseUrl}/api/v1/accounts/${orgId}/conversations/${conversationId}/messages`;

    const response = await this.httpService.axiosRef.post(url, {
      content,
      message_type: 'outgoing',
      private: false,
    }, {
      headers: {
        'Api-Token': this.apiToken,
        'Content-Type': 'application/json',
      },
    });

    this.logger.log(`Sent message to conversation: ${conversationId}`);
    return response.data;
  }

  // Get conversation details
  async getConversation(
    conversationId: number,
    orgId: string,
  ): Promise<ChatwootConversation> {
    const url = `${this.baseUrl}/api/v1/accounts/${orgId}/conversations/${conversationId}`;

    const response = await this.httpService.axiosRef.get(url, {
      headers: { 'Api-Token': this.apiToken },
    });

    return response.data;
  }

  // Add label to conversation
  async addLabel(
    conversationId: number,
    label: string,
    orgId: string,
  ): Promise<void> {
    const url = `${this.baseUrl}/api/v1/accounts/${orgId}/conversations/${conversationId}/labels`;

    await this.httpService.axiosRef.post(url, { labels: [label] }, {
      headers: { 'Api-Token': this.apiToken },
    });

    this.logger.log(`Added label "${label}" to conversation: ${conversationId}`);
  }

  // Assign conversation to agent
  async assignToAgent(
    conversationId: number,
    agentId: number,
    orgId: string,
  ): Promise<void> {
    const url = `${this.baseUrl}/api/v1/accounts/${orgId}/conversations/${conversationId}/assignments`;

    await this.httpService.axiosRef.post(url, { assignee_id: agentId }, {
      headers: { 'Api-Token': this.apiToken },
    });

    this.logger.log(`Assigned conversation ${conversationId} to agent ${agentId}`);
  }
}
```

### Configuration

Store in environment variables:

```bash
# .env
CHATWOOT_BASE_URL=https://chatwoot.example.com
CHATWOOT_API_TOKEN=<your_api_token>
CHATWOOT_WEBHOOK_SECRET=<webhook_signing_secret>

# Inbox ID → Organization ID mapping
CHATWOOT_INBOX_MAP={"FYo5ArX298s8fAcBgTtEdrh8":"550e8400-e29b-41d4-a716-446655440001"}
```

---

## Queue Processing

### Bull Queue Configuration

```typescript
// queue-config.ts
import { BullModule } from '@nestjs/bull';
import { ConfigModule } from '@nestjs/config';

export const QueueModuleConfig = BullModule.forRoot({
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT) || 6379,
    password: process.env.REDIS_PASSWORD,
  },
});

// In module imports
@Module({
  imports: [
    QueueModuleConfig,
    BullModule.registerQueue(
      { name: 'ai-response' },
      { name: 'ai-send' },
      { name: 'escalation' },
    ),
  ],
})
export class QueueModule {}
```

### Job Processing

```typescript
// ai-message.processor.ts
@Processor('ai-response')
export class AiMessageProcessor {
  constructor(
    private prisma: PrismaService,
    private chatweetApi: ChatwootApiService,
    private aiService: MockAiService,
    private logger: Logger,
  ) {}

  @Process()
  async processMessage(job: Job<AiMessageJobData>) {
    const { conversationId, messageId, orgId } = job.data;

    try {
      // 1. Load conversation context
      const messages = await this.prisma.chatwootMessage.findMany({
        where: { conversation_id: conversationId },
        orderBy: { created_at: 'asc' },
        take: 10,
      });

      // 2. Generate AI response
      const response = await this.aiService.generateResponse(messages);

      // 3. Check confidence
      if (response.confidence >= 0.7) {
        // 4. Send to Chatwoot
        await this.chatweetApi.sendMessage(conversationId, response.text, orgId);

        // 5. Update metrics
        await this.prisma.chatwootConversation.update({
          where: { conversation_id: conversationId },
          data: {
            ai_handled_count: { increment: 1 },
            ai_confidence_avg: {
              // Calculate running average
            },
          },
        });

        this.logger.log(`AI handled message: ${messageId}`);
      } else {
        // Escalate to human
        await this.chatweetApi.addLabel(conversationId, 'needs-review', orgId);
        this.logger.log(`Message escalated: ${messageId}`);
      }
    } catch (error) {
      this.logger.error(`Failed to process message: ${messageId}`, error);
      throw error; // Retry by Bull
    }
  }
}
```

### Job Retry Logic

```typescript
// Queue configuration with retry
BullModule.registerQueue({
  name: 'ai-response',
  defaultJobOptions: {
    attempts: 3,          // Max 3 attempts
    backoff: {
      type: 'exponential',
      delay: 2000,        // 2s, 4s, 8s
    },
    removeOnComplete: true,   // Remove after success
    removeOnFail: false,      // Keep failed jobs
  },
});
```

---

## Configuration

### Environment Variables

```bash
# Chatwoot
CHATWOOT_BASE_URL=https://chatwoot.example.com
CHATWOOT_API_TOKEN=<your_api_token>
CHATWOOT_WEBHOOK_SECRET=<webhook_signing_secret>

# Database
DATABASE_URL=postgresql://user:password@localhost:5432/chatbot_saas

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=<optional>

# Organization to Inbox mapping
CHATWOOT_INBOX_MAP={"inbox_id":"organization_uuid"}

# Features
ENABLE_BULL_BOARD=true
LOG_LEVEL=info
```

### Module Registration

```typescript
// chatwoot.module.ts
@Module({
  imports: [
    PrismaModule,
    BullModule.registerQueue({ name: 'ai-response' }),
    HttpModule,
  ],
  controllers: [ChatwootWebhookController],
  providers: [
    ChatwootWebhookService,
    ChatwootContactService,
    ChatwootConversationService,
    ChatwootMessageService,
    ChatwootApiService,
    AiMessageProcessor,
  ],
  exports: [ChatwootApiService],
})
export class ChatwootModule {}
```

---

## Deployment

### Production Checklist

- [ ] Chatwoot instance running and accessible
- [ ] Webhook secret configured securely
- [ ] Redis instance running (separate from cache)
- [ ] PostgreSQL database with RLS enabled
- [ ] Environment variables set in .env.production
- [ ] Bull Board disabled or protected in production
- [ ] Health checks configured
- [ ] Monitoring and alerting setup
- [ ] Database backups automated
- [ ] Rate limiting configured
- [ ] Error logging aggregated (CloudWatch, ELK)
- [ ] Load testing completed

### Scaling Considerations

**Horizontal Scaling:**
- Multiple NestJS API instances behind load balancer
- Multiple worker processes (Bull workers)
- Shared PostgreSQL with connection pooling
- Shared Redis for queue and cache

**Performance Optimization:**
- Use read replicas for analytics queries
- Index conversation queries on organization_id + inbox_id
- Cache frequent lookups in Redis
- Implement message batching in worker

---

## Troubleshooting

### Webhook Signature Validation Fails

**Symptom:** All webhooks return 401 Unauthorized

**Solutions:**
1. Verify CHATWOOT_WEBHOOK_SECRET matches Chatwoot settings
2. Check that webhook body is raw (not parsed before guard)
3. Ensure signature header format is correct

```typescript
// Middleware to capture raw body
app.use(express.raw({ type: 'application/json' }), (req, res, next) => {
  req.rawBody = req.body;
  req.body = JSON.parse(req.body);
  next();
});
```

### Messages Not Appearing in Database

**Symptom:** Webhook returns 200 but no data in chatwoot_messages table

**Solutions:**
1. Check PostgreSQL connection and RLS policies
2. Verify organization_id is extracted correctly
3. Check application logs for errors
4. Verify inbox_id mapping is correct

```sql
-- Check RLS is working
SELECT * FROM chatwoot_messages
WHERE organization_id = '550e8400-e29b-41d4-a716-446655440001';
```

### Queue Jobs Not Processing

**Symptom:** Jobs stay in "Waiting" status

**Solutions:**
1. Verify Redis connection
2. Check worker process is running
3. Monitor Bull Board at /admin/queues
4. Check worker logs for errors

```bash
# Monitor queue from CLI
redis-cli
> llen bull:ai-response:waiting
```

### High Webhook Latency

**Symptom:** Webhook responses take >100ms

**Solutions:**
1. Profile database queries (add indexes)
2. Implement request caching in Redis
3. Use connection pooling
4. Reduce number of joins in queries

### Conversation Status Not Updating

**Symptom:** conversation_updated events received but status not changing

**Solutions:**
1. Verify webhook event payload has status field
2. Check UPDATE query in service
3. Verify RLS policy allows organization to update
4. Check for transaction lock conflicts

---

## Monitoring

### Health Checks

```typescript
// health.controller.ts
@Get('/health/chatwoot')
async checkChatwootHealth() {
  try {
    await this.chatweetApi.getConversation(0, 'test');
  } catch (error) {
    throw new ServiceUnavailableException('Chatwoot API unavailable');
  }
  return { status: 'ok' };
}

@Get('/health/queue')
async checkQueueHealth() {
  const counts = await this.aiQueue.getJobCounts();
  if (counts.failed > 100) {
    throw new ServiceUnavailableException('Too many failed queue jobs');
  }
  return { status: 'ok', counts };
}
```

### Metrics to Monitor

- Webhook response time (target <100ms)
- Queue job success rate (target >99%)
- Average AI processing time (target <3s)
- Message storage latency (target <10ms)
- Failed job count (target 0)
- Redis memory usage
- Database connection pool health

---

**Document Version:** 1.0.0
**Last Updated:** 2026-05-12
**Next Phase:** Zalo OA Integration (Phase 03)
