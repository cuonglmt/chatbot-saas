# Zalo OA → Chatwoot Integration - Implementation Plan

**Date Created:** 2026-05-26
**Target:** Full production-ready integration
**Codebase:** `/Users/thuclesy/chatbot-saas`

---

## EXECUTIVE SUMMARY

This plan defines the implementation of a Zalo Official Account (OA) webhook integration with Chatwoot, allowing bidirectional message sync between Zalo users and Chatwoot agents.

**Key Deliverables:**
1. Zalo webhook endpoint with signature verification
2. Token management system (OAuth 2.0, 25-hour refresh cycle)
3. Chatwoot contact/conversation creation
4. Bidirectional message sync (Zalo ↔ Chatwoot)
5. Error handling, rate limiting, monitoring

---

## ARCHITECTURE OVERVIEW

```
┌─────────────────────────────────────────────────────────────┐
│                      Zalo OA System                           │
├─────────────────────────────────────────────────────────────┤
│  User Message → Webhook POST /api/v1/zalo/webhook           │
│  with X-ZEvent-Signature verification                        │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ↓
┌─────────────────────────────────────────────────────────────┐
│              Your Backend (NestJS)                            │
├─────────────────────────────────────────────────────────────┤
│  Module: ZaloOAModule                                        │
│  - ZaloOAService (token management, API calls)              │
│  - ZaloOAController (webhook handler)                        │
│  - ZaloWebhookProcessor (async processor)                    │
│  - ZaloTokenManager (cron refresh)                           │
└──────────────────────┬──────────────────────────────────────┘
                       │
        ┌──────────────┼──────────────┐
        ↓              ↓              ↓
   ┌────────┐   ┌──────────┐  ┌──────────┐
   │ Verify │   │Create/   │  │  Store   │
   │Signature│   │Fetch     │  │  Tokens  │
   │        │   │Contact   │  │  &       │
   │        │   │          │  │  Mapping │
   └────────┘   └──────────┘  └──────────┘
                       │
                       ↓
┌─────────────────────────────────────────────────────────────┐
│              Chatwoot API (Channel::Api)                      │
├─────────────────────────────────────────────────────────────┤
│  POST /api/v1/accounts/{id}/contacts                         │
│  POST /api/v1/accounts/{id}/conversations                    │
│  POST /api/v1/accounts/{id}/conversations/{id}/messages      │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ↓
            ┌──────────────────────┐
            │   Chatwoot Agent UI  │
            │  (Sees & responds)   │
            └──────────────────────┘
                       │
        (Webhook callback on agent reply)
                       │
                       ↓
┌─────────────────────────────────────────────────────────────┐
│          Chatwoot Webhook Handler                            │
│  (agent_message_created event)                              │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ↓
        ┌──────────────────────────┐
        │  Send via Zalo OA API    │
        │  POST /v3.0/oa/message/cs│
        └──────────────────────────┘
                       │
                       ↓
            ┌──────────────────────┐
            │   Zalo User Receives │
            │   Agent Response     │
            └──────────────────────┘
```

---

## PHASE 1: DATABASE & DATA MODELS

### Files to Create/Modify

**Create:** `apps/api/src/integrations/zalo/entities/zalo-contact.entity.ts`
```typescript
@Entity('zalo_contacts')
export class ZaloContact {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'varchar', unique: true })
  zaloUserId: string;

  @Column({ type: 'integer', nullable: true })
  chatwootContactId: number;

  @Column({ type: 'integer', nullable: true })
  chatwootConversationId: number;

  @Column({ type: 'varchar', nullable: true })
  lastMessageId: string;

  @Column({ type: 'varchar', nullable: true })
  lastZaloMessageId: string;

  @Column({ type: 'jsonb', nullable: true })
  zaloUserProfile: any;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

**Create:** `apps/api/src/integrations/zalo/entities/zalo-token.entity.ts`
```typescript
@Entity('zalo_tokens')
export class ZaloToken {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  accessToken: string;

  @Column({ type: 'text' })
  refreshToken: string;

  @Column({ type: 'timestamp' })
  expiresAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  lastRefreshedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

**Create:** `apps/api/src/integrations/zalo/entities/zalo-webhook-log.entity.ts`
```typescript
@Entity('zalo_webhook_logs')
export class ZaloWebhookLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'varchar' })
  eventName: string;

  @Column({ type: 'varchar' })
  zaloUserId: string;

  @Column({ type: 'jsonb' })
  payload: any;

  @Column({ type: 'boolean' })
  signatureVerified: boolean;

  @Column({ type: 'boolean', default: false })
  processed: boolean;

  @Column({ type: 'varchar', nullable: true })
  processingError: string;

  @CreateDateColumn()
  createdAt: Date;
}
```

### TODO
- [ ] Generate Prisma migrations for Zalo tables
- [ ] Update Prisma schema with new models
- [ ] Run `npx prisma migrate dev --name add_zalo_tables`

---

## PHASE 2: ZALO OA SERVICE LAYER

### Files to Create

**Create:** `apps/api/src/integrations/zalo/services/zalo-token-manager.service.ts`

Core responsibilities:
- Load/store tokens from database
- Refresh tokens every 23 hours (cron job)
- Retry logic on 401 errors
- Token expiry validation

**Create:** `apps/api/src/integrations/zalo/services/zalo-api.service.ts`

Core responsibilities:
- Send messages via Zalo OA API (`/v3.0/oa/message/cs`)
- Get user profile info
- Add/remove user tags
- Handle rate limits (429 errors)
- Retry with exponential backoff

**Create:** `apps/api/src/integrations/zalo/services/zalo-webhook-processor.service.ts`

Core responsibilities:
- Verify X-ZEvent-Signature
- Extract message data
- Deduplicate messages (via message_id)
- Create/fetch Chatwoot contact
- Push message to Chatwoot
- Update last message tracking

### TODO
- [ ] Implement ZaloTokenManager with auto-refresh cron
- [ ] Implement ZaloApiService with rate limit handling
- [ ] Implement ZaloWebhookProcessor with idempotency
- [ ] Add unit tests for all 3 services
- [ ] Test token refresh with expired token

---

## PHASE 3: WEBHOOK HANDLER & CONTROLLER

### Files to Create

**Create:** `apps/api/src/integrations/zalo/controllers/zalo-webhook.controller.ts`

Endpoints:
- `POST /api/v1/zalo/webhook` - Receive Zalo webhooks
- `GET /api/v1/zalo/status` - Health check
- `POST /api/v1/zalo/test-webhook` - Manual webhook test

**Create:** `apps/api/src/integrations/zalo/middlewares/zalo-signature.middleware.ts`

- Capture raw request body
- Verify X-ZEvent-Signature header
- Extract timestamp, app_id for verification
- Return 401 on signature mismatch

### Key Implementation Details

```typescript
// Middleware: Capture raw body for signature verification
app.use('/api/v1/zalo/webhook', express.raw({ type: 'application/json' }));

// In controller
@Post('webhook')
async handleWebhook(
  @Req() request: any,
  @Headers('x-zevent-signature') signature: string,
) {
  const rawBody = request.body;
  const data = JSON.parse(rawBody.toString());

  // Verify signature
  if (!this.verifySignature(rawBody, signature, data.app_id, data.timestamp)) {
    throw new UnauthorizedException('Invalid signature');
  }

  // Queue for async processing
  await this.webhookQueue.add({ data, rawBody });

  return { status: 'ok' };
}
```

### TODO
- [ ] Implement ZaloWebhookController
- [ ] Implement signature verification middleware
- [ ] Handle webhook errors gracefully (return 200 immediately)
- [ ] Add request size limits (1MB max)
- [ ] Test signature verification with real webhook

---

## PHASE 4: CHATWOOT INTEGRATION SERVICE

### Files to Create

**Create:** `apps/api/src/integrations/zalo/services/chatwoot-bridge.service.ts`

Core responsibilities:
- Create Chatwoot contact from Zalo user
- Create conversation in Chatwoot
- Send message to conversation
- Parse webhook callback from Chatwoot
- Verify Chatwoot webhook signature

```typescript
async createOrFetchContact(zaloUserId: string, orgId: string) {
  // Check if contact already exists
  const existing = await this.zaloContactRepo.findOne({ zaloUserId, organizationId: orgId });
  if (existing?.chatwootContactId) return existing;

  // Create new contact in Chatwoot
  const response = await this.chatwootApi.post(`/accounts/${account_id}/contacts`, {
    inbox_id: INBOX_ID,
    email: `zalo-${zaloUserId}@zalo.local`,
    name: 'Zalo User',
    phone_number: '', // Can fetch from Zalo API if requested
    custom_attributes: {
      zalo_user_id: zaloUserId,
      source: 'zalo_oa'
    }
  });

  // Save mapping
  const contact = response.data.payload.contact;
  return this.zaloContactRepo.save({
    zaloUserId,
    organizationId: orgId,
    chatwootContactId: contact.id,
  });
}

async createConversation(zaloUserId: string, chatwootContactId: number) {
  const response = await this.chatwootApi.post(`/accounts/${account_id}/conversations`, {
    source_id: zaloUserId,
    inbox_id: INBOX_ID,
    contact_identifier: zaloUserId
  });

  return response.data.payload.conversation;
}

async sendIncomingMessage(conversationId: number, content: string) {
  return this.chatwootApi.post(
    `/accounts/${account_id}/conversations/${conversationId}/messages`,
    {
      content,
      message_type: 'incoming',
      private: false,
      content_type: 'text'
    }
  );
}
```

### TODO
- [ ] Implement ChatwootBridgeService
- [ ] Implement contact/conversation creation
- [ ] Handle Chatwoot API errors (401, 404, 429)
- [ ] Add retry logic for Chatwoot API calls
- [ ] Test contact creation end-to-end

---

## PHASE 5: CHATWOOT WEBHOOK HANDLER

### Files to Create

**Create:** `apps/api/src/integrations/zalo/controllers/chatwoot-callback.controller.ts`

Endpoint:
- `POST /api/v1/zalo/chatwoot-callback` - Receive agent replies from Chatwoot

```typescript
@Post('chatwoot-callback')
async handleChatwootCallback(
  @Req() request: any,
  @Headers('x-chatwoot-webhook-signature') signature: string,
) {
  const rawBody = request.body;

  // Verify signature
  if (!this.verifyChatwootSignature(rawBody, signature)) {
    throw new UnauthorizedException('Invalid Chatwoot signature');
  }

  const event = JSON.parse(rawBody.toString());

  if (event.data.message_type === 'outgoing') {
    // This is agent reply, send to Zalo user
    await this.sendToZaloUser(event.data);
  }

  return { status: 'ok' };
}

private async sendToZaloUser(messageData: any) {
  // Extract zalo_user_id from conversation custom attributes
  const { conversation_id, content } = messageData;

  const contact = await this.zaloContactRepo.findOne({
    chatwootConversationId: conversation_id
  });

  if (!contact?.zaloUserId) {
    throw new NotFoundException('Zalo user mapping not found');
  }

  // Send via Zalo OA API
  return this.zaloApiService.sendMessage(contact.zaloUserId, content);
}
```

### TODO
- [ ] Implement ChatwootCallbackController
- [ ] Implement Chatwoot signature verification
- [ ] Handle agent message extraction
- [ ] Send message back to Zalo user
- [ ] Log message delivery status

---

## PHASE 6: TOKEN MANAGEMENT & CRON JOBS

### Files to Create

**Create:** `apps/api/src/integrations/zalo/scheduler/zalo-token-refresh.scheduler.ts`

```typescript
@Injectable()
export class ZaloTokenRefreshScheduler {
  constructor(
    private tokenManager: ZaloTokenManagerService,
    private logger: Logger,
  ) {}

  @Cron(CronExpression.EVERY_23_HOURS)
  async refreshTokens() {
    this.logger.log('Starting Zalo token refresh...');

    try {
      const organizations = await this.getOrganizationsWithZaloIntegration();

      for (const org of organizations) {
        try {
          await this.tokenManager.refreshToken(org.id);
        } catch (error) {
          this.logger.error(`Token refresh failed for org ${org.id}`, error);
          // Alert admin
        }
      }
    } catch (error) {
      this.logger.error('Token refresh scheduler error', error);
    }
  }
}
```

### TODO
- [ ] Implement ZaloTokenRefreshScheduler
- [ ] Add cron job configuration
- [ ] Implement token storage (encrypted at rest)
- [ ] Add exponential backoff for refresh retries
- [ ] Log all token operations for audit

---

## PHASE 7: ERROR HANDLING & MONITORING

### Implement Error Handling

**Files to Update:** `apps/api/src/integrations/zalo/filters/zalo-exception.filter.ts`

Handle:
- 401 (Unauthorized) - Auto-refresh token
- 429 (Rate limited) - Exponential backoff
- 400 (Invalid message) - Log and skip
- 5xx (Server error) - Retry with jitter

### Implement Monitoring

**Files to Create:** `apps/api/src/integrations/zalo/services/zalo-metrics.service.ts`

Track:
- Webhook received count
- Signature verification failures
- Message delivery success rate
- Token refresh success/failure
- Chatwoot API latency
- Rate limit hits

### TODO
- [ ] Implement global exception filter
- [ ] Add Prometheus metrics
- [ ] Set up alerts (Slack/email on critical failures)
- [ ] Add structured logging

---

## PHASE 8: MODULE SETUP

### Files to Create

**Create:** `apps/api/src/integrations/zalo/zalo.module.ts`

```typescript
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ZaloContact,
      ZaloToken,
      ZaloWebhookLog,
    ]),
    HttpModule,
  ],
  controllers: [
    ZaloWebhookController,
    ChatwootCallbackController,
  ],
  providers: [
    ZaloTokenManagerService,
    ZaloApiService,
    ZaloWebhookProcessor,
    ChatwootBridgeService,
    ZaloTokenRefreshScheduler,
    ZaloMetricsService,
  ],
  exports: [ZaloApiService, ZaloTokenManagerService],
})
export class ZaloModule {}
```

**Update:** `apps/api/src/integrations/integrations.module.ts`

Add ZaloModule to imports.

### TODO
- [ ] Create ZaloModule
- [ ] Register in IntegrationsModule
- [ ] Update app.module.ts imports
- [ ] Verify module bootstraps correctly

---

## PHASE 9: TESTING

### Unit Tests

**Create:** `apps/api/src/integrations/zalo/services/zalo-token-manager.service.spec.ts`
- Test token refresh
- Test token expiry detection
- Test storage/retrieval

**Create:** `apps/api/src/integrations/zalo/services/zalo-api.service.spec.ts`
- Test message sending
- Test rate limit handling
- Test error responses

**Create:** `apps/api/src/integrations/zalo/services/zalo-webhook-processor.service.spec.ts`
- Test signature verification (valid & invalid)
- Test message deduplication
- Test Chatwoot integration calls

### Integration Tests

**Create:** `apps/api/test/zalo-integration.e2e-spec.ts`

Test full flow:
1. Zalo webhook arrives
2. Signature verified
3. Contact created in Chatwoot
4. Conversation created
5. Message sent to Chatwoot
6. Agent replies
7. Message sent back to Zalo user

### TODO
- [ ] Write unit tests (>80% coverage)
- [ ] Write integration tests
- [ ] Test with real Zalo OA account (staging)
- [ ] Load test rate limit handling
- [ ] Manual QA with real conversations

---

## PHASE 10: DOCUMENTATION & DEPLOYMENT

### Files to Create

**Create:** `docs/integrations/zalo-oa-integration.md`
- Setup instructions
- Configuration guide
- API reference
- Troubleshooting

**Update:** `docs/system-architecture.md`
- Add Zalo integration architecture

**Update:** `docs/project-changelog.md`
- Document Zalo OA integration release

### Environment Variables (Add to .env.example)

```env
# Zalo OA Integration
ZALO_APP_ID=<your_app_id>
ZALO_APP_SECRET=<your_app_secret>
ZALO_OA_SECRET_KEY=<your_oa_secret_key>
ZALO_CALLBACK_URL=https://your-backend.com/api/v1/zalo/webhook

# Chatwoot Integration
CHATWOOT_API_URL=https://your-chatwoot.com
CHATWOOT_API_TOKEN=<your_api_token>
CHATWOOT_ACCOUNT_ID=<account_id>
CHATWOOT_INBOX_ID=<inbox_id_for_zalo>
CHATWOOT_WEBHOOK_SECRET=<webhook_secret>

# Database
DATABASE_URL=postgresql://...
```

### TODO
- [ ] Write Zalo integration docs
- [ ] Create setup guide
- [ ] Update system architecture
- [ ] Add environment variables
- [ ] Create deployment checklist

---

## IMPLEMENTATION TIMELINE

| Phase | Duration | Start Date | Status |
|-------|----------|------------|--------|
| Phase 1: Database Models | 1 day | TBD | Pending |
| Phase 2: Zalo Services | 2 days | TBD | Pending |
| Phase 3: Webhook Handler | 1 day | TBD | Pending |
| Phase 4: Chatwoot Bridge | 2 days | TBD | Pending |
| Phase 5: Chatwoot Callback | 1 day | TBD | Pending |
| Phase 6: Token Management | 1 day | TBD | Pending |
| Phase 7: Error Handling | 1 day | TBD | Pending |
| Phase 8: Module Setup | 0.5 day | TBD | Pending |
| Phase 9: Testing | 2 days | TBD | Pending |
| Phase 10: Documentation | 1 day | TBD | Pending |
| **TOTAL** | **~12.5 days** | | |

---

## CRITICAL IMPLEMENTATION NOTES

### Security
1. **Signature Verification MUST use raw body**, not parsed JSON
2. **Never log tokens** - Only log token refresh events
3. **Encrypt tokens at rest** - Use database column encryption
4. **HTTPS only** - All webhook URLs must be HTTPS
5. **Rate limit webhook endpoint** - Prevent DoS attacks

### Reliability
1. **Process webhooks asynchronously** - Return 200 immediately
2. **Implement idempotency** - Check message_id before creating
3. **Use exponential backoff** - For rate limit retries
4. **Store mapping** - Between Zalo user_id and Chatwoot contact_id
5. **Log everything** - Webhook received, processed, errors

### Performance
1. **Token refresh cron** - Every 23 hours, not on every API call
2. **Batch Chatwoot API calls** - Avoid N+1 queries
3. **Cache user profiles** - In ZaloContact entity
4. **Connection pooling** - For HTTP client (httpclient library)

### Monitoring
1. **Alert on token refresh failure** - Escalate to admin
2. **Track webhook delivery latency** - p95 < 500ms target
3. **Monitor rate limit hits** - Alert if > 10 hits/hour
4. **Log signature verification failures** - Possible attack attempt

---

## ROLLOUT STRATEGY

1. **Dev/Staging**: Full integration test with real Zalo OA
2. **Soft Launch**: Internal beta with limited organizations
3. **Monitor**: 24-7 monitoring for errors, rate limits, latency
4. **Production**: Full rollout after 1 week of stable staging
5. **Documentation**: Customer-facing guides after production release

---

## SUCCESS CRITERIA

- [ ] Webhook signature verification works
- [ ] Messages flow Zalo → Chatwoot → Agent
- [ ] Agent replies flow back to Zalo user
- [ ] Token refresh automated (no manual intervention)
- [ ] Rate limits handled gracefully
- [ ] Duplicate messages prevented
- [ ] >80% test coverage
- [ ] Zero critical security issues
- [ ] Webhook latency < 500ms (p95)
- [ ] 99.5% uptime on webhook handler

---

## TECH STACK

| Component | Technology | Version |
|-----------|-----------|---------|
| Backend | NestJS | 10.x |
| Database | PostgreSQL | 14+ |
| HTTP Client | axios | 1.x |
| Job Queue | Bull | 4.x |
| ORM | TypeORM | 0.3.x |
| Testing | Jest | 29.x |
| Monitoring | Prometheus | (optional) |

---

## NEXT STEPS

1. Review this plan with team
2. Set start date for Phase 1
3. Assign developers to each phase
4. Set up staging Zalo OA account for testing
5. Configure Chatwoot API channel
6. Begin Phase 1 implementation

---

**Plan Owner:** Research Agent
**Last Updated:** 2026-05-26
**Review Date:** TBD
