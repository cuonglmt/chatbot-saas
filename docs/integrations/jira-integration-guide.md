# Jira Integration Guide

## Overview

Jira integration module cho phép tự động tạo ticket từ conversations với full multi-tenant isolation và bidirectional sync.

## Features

- ✅ CRUD operations cho Jira tickets qua REST API
- ✅ Auto-ticket creation từ conversations
- ✅ Multi-tenant isolation (organizationId)
- ✅ Webhook support cho bidirectional sync
- ✅ Audit logging cho tất cả operations
- ✅ Duplicate detection
- ✅ SLA time tracking (timeRaised, timeResponse, timeCompleted)

## Setup

### 1. Cấu hình Jira API

Lấy credentials từ Jira:
1. Truy cập `https://id.atlassian.com/manage-profile/security/api-tokens`
2. Tạo API token mới
3. Lưu lại: domain, email, project key

### 2. Environment Variables

Thêm vào `apps/api/.env`:

```bash
JIRA_DOMAIN=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-api-token-here
JIRA_PROJECT_KEY=PROJ
JIRA_ISSUE_TYPE=Task
JIRA_DEFAULT_PRIORITY=Medium

# Optional: Webhook
JIRA_WEBHOOK_SECRET=your-webhook-secret
```

### 3. Test Connection

Chạy test script:

```bash
cd apps/api
npx ts-node scripts/test-jira-integration.ts
```

## API Testing

### Method 1: Swagger UI (Recommended)

1. Start API server:
   ```bash
   cd apps/api
   npm run start:dev
   ```

2. Mở browser: `http://localhost:3000/api`

3. Authenticate:
   - Click "Authorize" button
   - Nhập JWT token (từ /auth/login)

4. Test endpoints trong section "Jira Tickets"

### Method 2: cURL Commands

**Login để lấy token:**
```bash
TOKEN=$(curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@test.com","password":"password"}' \
  | jq -r '.accessToken')
```

**Tạo ticket:**
```bash
curl -X POST http://localhost:3000/jira/tickets \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Jane Smith",
    "customerIdJira": "jira-customer-1",
    "summary": "Test ticket from API",
    "description": "Testing Jira integration",
    "priority": "High",
    "picIdJira": "jira-agent-1"
  }'
```

**List tickets:**
```bash
curl -X GET "http://localhost:3000/jira/tickets?page=1&limit=10" \
  -H "Authorization: Bearer $TOKEN"
```

**Get statistics:**
```bash
curl -X GET http://localhost:3000/jira/tickets/stats \
  -H "Authorization: Bearer $TOKEN"
```

**Trigger from conversation:**
```bash
curl -X POST http://localhost:3000/jira/tickets/trigger/CONVERSATION_ID \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"force": true}'
```

**Get trigger config:**
```bash
curl -X GET http://localhost:3000/jira/tickets/config/trigger \
  -H "Authorization: Bearer $TOKEN"
```

**Update trigger config:**
```bash
curl -X PATCH http://localhost:3000/jira/tickets/config/trigger \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "enabled": true,
    "conditions": {
      "escalatedStatus": true,
      "lowConfidence": {"threshold": 0.5, "enabled": true}
    },
    "ticketDefaults": {
      "priority": "Medium",
      "issueType": "Task",
      "picIdJira": "jira-agent-1",
      "labels": ["chatbot", "auto"]
    }
  }'
```

## Webhook Setup (Optional)

### Local Testing với ngrok

1. **Cài đặt ngrok:**
   ```bash
   brew install ngrok  # macOS
   # hoặc tải từ https://ngrok.com
   ```

2. **Start ngrok:**
   ```bash
   ngrok http 3000
   ```

3. **Configure trong Jira:**
   - Go to `Jira Settings` → `System` → `Webhooks`
   - Click "Create a webhook"
   - URL: `https://your-ngrok-url.ngrok.io/webhooks/jira`
   - Events: Issue updated, Issue deleted, Comment created
   - Secret: Generate strong secret → add to `.env` as `JIRA_WEBHOOK_SECRET`

4. **Test webhook:**
   - Update issue trong Jira UI
   - Check API logs: `Status synced from webhook`
   - Verify DB: `SELECT * FROM jira_tickets WHERE jira_issue_key = 'PROJ-123'`

### Production Webhook

URL: `https://your-production-domain.com/webhooks/jira`

## Troubleshooting

### Issue: "Invalid API credentials"

**Solution:**
- Verify `JIRA_EMAIL` và `JIRA_API_TOKEN` chính xác
- Check API token chưa expired
- Đảm bảo user có permission tạo issues

### Issue: "Ticket already exists"

**Solution:**
- Duplicate detection ngăn multiple tickets per conversation
- Dùng `force: true` flag để override

### Issue: "Webhook signature invalid"

**Solution:**
- Verify `JIRA_WEBHOOK_SECRET` khớp với Jira config
- Check webhook dùng HTTPS
- Test signature validation với mock payload

### Issue: "Multi-tenant access denied"

**Solution:**
- Check JWT token chứa đúng organizationId
- Verify user thuộc organization đó
- Test với admin role trước

## Architecture

```
┌─────────────────────┐
│  REST API Client    │
│  (Swagger/cURL)     │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────────────┐
│  JiraTicketController       │
│  • Authentication (JWT)     │
│  • Authorization (RBAC)     │
│  • Validation (DTOs)        │
└──────────┬──────────────────┘
           │
           ▼
┌─────────────────────────────┐
│  JiraTicketService          │
│  • Business Logic           │
│  • Duplicate Detection      │
│  • Audit Logging            │
└──────────┬──────────────────┘
           │
           ├──────────────────┐
           │                  │
           ▼                  ▼
┌──────────────────┐  ┌──────────────────┐
│  JiraApiService  │  │  PrismaService   │
│  • REST API v3   │  │  • PostgreSQL    │
│  • Basic Auth    │  │  • Multi-tenant  │
└────────┬─────────┘  └──────────────────┘
         │
         ▼
┌──────────────────┐
│  Jira Cloud      │
│  (atlassian.net) │
└──────────────────┘
```

## Role-Based Access Control

| Action | Admin | Agent | Viewer |
|--------|-------|-------|--------|
| Create ticket | ✅ | ✅ | ❌ |
| List tickets | ✅ | ✅ | ✅ |
| View ticket | ✅ | ✅ | ✅ |
| Update ticket | ✅ | ✅ | ❌ |
| Delete ticket | ✅ | ❌ | ❌ |
| Trigger auto-creation | ✅ | ✅ | ❌ |
| Batch trigger | ✅ | ❌ | ❌ |
| Update trigger config | ✅ | ❌ | ❌ |

## Performance

- API response time: < 500ms (P95)
- Webhook processing: < 100ms
- Database queries: Indexed on organizationId, jiraIssueKey
- Pagination: Max 100 items per page

## Security

- ✅ API credentials in environment variables
- ✅ Webhook signature validation (HMAC-SHA256)
- ✅ Multi-tenant isolation enforced
- ✅ Input validation on all DTOs
- ✅ No sensitive data in logs
- ✅ Rate limiting via NestJS throttler

## Support

- Documentation: `apps/api/src/integrations/jira/README.md`
- Test script: `scripts/test-jira-integration.ts`
- Swagger UI: `http://localhost:3000/api`
- Issue tracking: Create issue in project repository
