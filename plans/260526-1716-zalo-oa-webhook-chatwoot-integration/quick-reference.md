# Zalo OA + Chatwoot Integration - Quick Reference

**For developers:** Copy-paste ready code snippets for integration.

---

## 1. WEBHOOK SIGNATURE VERIFICATION

### Node.js/TypeScript

```typescript
import crypto from 'crypto';

function verifyZaloWebhook(
  rawBodyBuffer: Buffer,
  signatureHeader: string,
  appId: string,
  timestamp: string,
  oaSecretKey: string
): boolean {
  // Create base string in exact order
  const baseString = appId + rawBodyBuffer.toString() + timestamp + oaSecretKey;

  // Compute SHA256
  const expectedMac = crypto
    .createHash('sha256')
    .update(baseString)
    .digest('hex');

  // Safe comparison to prevent timing attacks
  try {
    return crypto.timingSafeEqual(
      Buffer.from(signatureHeader),
      Buffer.from(expectedMac)
    );
  } catch {
    return false;
  }
}
```

### Express Middleware

```typescript
import express from 'express';

// CRITICAL: Use express.raw() to capture raw body
app.use('/webhook/zalo', express.raw({ type: 'application/json' }));

app.post('/webhook/zalo', (req, res) => {
  const signature = req.headers['x-zevent-signature'];
  const payload = JSON.parse(req.body.toString());

  if (!verifyZaloWebhook(
    req.body,
    signature as string,
    payload.app_id,
    payload.timestamp,
    process.env.ZALO_OA_SECRET_KEY!
  )) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  // Process webhook asynchronously
  webhookQueue.add(payload).catch(console.error);

  // Return immediately (200)
  res.json({ status: 'ok' });
});
```

### NestJS Middleware

```typescript
import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

@Injectable()
export class ZaloSignatureMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    let rawBody = Buffer.alloc(0);

    req.on('data', (chunk) => {
      rawBody = Buffer.concat([rawBody, chunk]);
    });

    req.on('end', () => {
      try {
        const payload = JSON.parse(rawBody.toString());
        const signature = req.headers['x-zevent-signature'];

        const verified = crypto.timingSafeEqual(
          Buffer.from(signature as string),
          Buffer.from(
            crypto
              .createHash('sha256')
              .update(
                payload.app_id +
                  rawBody.toString() +
                  payload.timestamp +
                  process.env.ZALO_OA_SECRET_KEY!
              )
              .digest('hex')
          )
        );

        if (!verified) {
          return res.status(401).json({ error: 'Invalid signature' });
        }

        req.body = payload;
        next();
      } catch (error) {
        res.status(400).json({ error: 'Bad request' });
      }
    });
  }
}
```

---

## 2. TOKEN MANAGEMENT

### Get Initial Token (OAuth Flow)

```bash
# Step 1: User authorizes
https://oauth.zaloapp.com/v4/permission?app_id=YOUR_APP_ID&redirect_uri=https://your-backend.com/oauth/callback

# Step 2: Exchange auth code
curl -X POST https://oauth.zaloapp.com/v4/oa/access_token \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "app_id=YOUR_APP_ID" \
  -d "code=AUTH_CODE" \
  -d "grant_type=authorization_code" \
  -d "secret_key=YOUR_APP_SECRET"
```

### Refresh Token Every 23 Hours

```typescript
class TokenManager {
  constructor(
    private readonly appId: string,
    private readonly appSecret: string,
    private readonly db: Database,
    private readonly logger: Logger,
  ) {
    this.startAutoRefresh();
  }

  private startAutoRefresh() {
    // Every 23 hours
    setInterval(() => this.refreshTokens(), 23 * 60 * 60 * 1000);
  }

  async refreshTokens() {
    this.logger.log('Starting token refresh...');

    try {
      const tokens = await this.db.query(
        'SELECT organization_id, refresh_token FROM zalo_tokens WHERE expires_at < NOW() + INTERVAL 2 HOUR'
      );

      for (const token of tokens) {
        try {
          const response = await fetch(
            'https://oauth.zaloapp.com/v4/oa/access_token',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                app_id: this.appId,
                refresh_token: token.refresh_token,
                grant_type: 'refresh_token',
                secret_key: this.appSecret,
              }).toString(),
            }
          );

          const data = await response.json();

          if (data.access_token) {
            // CRITICAL: Save new refresh token immediately
            await this.db.query(
              'UPDATE zalo_tokens SET access_token = $1, refresh_token = $2, expires_at = NOW() + INTERVAL 25 HOUR WHERE organization_id = $3',
              [data.access_token, data.refresh_token, token.organization_id]
            );

            this.logger.log(
              `Token refreshed for org ${token.organization_id}`
            );
          }
        } catch (error) {
          this.logger.error(`Token refresh failed:`, error);
          // Send alert to admin
        }
      }
    } catch (error) {
      this.logger.error('Token refresh job failed:', error);
    }
  }

  async getAccessToken(orgId: string): Promise<string> {
    const result = await this.db.query(
      'SELECT access_token, expires_at FROM zalo_tokens WHERE organization_id = $1',
      [orgId]
    );

    if (!result.rows[0]) {
      throw new Error(`No token found for org ${orgId}`);
    }

    const { access_token, expires_at } = result.rows[0];

    // If token expires in < 1 hour, refresh now
    if (new Date(expires_at).getTime() - Date.now() < 60 * 60 * 1000) {
      await this.refreshTokenForOrg(orgId);
      return this.getAccessToken(orgId); // Recursive call to get new token
    }

    return access_token;
  }

  private async refreshTokenForOrg(orgId: string) {
    const tokens = await this.db.query(
      'SELECT refresh_token FROM zalo_tokens WHERE organization_id = $1',
      [orgId]
    );

    if (!tokens.rows[0]) return;

    const response = await fetch(
      'https://oauth.zaloapp.com/v4/oa/access_token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          app_id: this.appId,
          refresh_token: tokens.rows[0].refresh_token,
          grant_type: 'refresh_token',
          secret_key: this.appSecret,
        }).toString(),
      }
    );

    const data = await response.json();
    await this.db.query(
      'UPDATE zalo_tokens SET access_token = $1, refresh_token = $2, expires_at = NOW() + INTERVAL 25 HOUR WHERE organization_id = $3',
      [data.access_token, data.refresh_token, orgId]
    );
  }
}
```

---

## 3. SEND MESSAGE TO ZALO USER

```typescript
async sendMessageToZaloUser(
  userId: string,
  message: string,
  accessToken: string
): Promise<string> {
  const response = await fetch(
    'https://openapi.zalo.me/v3.0/oa/message/cs',
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { user_id: userId },
        message: { text: message },
      }),
    }
  );

  if (!response.ok) {
    if (response.status === 429) {
      // Rate limited - exponential backoff
      await delay(Math.random() * 5000); // Random 0-5 sec
      return this.sendMessageToZaloUser(userId, message, accessToken);
    }

    const error = await response.json();
    throw new Error(
      `Zalo API error: ${error.error} - ${error.message}`
    );
  }

  const data = await response.json();
  return data.data.message_id;
}
```

---

## 4. CREATE CHATWOOT CONTACT & CONVERSATION

```typescript
async createChatwootContact(
  zaloUserId: string,
  accessToken: string
): Promise<{
  contactId: number;
  conversationId: number;
  sourceId: string;
}> {
  // Step 1: Create contact
  const contactResponse = await fetch(
    `${process.env.CHATWOOT_API_URL}/api/v1/accounts/${process.env.CHATWOOT_ACCOUNT_ID}/contacts`,
    {
      method: 'POST',
      headers: {
        'api_access_token': accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inbox_id: parseInt(process.env.CHATWOOT_INBOX_ID!),
        email: `zalo-${zaloUserId}@zalo.local`,
        name: 'Zalo User',
        custom_attributes: {
          zalo_user_id: zaloUserId,
          source: 'zalo_oa',
        },
      }),
    }
  );

  const contactData = await contactResponse.json();
  const contact = contactData.payload.contact;
  const sourceId = contact.contact_inboxes[0].source_id;

  // Step 2: Create conversation
  const convResponse = await fetch(
    `${process.env.CHATWOOT_API_URL}/api/v1/accounts/${process.env.CHATWOOT_ACCOUNT_ID}/conversations`,
    {
      method: 'POST',
      headers: {
        'api_access_token': accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source_id: sourceId,
        inbox_id: parseInt(process.env.CHATWOOT_INBOX_ID!),
        contact_identifier: sourceId,
      }),
    }
  );

  const convData = await convResponse.json();
  const conversation = convData.payload.conversation;

  return {
    contactId: contact.id,
    conversationId: conversation.id,
    sourceId,
  };
}
```

---

## 5. SEND MESSAGE TO CHATWOOT

```typescript
async sendMessageToChatwoot(
  conversationId: number,
  content: string,
  accessToken: string
): Promise<any> {
  const response = await fetch(
    `${process.env.CHATWOOT_API_URL}/api/v1/accounts/${process.env.CHATWOOT_ACCOUNT_ID}/conversations/${conversationId}/messages`,
    {
      method: 'POST',
      headers: {
        'api_access_token': accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        content,
        message_type: 'incoming',
        private: false,
        content_type: 'text',
      }),
    }
  );

  if (!response.ok) {
    throw new Error(
      `Chatwoot API error: ${response.status} ${response.statusText}`
    );
  }

  return response.json();
}
```

---

## 6. CHATWOOT WEBHOOK VERIFICATION

```typescript
import crypto from 'crypto';

function verifyChatwootWebhook(
  rawBody: Buffer,
  signature: string,
  webhookSecret: string
): boolean {
  const hmac = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(hmac)
    );
  } catch {
    return false;
  }
}

// Express handler
app.use(
  '/webhook/chatwoot',
  express.raw({ type: 'application/json' })
);

app.post('/webhook/chatwoot', (req, res) => {
  const signature = req.headers['x-chatwoot-webhook-signature'];

  if (
    !verifyChatwootWebhook(
      req.body,
      signature as string,
      process.env.CHATWOOT_WEBHOOK_SECRET!
    )
  ) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  const event = JSON.parse(req.body.toString());

  if (event.data.message_type === 'outgoing') {
    // Send to Zalo user
    sendToZaloUser(event.data).catch(console.error);
  }

  res.json({ status: 'ok' });
});
```

---

## 7. DATABASE SCHEMA (Prisma)

```prisma
model ZaloContact {
  id                      Int       @id @default(autoincrement())
  organizationId          String    @db.Uuid
  zaloUserId              String    @unique
  chatwootContactId       Int?
  chatwootConversationId  Int?
  lastMessageId           String?
  lastZaloMessageId       String?
  zaloUserProfile         Json?
  createdAt               DateTime  @default(now())
  updatedAt               DateTime  @updatedAt

  @@index([organizationId])
  @@index([zaloUserId])
}

model ZaloToken {
  id               Int       @id @default(autoincrement())
  organizationId   String    @unique @db.Uuid
  accessToken      String    @db.Text
  refreshToken     String    @db.Text
  expiresAt        DateTime
  lastRefreshedAt  DateTime?
  createdAt        DateTime  @default(now())
  updatedAt        DateTime  @updatedAt

  @@index([organizationId])
}

model ZaloWebhookLog {
  id                 Int       @id @default(autoincrement())
  organizationId     String    @db.Uuid
  eventName          String
  zaloUserId         String
  payload            Json
  signatureVerified  Boolean
  processed          Boolean   @default(false)
  processingError    String?
  createdAt          DateTime  @default(now())

  @@index([organizationId, zaloUserId])
  @@index([createdAt])
}
```

---

## 8. ERROR HANDLING WITH EXPONENTIAL BACKOFF

```typescript
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  baseDelay = 1000
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt === maxRetries) throw error;

      // Exponential backoff: delay * 2^attempt + random jitter
      const delay = baseDelay * Math.pow(2, attempt) + Math.random() * 1000;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw new Error('Retry failed');
}

// Usage
await retryWithBackoff(() => sendMessageToZaloUser(userId, message, token));
```

---

## 9. ENVIRONMENT VARIABLES

```bash
# .env
ZALO_APP_ID=your_app_id
ZALO_APP_SECRET=your_app_secret
ZALO_OA_SECRET_KEY=your_oa_secret_key

CHATWOOT_API_URL=https://your-chatwoot.com
CHATWOOT_API_TOKEN=your_api_token
CHATWOOT_ACCOUNT_ID=your_account_id
CHATWOOT_INBOX_ID=your_inbox_id
CHATWOOT_WEBHOOK_SECRET=your_webhook_secret

DATABASE_URL=postgresql://user:password@localhost:5432/chatbot_dev
```

---

## 10. LOGGING & METRICS

```typescript
class ZaloMetrics {
  private prometheus: any;

  constructor() {
    this.prometheus = require('prom-client');
  }

  // Counters
  webhooksReceived = new this.prometheus.Counter({
    name: 'zalo_webhooks_received_total',
    help: 'Total Zalo webhooks received',
    labelNames: ['event_type'],
  });

  signatureFailures = new this.prometheus.Counter({
    name: 'zalo_signature_failures_total',
    help: 'Total signature verification failures',
  });

  tokenRefreshes = new this.prometheus.Counter({
    name: 'zalo_token_refreshes_total',
    help: 'Total token refresh attempts',
    labelNames: ['status'],
  });

  // Histograms
  webhookLatency = new this.prometheus.Histogram({
    name: 'zalo_webhook_latency_ms',
    help: 'Webhook processing latency',
    buckets: [50, 100, 250, 500, 1000],
  });

  // Usage
  recordWebhook(eventType: string) {
    this.webhooksReceived.labels(eventType).inc();
  }

  recordSignatureFailure() {
    this.signatureFailures.inc();
  }

  recordTokenRefresh(status: 'success' | 'failure') {
    this.tokenRefreshes.labels(status).inc();
  }

  recordWebhookLatency(ms: number) {
    this.webhookLatency.observe(ms);
  }
}
```

---

## API ENDPOINT REFERENCE

| Endpoint | Method | Auth | Purpose |
|----------|--------|------|---------|
| `https://oauth.zaloapp.com/v4/oa/access_token` | POST | secret_key | Get/refresh tokens |
| `https://openapi.zalo.me/v3.0/oa/message/cs` | POST | Bearer token | Send message |
| `https://openapi.zalo.me/v3.0/oa/info` | GET | Bearer token | Get OA info |
| `https://openapi.zalo.me/v3.0/oa/followers` | GET | Bearer token | List followers |
| `https://openapi.zalo.me/v3.0/oa/user/{id}` | GET | Bearer token | Get user info |

---

## TESTING WEBHOOK LOCALLY

```bash
# Test with curl
curl -X POST http://localhost:3000/webhook/zalo \
  -H "Content-Type: application/json" \
  -H "X-ZEvent-Signature: YOUR_SIGNATURE" \
  -d '{
    "event_name": "user_send_message",
    "timestamp": "'$(date +%s%N | cut -b1-13)'",
    "app_id": "YOUR_APP_ID",
    "oa_id": "YOUR_OA_ID",
    "user_id": "test_user_123",
    "message_id": "msg_123",
    "message": {
      "text": "Test message"
    }
  }'
```

To generate valid signature:
```javascript
const crypto = require('crypto');
const appId = 'YOUR_APP_ID';
const payload = '{"event_name":"..."}';
const timestamp = Date.now().toString();
const secret = 'YOUR_OA_SECRET_KEY';

const mac = crypto
  .createHash('sha256')
  .update(appId + payload + timestamp + secret)
  .digest('hex');

console.log('X-ZEvent-Signature: ' + mac);
```

---

**Last Updated:** 2026-05-26
**Status:** Ready for implementation
