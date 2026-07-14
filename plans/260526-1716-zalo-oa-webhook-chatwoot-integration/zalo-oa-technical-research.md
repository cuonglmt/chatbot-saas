# Zalo OA Webhook & Chatwoot Integration - Technical Research Report

**Date:** 2026-05-26
**Research Focus:** Production-ready Zalo OA API v3.0+ webhook integration with Chatwoot Channel::Api
**Status:** COMPLETE

---

## 1. WEBHOOK EVENT FORMAT (User Sends Text Message)

### Webhook Payload Structure

When a user sends a text message to your Zalo OA, the webhook sends a POST request with this structure:

```json
{
  "event_name": "user_send_message",
  "timestamp": "1602560967477",
  "oa_id": "2074138120372622547",
  "app_id": "2074138120372622546",
  "user_id": "ZALO_USER_ID_HERE",
  "message_id": "7e4c33cfc20b05575c18",
  "message": {
    "text": "User message content here"
  }
}
```

### Webhook Event Types

- `user_send_message` - User sends text message to OA
- `user_feedback` - User submits feedback form (includes: note, rate, feedbacks array, tracking_id)
- `user_send_message_anonymous` - Anonymous user message to OA
- `official_account_send_message` - OA sends message to user (webhook confirmation)

### Key Fields Explanation

| Field | Type | Description | Notes |
|-------|------|-------------|-------|
| `event_name` | string | Type of webhook event | Always present |
| `timestamp` | string | Unix timestamp (milliseconds) | Use for rate-limit detection |
| `app_id` | string | Your app ID | For multi-app scenarios |
| `oa_id` | string | Your OA ID | Identifies which OA received message |
| `user_id` | string | Zalo user ID | Primary key for conversation |
| `message_id` | string | Unique message ID in Zalo | For deduplication |
| `message.text` | string | Message content | Only in text message events |

---

## 2. WEBHOOK VERIFICATION (Security)

### Signature Header

```
X-ZEvent-Signature: mac=<sha256_hash>
```

### Verification Algorithm

**CRITICAL:** Use raw JSON body string, NOT parsed/pretty-printed JSON.

```javascript
// Node.js/JavaScript Example
const crypto = require('crypto');

function verifyZaloWebhook(rawBody, signature, appId, timestamp, oaSecretKey) {
  // Step 1: Create base string in EXACT order
  const baseString = appId + rawBody + timestamp + oaSecretKey;

  // Step 2: Compute SHA256 hash
  const expectedMac = crypto
    .createHash('sha256')
    .update(baseString)
    .digest('hex');

  // Step 3: Compare (constant-time to prevent timing attacks)
  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedMac)
  );
}

// Usage in Express middleware
app.use(express.raw({ type: 'application/json' }));
app.post('/webhook/zalo', (req, res) => {
  const signature = req.headers['x-zevent-signature'];
  const timestamp = req.body.timestamp;
  const appId = req.body.app_id;

  if (!verifyZaloWebhook(req.body, signature, appId, timestamp, OA_SECRET_KEY)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  // Process webhook
  res.json({ status: 'ok' });
});
```

### PHP Example

```php
$signature = $_SERVER['HTTP_X_ZEVENT_SIGNATURE'];
$json = file_get_contents('php://input');
$data = json_decode($json, true);

$mac = hash('sha256', $data['app_id'] . $json . $data['timestamp'] . OA_SECRET_KEY);

if (strcmp($mac, $signature) !== 0) {
  http_response_code(401);
  exit;
}
```

### Important Security Notes

1. **Always use raw body** - Hash calculation must use the exact raw bytes received, not JSON.stringify() result
2. **Constant-time comparison** - Use `crypto.timingSafeEqual()` to prevent timing attacks
3. **OA_SECRET_KEY ≠ APP_SECRET_KEY** - Use the OA-specific secret (from OA settings), not app secret
4. **Timestamp validation** - Check timestamp is within acceptable window (suggest ±5 min) to prevent replay attacks

---

## 3. SEND MESSAGE API

### Endpoint Details

```
POST https://openapi.zalo.me/v3.0/oa/message/cs
```

### Authentication

```
Headers:
  Content-Type: application/json
  Authorization: Bearer {OA_ACCESS_TOKEN}
```

### Request Body (Text Message)

```json
{
  "recipient": {
    "user_id": "ZALO_USER_ID"
  },
  "message": {
    "text": "Your response message here"
  }
}
```

### Request Body (Other Message Types)

**Generic Message (structured message):**
```json
{
  "recipient": {
    "user_id": "ZALO_USER_ID"
  },
  "message": {
    "attachment": {
      "type": "template",
      "payload": {
        "template_type": "generic",
        "elements": [
          {
            "title": "Title",
            "subtitle": "Subtitle",
            "image_url": "https://example.com/image.jpg"
          }
        ]
      }
    }
  }
}
```

**Request User Info Message (to collect user profile):**
```json
{
  "recipient": {
    "user_id": "ZALO_USER_ID"
  },
  "message": {
    "attachment": {
      "type": "template",
      "payload": {
        "template_type": "request_user_info",
        "elements": [
          {
            "payload": "ACTION_COLLECT_PHONE_AND_EMAIL"
          }
        ]
      }
    }
  }
}
```

### Response Format

**Success (200):**
```json
{
  "error": 0,
  "message": "Success",
  "data": {
    "message_id": "message_id_string"
  }
}
```

**Error (4xx):**
```json
{
  "error": 1,
  "message": "User does not exist or is not following OA"
}
```

### Common Error Codes

| Code | Message | Cause |
|------|---------|-------|
| 1 | User does not exist | Invalid user_id or user unfollowed OA |
| 2 | Invalid token | Expired or invalid access token |
| 3 | Rate limit exceeded | Too many requests (see rate limits) |
| 4 | Invalid message format | Malformed request body |

---

## 4. OAUTH TOKEN MANAGEMENT

### Token Lifespan

| Token Type | Lifespan | Max Reuse |
|------------|----------|-----------|
| Access Token | 25 hours | Unlimited (until expiry) |
| Refresh Token | 3 months | **1 time only** |

**CRITICAL:** Refresh token is single-use. After refresh, store the new refresh token. Old token is invalidated.

### Initial Token Exchange

**Step 1: User authorizes OA (OAuth flow)**
- Redirect user to: `https://oauth.zaloapp.com/v4/permission?app_id={APP_ID}&redirect_uri={CALLBACK_URL}`
- User logs in and approves permissions
- Redirect back to `CALLBACK_URL?code={AUTH_CODE}`

**Step 2: Exchange auth code for tokens**

```
POST https://oauth.zaloapp.com/v4/oa/access_token
Content-Type: application/x-www-form-urlencoded

app_id={APP_ID}
code={AUTH_CODE}
grant_type=authorization_code
secret_key={APP_SECRET_KEY}
```

**Response:**
```json
{
  "access_token": "access_token_value",
  "refresh_token": "refresh_token_value",
  "expires_in": 86400
}
```

### Token Refresh Flow

**RECOMMENDED:** Schedule refresh every 23 hours to stay before 25-hour expiry.

```
POST https://oauth.zaloapp.com/v4/oa/access_token
Content-Type: application/x-www-form-urlencoded

app_id={APP_ID}
refresh_token={CURRENT_REFRESH_TOKEN}
grant_type=refresh_token
secret_key={APP_SECRET_KEY}
```

**Response:**
```json
{
  "access_token": "new_access_token",
  "refresh_token": "new_refresh_token",
  "expires_in": 86400
}
```

### Automatic Refresh Strategy

**Node.js Implementation Example:**

```javascript
class ZaloTokenManager {
  constructor(appId, appSecret, db) {
    this.appId = appId;
    this.appSecret = appSecret;
    this.db = db;
    this.startAutoRefresh();
  }

  async startAutoRefresh() {
    // Refresh every 23 hours
    setInterval(async () => {
      try {
        const tokens = await this.db.getTokens(this.appId);
        if (!tokens) return;

        const response = await fetch('https://oauth.zaloapp.com/v4/oa/access_token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            app_id: this.appId,
            refresh_token: tokens.refresh_token,
            grant_type: 'refresh_token',
            secret_key: this.appSecret
          })
        });

        const data = await response.json();

        if (data.access_token) {
          // CRITICAL: Store new refresh token immediately
          await this.db.updateTokens({
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: Date.now() + (data.expires_in * 1000)
          });
        }
      } catch (error) {
        console.error('Token refresh failed:', error);
        // Log for manual intervention
      }
    }, 23 * 60 * 60 * 1000); // 23 hours
  }

  async getAccessToken() {
    const tokens = await this.db.getTokens(this.appId);
    if (!tokens) throw new Error('No tokens found');
    return tokens.access_token;
  }
}
```

### Storage Best Practices

1. **Never hardcode tokens** - Store in secure database/vault
2. **Encrypt at rest** - Use database encryption or vault (AWS Secrets Manager, HashiCorp Vault)
3. **Separate refresh token storage** - Use different table/column for audit trail
4. **Add expiry timestamp** - Calculate `expires_at = now + expires_in` from response
5. **Implement retry logic** - If refresh fails, retry after 1 hour, then alert admin
6. **Track refresh history** - Log all token refreshes for security audit

---

## 5. ZALO OA API ENDPOINTS & AUTHENTICATION

### Base URL

```
https://openapi.zalo.me/v3.0/
```

### Standard Authentication Header

All requests to OA API require:
```
Authorization: Bearer {OA_ACCESS_TOKEN}
Content-Type: application/json
```

### Key Endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/oa/message/cs` | Send message to user |
| GET | `/oa/info` | Get OA profile info |
| GET | `/oa/followers` | List OA followers with pagination |
| GET | `/oa/user/{user_id}` | Get user profile info |
| POST | `/oa/user/{user_id}/tag` | Add/remove user tags |
| GET | `/oa/user/{user_id}/tags` | Get user tags |

### Rate Limits

**Default Limits (per OA):**
- **Burst rate:** 100 requests per minute
- **Sustained rate:** 10 requests per second
- **Daily limit:** 1,000,000 requests (soft limit)

**HTTP 429 Response:**
```json
{
  "error": 3,
  "message": "Rate limit exceeded"
}
```

**Handling Rate Limits:**
```javascript
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function sendMessageWithRetry(userId, message, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await fetch('https://openapi.zalo.me/v3.0/oa/message/cs', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ recipient: { user_id: userId }, message: { text: message } })
      });

      const data = await response.json();

      if (response.status === 429) {
        // Exponential backoff: 2^i * 5 seconds
        await delay(Math.pow(2, i) * 5000);
        continue;
      }

      return data;
    } catch (error) {
      if (i === maxRetries - 1) throw error;
      await delay(1000);
    }
  }
}
```

---

## 6. CHATWOOT CHANNEL::API INTEGRATION

### What is Channel::Api

Channel::Api is Chatwoot's generic API channel that allows custom integrations. It doesn't authenticate incoming messages; instead, you push messages from external systems to Chatwoot via API.

### Chatwoot API Workflow

**Step 1: Create API Channel**

Access Chatwoot Admin → Channels → Add Channel → Select "API"
- Name: "Zalo OA"
- Webhook URL (callback): `https://your-backend.com/webhook/chatwoot`

You'll receive a `webhook_secret` for verifying payloads.

**Step 2: Create Contact** (when Zalo message arrives)

```bash
curl -X POST https://your-chatwoot.com/api/v1/accounts/{ACCOUNT_ID}/contacts \
  -H "api_access_token: {API_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "inbox_id": {INBOX_ID},
    "email": "zalo-{user_id}@zalo.local",
    "name": "User Name",
    "phone_number": "+1234567890",
    "custom_attributes": {
      "zalo_user_id": "{ZALO_USER_ID}",
      "source": "zalo_oa"
    }
  }'
```

**Response:**
```json
{
  "payload": {
    "contact": {
      "id": 1234,
      "email": "zalo-123@zalo.local",
      "name": "User Name",
      "contact_inboxes": [
        {
          "id": 5678,
          "source_id": "zalo-123@zalo.local",
          "inbox": {
            "id": {INBOX_ID},
            "name": "Zalo OA"
          }
        }
      ]
    }
  }
}
```

**Step 3: Create Conversation** (or fetch existing)

```bash
curl -X POST https://your-chatwoot.com/api/v1/accounts/{ACCOUNT_ID}/conversations \
  -H "api_access_token: {API_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "source_id": "{ZALO_USER_ID}",
    "inbox_id": {INBOX_ID},
    "contact_identifier": "{ZALO_USER_ID}"
  }'
```

**Response:**
```json
{
  "payload": {
    "conversation": {
      "id": 9999,
      "account_id": {ACCOUNT_ID},
      "inbox_id": {INBOX_ID},
      "status": "open",
      "can_reply": true
    }
  }
}
```

**Step 4: Send Message to Conversation**

```bash
curl -X POST https://your-chatwoot.com/api/v1/accounts/{ACCOUNT_ID}/conversations/{CONVERSATION_ID}/messages \
  -H "api_access_token: {API_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "content": "Message from Zalo user",
    "message_type": "incoming",
    "private": false,
    "content_type": "text"
  }'
```

### Chatwoot Webhook Callback Format

When an agent replies in Chatwoot, you'll receive this on your webhook URL:

```json
{
  "event": "message_created",
  "data": {
    "id": 123456,
    "account_id": 1,
    "inbox_id": 5,
    "conversation_id": 789,
    "message_type": "outgoing",
    "content": "Agent response here",
    "private": false,
    "content_type": "text",
    "created_at": 1234567890,
    "conversation": {
      "id": 789,
      "display_id": "#123",
      "contact": {
        "id": 456,
        "email": "zalo-user123@zalo.local",
        "name": "User Name",
        "custom_attributes": {
          "zalo_user_id": "user123"
        }
      }
    },
    "sender": {
      "id": 999,
      "email": "agent@yourcompany.com",
      "name": "Agent Name",
      "type": "agent"
    }
  }
}
```

### Chatwoot Webhook Verification

**Header:** `X-Chatwoot-Webhook-Signature`

```javascript
function verifyChatwootWebhook(rawBody, signature, webhookSecret) {
  const crypto = require('crypto');
  const hmac = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  return hmac === signature;
}
```

### Full Integration Flow Diagram

```
[Zalo User]
    ↓ sends message
[Zalo OA Webhook] → Verify signature (X-ZEvent-Signature)
    ↓
[Your Backend] → Create/fetch contact in Chatwoot
    ↓
[Chatwoot Contact] → Create conversation
    ↓
[Chatwoot Message] → Push incoming message
    ↓
[Chatwoot UI] ← Agent sees message & replies
    ↓
[Chatwoot Webhook] → Agent reply sent to your backend
    ↓
[Your Backend] → Send message via Zalo OA API
    ↓
[Zalo User] ← Receives agent response
```

---

## 7. IMPLEMENTATION CHECKLIST

### Webhook Handler
- [ ] Implement raw body capture (middleware before JSON parsing)
- [ ] Verify X-ZEvent-Signature header
- [ ] Extract user_id, message_id, text, timestamp
- [ ] Check for duplicate messages (use message_id)
- [ ] Create/fetch Chatwoot contact with zalo_user_id custom attribute
- [ ] Create conversation in Chatwoot if not exists
- [ ] Push incoming message to Chatwoot API

### Token Management
- [ ] Implement secure token storage (encrypted database)
- [ ] Create token refresh cronjob (every 23 hours)
- [ ] Handle 401 errors (refresh token if expired)
- [ ] Log all token operations for audit trail
- [ ] Implement exponential backoff for API calls

### Message Sending
- [ ] Implement Chatwoot webhook verification
- [ ] Extract zalo_user_id from conversation custom_attributes
- [ ] Call Zalo OA Send Message API
- [ ] Handle rate limits (429 response)
- [ ] Store message_id mapping (Chatwoot message → Zalo message_id)
- [ ] Track delivery status

### Error Handling
- [ ] Invalid signature → 401
- [ ] Rate limit → Retry with exponential backoff
- [ ] User doesn't exist → Log and skip (don't crash)
- [ ] Token expired → Auto-refresh and retry
- [ ] Webhook timeout → Return 200 immediately, process async

---

## 8. PRODUCTION DEPLOYMENT CONSIDERATIONS

### Security
- Use environment variables for API keys, secrets
- Encrypt tokens at rest (AES-256)
- Use HTTPS only for all endpoints
- Implement CORS if frontend is separate domain
- Rate-limit webhook endpoint (prevent DoS)
- Add request size limits (max 1MB)

### Monitoring
- Log all webhook received (app_id, user_id, message_id)
- Alert on token refresh failures
- Monitor API response times (p95 < 500ms)
- Alert on rate limit hits
- Track message delivery success rate

### Database Schema (Recommended)

```sql
-- Store Zalo user mapping
CREATE TABLE zalo_contacts (
  id SERIAL PRIMARY KEY,
  organization_id UUID,
  zalo_user_id TEXT NOT NULL,
  chatwoot_contact_id INTEGER,
  chatwoot_conversation_id INTEGER,
  last_message_id TEXT,
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  UNIQUE(organization_id, zalo_user_id)
);

-- Store tokens
CREATE TABLE zalo_tokens (
  id SERIAL PRIMARY KEY,
  organization_id UUID,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at TIMESTAMP,
  last_refreshed_at TIMESTAMP,
  created_at TIMESTAMP,
  UNIQUE(organization_id)
);

-- Webhook audit log
CREATE TABLE webhook_logs (
  id SERIAL PRIMARY KEY,
  organization_id UUID,
  event_type TEXT,
  payload JSONB,
  signature_verified BOOLEAN,
  processed_at TIMESTAMP,
  created_at TIMESTAMP
);
```

### Async Processing
- Process webhooks asynchronously (return 200 immediately)
- Use job queue (Redis, Bull, RabbitMQ)
- Implement idempotency (check message_id before processing)
- Retry failed messages with exponential backoff

---

## 9. TESTING CHECKLIST

### Unit Tests
- [ ] Webhook signature verification (valid & invalid)
- [ ] Token refresh logic (successful, failed, retry)
- [ ] Contact creation (new & existing)
- [ ] Message formatting (text, structured)
- [ ] Error handling (rate limit, invalid token, etc.)

### Integration Tests
- [ ] End-to-end webhook → Chatwoot → Reply → Zalo
- [ ] Token refresh during active conversation
- [ ] Rate limit handling
- [ ] Duplicate message detection
- [ ] Contact custom attributes mapping

### Manual Testing
- [ ] Test with real Zalo OA account
- [ ] Send various message types (text, file, rich message)
- [ ] Verify Chatwoot receives correct payload
- [ ] Reply from Chatwoot agent → Verify in Zalo
- [ ] Check token refresh logs

---

## 10. UNRESOLVED QUESTIONS

1. **Chatwoot contact email field** - Should it be unique per organization? Current approach uses `zalo-{user_id}@zalo.local` but may conflict in multi-tenant.

2. **File/Media message handling** - Zalo OA webhook payload for file/image messages not fully documented in search results. Need official docs.

3. **Conversation state management** - How to handle conversation status (open/closed/resolved) synchronization between Zalo and Chatwoot.

4. **User profile sync** - Should we fetch full user profile from Zalo API on first contact, or lazy-load on demand?

5. **Message delivery confirmation** - Does Zalo OA API provide delivery/read receipts? Not found in search results.

6. **Custom field mapping** - Which Zalo user metadata (phone, profile pic, bio) maps to Chatwoot contact fields?

---

## SOURCES

- [Zalo OA API Webhook Overview](https://developers.zalo.me/docs/official-account/webhook/tong-quan)
- [User Sends Text Message Event](https://developers.zalo.me/docs/official-account/webhook/tin-nhan/su-kien-nguoi-dung-gui-tin-nhan)
- [OA Sends Message Event](https://developers.zalo.me/docs/api/official-account-api/webhook/su-kien-official-account-gui-tin-nhan-cho-nguoi-dung-post-3650)
- [Automated Zalo OA Token Management](https://n8n.io/workflows/8675-automated-zalo-oa-token-management-with-oauth-and-webhook-integration/)
- [Handling Zalo Webhooks with AWS Lambda](https://www.dataism.one/2025/04/handling-zalo-webhooks-with-aws-lambda.html)
- [Official Account API V3](https://developers.zalo.me/docs/sdk/java-sdk/tai-lieu/official-account-api-v3)
- [Zalo OA Access Token Tutorial](https://www.beehexa.com/devdocs/devops/zalo-oa-tutorial-creating-access-token/)
- [Chatwoot API Channel Setup](https://www.chatwoot.com/hc/user-guide/articles/1677839703-how-to-create-an-api-channel-inbox)
- [Chatwoot Create Conversation API](https://developers.chatwoot.com/api-reference/conversations-api/create-a-conversation)
- [Chatwoot Webhooks Documentation](https://www.chatwoot.com/hc/user-guide/articles/1677693021-how-to-use-webhooks)
- [Send Message via Zalo eSMS](https://developers.esms.vn/en/esms-api/send-sms-api/send-message-via-zalo)
- [eTelecom Zalo Cloud API](https://docs.etelecom.vn/api-etelecom-english/api-integration/zalo-cloud/instructions-for-connecting-zalo-cloud)
- [Zalo Node SDK](https://github.com/tungnguyentien/zalo-node-sdk)
- [Zalo OA API Wrapper](https://github.com/nh4ttruong/zalo-oa-api-wrapper)
- [Zalo PHP SDK](https://github.com/zaloplatform/zalo-php-sdk)
