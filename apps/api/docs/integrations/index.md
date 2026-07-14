# Integrations

Comprehensive guides for integrating external platforms with your Chatwoot SaaS API.

## Available Integrations

### Chatwoot Integration

Complete guide to Chatwoot webhook handling, message syncing, and multi-channel support.

- **[Chatwoot Setup & Webhooks](./chatwoot-integration.md)** - Configuration, webhook events, and API methods
- **[Zalo OA Integration](./zalo-oa-integration.md)** - N8n middleware setup for Zalo Official Account messaging (3 live inboxes)
- **[Sync & Troubleshooting](./chatwoot-sync-troubleshooting.md)** - Manual sync endpoint, error handling, and debugging
- **[Continuous Sync Guide](./continuous-sync-guide.md)** - Automated complete data import for large instances

## Quick Start

### For Webhook-Based Messaging (Real-time)

1. Configure Chatwoot webhook in Settings → Integrations
2. Set `CHATWOOT_WEBHOOK_SECRET` in `.env`
3. Deploy your API with webhook endpoint at `/webhooks/chatwoot`
4. Messages flow in real-time from Chatwoot

→ **[Learn more](./chatwoot-integration.md#webhook-setup)**

### For Bulk Data Sync (Pull from Chatwoot)

**Option A: Automated Continuous Sync**
1. Run `bash scripts/continuous-sync.sh`
2. Automatically syncs all inboxes in batches
3. Smart completion detection
4. Ideal for large instances (100+ conversations)

→ **[Learn more](./continuous-sync-guide.md)**

**Option B: Manual Sync Endpoint**
1. Set `CHATWOOT_INBOX_ORG_MAPPING` in `.env`
2. Call `POST /api/v1/admin/chatwoot/sync` with inbox ID
3. Conversations, contacts, and messages are synced
4. Safe to run multiple times (idempotent)

→ **[Learn more](./chatwoot-sync-troubleshooting.md#sync-api-endpoint)**

### For Zalo OA Messaging (via N8n)

1. Deploy N8n workflow to bridge Zalo → Chatwoot
2. Configure Zalo webhook to point to N8n
3. Set up Chatwoot Channel::Api integration
4. Messages flow: Zalo → N8n → Chatwoot → Your API

→ **[Learn more](./zalo-oa-integration.md)**

## Environment Variables

**Required:**
```bash
CHATWOOT_API_BASE_URL=https://chatwoot.smartlogvn.com
CHATWOOT_API_TOKEN=cw_xxxxx
CHATWOOT_ACCOUNT_ID=1
CHATWOOT_WEBHOOK_SECRET=webhook_xxxxx
CHATWOOT_INBOX_ORG_MAPPING={"1":"org-uuid-1"}
```

**Optional (for Zalo):**
```bash
ZALO_OA_ENABLED=true
ZALO_ACCESS_TOKEN=zalo_token
N8N_API_BASE_URL=https://n8n.smartlogvn.com
```

**AI Response:**
```bash
AI_AUTO_REPLY_ENABLED=false        # false = learning mode, true = auto-reply
AI_CONFIDENCE_THRESHOLD=0.70
AI_MAX_CONTEXT_MESSAGES=10
```

## Key Concepts

### Two Integration Methods

| Method | Push/Pull | Use Case | Latency |
|--------|-----------|----------|---------|
| **Webhook** | Push | Real-time message processing | <100ms |
| **Sync** | Pull | Bulk import, recovery, periodic sync | Variable |

### Supported Channels

- ✅ **Native**: Web, Facebook, Telegram, Email
- ✅ **Via Channel::Api + N8n**: Zalo OA (3 inboxes), WhatsApp, Custom
- ✅ **Web Widget**: Channel::WebWidget (6 inboxes)
- ✅ **Auto-Detection**: All inboxes automatically discovered and synced

### Production Statistics

**Live Expanded Sync Support (May 2026):**
- 9 total inboxes: 3 Zalo OA + 6 Web Widget
- 252 total conversations synced (expanded from 114)
- 2,198 messages verified (expanded from 1,035)
- All conversation statuses supported: open, resolved, pending, snoozed
- All channel types supported: Channel::Api (Zalo OA) + Channel::WebWidget
- 100% data integrity - no loss or duplication
- Auto-detection of all inboxes via listInboxes() API

### Multi-Tenancy

- Every Chatwoot inbox maps to one organization
- PostgreSQL RLS enforces data isolation
- No cross-tenant access possible

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Webhooks not received | Check webhook URL, firewall, Chatwoot logs |
| Signature validation failures | Verify webhook secret matches exactly |
| Sync returns 0 results | Check inbox status, conversation count, filters |
| Messages not reaching customers | Verify AI_AUTO_REPLY_ENABLED, confidence, channel config |

→ **[Full troubleshooting guide](./chatwoot-sync-troubleshooting.md#troubleshooting)**

## Related Documentation

- **[System Architecture](../system-architecture.md)** - High-level integration flow with Zalo/N8n
- **[API Reference](../api-reference.md)** - Detailed endpoint documentation
- **[Database Schema](../database/database-guide.md)** - Chatwoot table structure and RLS

---

**Last Updated**: May 12, 2026
**Status**: Production-ready with expanded multi-channel support
**Verified Scale**: 252 conversations, 2,198 messages across 9 inboxes
**Tested Environment**: chatwoot.smartlogvn.com
**Channel Support**: Zalo OA (3) + Web Widget (6)
