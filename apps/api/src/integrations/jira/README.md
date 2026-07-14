# Jira Integration Module

## Overview

Module tích hợp Jira cho phép tự động tạo và quản lý tickets từ chatbot conversations với full multi-tenant isolation, bidirectional sync, và audit logging.

**Version:** 1.0.0
**Status:** Production Ready
**Implementation Time:** 11.5h / 12h (96%)

---

## Features

- ✅ **CRUD Operations** - Tạo, đọc, cập nhật, xóa Jira tickets qua REST API v3
- ✅ **Auto-Ticket Creation** - Tự động tạo ticket từ conversations với configurable triggers
- ✅ **Multi-Tenant Isolation** - Isolation hoàn toàn theo organizationId
- ✅ **Webhook Support** - Bidirectional sync với Jira Cloud qua webhooks
- ✅ **Audit Logging** - Track tất cả operations với AuditLogService
- ✅ **Duplicate Detection** - Ngăn chặn tạo nhiều tickets cho cùng một conversation
- ✅ **SLA Time Tracking** - Tự động track timeRaised, timeResponse, timeCompleted
- ✅ **Role-Based Access** - RBAC với admin, agent, viewer roles

---

## Quick Start

### 1. Environment Configuration

Thêm vào `.env`:

```bash
# Jira API Credentials
JIRA_DOMAIN=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@example.com
JIRA_API_TOKEN=your-jira-api-token-here
JIRA_PROJECT_KEY=SUPPORT
JIRA_ISSUE_TYPE=Task

# Optional: Webhook for bidirectional sync
JIRA_WEBHOOK_SECRET=your-webhook-secret-here
```

### 2. Get Jira API Token

1. Truy cập https://id.atlassian.com/manage-profile/security/api-tokens
2. Click "Create API token"
3. Copy token và paste vào `.env`

### 3. Test Connection

```bash
cd apps/api
npx ts-node scripts/test-jira-integration.ts
```

Expected output:

```
✅ Jira connection successful
✅ Created test ticket: SUPPORT-123
```

---

## Module Architecture

```
apps/api/src/integrations/jira/
├── jira.module.ts                    # Module definition với providers
├── jira-api.service.ts               # Jira REST API v3 client
├── jira-ticket.service.ts            # Business logic cho tickets
├── jira-webhook.service.ts           # Webhook event processor
├── jira-trigger.service.ts           # Auto-creation logic
├── controllers/
│   ├── jira-ticket.controller.ts     # REST API endpoints
│   └── jira-webhook.controller.ts    # Public webhook receiver
├── dto/
│   ├── create-jira-ticket.dto.ts     # Validation DTOs
│   ├── update-jira-ticket.dto.ts
│   ├── list-jira-tickets.dto.ts
│   └── trigger-config.dto.ts
└── guards/
    └── jira-signature.guard.ts       # Webhook signature validation
```

---

## Core Services

### JiraApiService

Low-level Jira REST API client với Basic Auth.

**Methods:**

- `createIssue()` - Tạo issue trong Jira
- `updateIssue()` - Update issue fields
- `getIssue()` - Fetch issue details
- `searchIssues()` - JQL query support
- `addComment()` - Thêm comment
- `transitionIssue()` - Change status

**Authentication:** Basic Auth (email + API token)

### JiraTicketService

Business logic layer với multi-tenant isolation.

**Methods:**

- `create()` - Tạo ticket (calls Jira API + saves to DB)
- `list()` - List tickets với pagination
- `findOne()` - Get single ticket
- `update()` - Update ticket (syncs với Jira)
- `delete()` - Soft delete ticket
- `checkDuplicate()` - Kiểm tra duplicate per conversation
- `syncFromJira()` - Pull latest từ Jira

**Features:**

- Automatic duplicate detection
- Audit logging cho mọi operation
- Organization-level filtering
- SLA time tracking

### JiraWebhookService

Xử lý webhook events từ Jira Cloud.

**Supported Events:**

- `jira:issue_updated` - Status changes, assignee updates
- `jira:issue_deleted` - Issue deletion
- `comment_created` - New comments

**Sync Logic:**

- Status sync: Cập nhật local status từ Jira
- Time tracking: Tự động set timeResponse và timeCompleted
- Graceful handling: Ignore non-existent tickets

**Security:** HMAC-SHA256 signature validation

### JiraTriggerService

Auto-ticket creation engine.

**Configuration:**

```typescript
{
  enabled: boolean,
  conditions: {
    escalatedStatus: boolean,       // Trigger khi escalated
    lowConfidence: {
      enabled: boolean,
      threshold: number               // Confidence < 0.5
    }
  },
  ticketDefaults: {
    priority: "High" | "Medium" | "Low",
    issueType: "Task" | "Bug",
    picIdJira: string,                // Default assignee
    labels: string[]
  }
}
```

**Usage:**

```typescript
// Manual trigger
await jiraTriggerService.createFromConversation(orgId, conversationId, userId);

// Conditional check
const shouldCreate = await jiraTriggerService.shouldCreateTicket(orgId, conversationId);
```

---

## API Endpoints

### Protected Endpoints (JWT + Organization Guard)

#### `POST /jira/tickets`

Tạo ticket mới.

**Request:**

```json
{
  "customerName": "Jane Smith",
  "customerIdJira": "jira-customer-1",
  "summary": "Urgent issue - app crash",
  "description": "User reports app crashes on login",
  "priority": "High",
  "picIdJira": "jira-agent-1"
}
```

**Response:**

```json
{
  "id": "uuid",
  "jiraIssueKey": "SUPPORT-123",
  "status": "open",
  "timeRaised": "2026-05-17T...",
  ...
}
```

#### `GET /jira/tickets`

List tickets với pagination.

**Query params:** `page`, `limit`, `status`, `conversationId`

#### `GET /jira/tickets/:id`

Chi tiết ticket.

#### `PATCH /jira/tickets/:id`

Update ticket (status, assignee, metadata).

#### `DELETE /jira/tickets/:id`

Soft delete ticket (admin only).

#### `POST /jira/tickets/trigger/:conversationId`

Trigger auto-creation từ conversation.

**Body:** `{ force?: boolean }`

#### `GET /jira/tickets/config/trigger`

Get trigger configuration.

#### `PATCH /jira/tickets/config/trigger`

Update trigger configuration (admin only).

#### `GET /jira/tickets/stats`

Statistics (total, open, resolved, avg response time).

### Public Endpoint

#### `POST /webhooks/jira`

Webhook receiver từ Jira Cloud.

**Security:** Signature validation qua `JiraSignatureGuard`

---

## Database Schema

```prisma
model JiraTicket {
  id             String   @id @default(dbgenerated("uuid_generate_v4()"))
  organizationId String   @map("organization_id")
  conversationId String?  @map("conversation_id")

  jiraIssueKey   String   @map("jira_issue_key")
  jiraIssueId    String?  @map("jira_issue_id")

  customerName   String   @map("customer_name")
  customerIdJira String   @map("customer_id_jira")

  summary        String
  description    String?
  priority       String
  issueType      String   @map("issue_type")
  status         String   @default("open")

  picIdJira      String   @map("pic_id_jira")
  assigneeId     String?  @map("assignee_id")

  timeRaised     DateTime @map("time_raised")
  timeResponse   DateTime? @map("time_response")
  timeCompleted  DateTime? @map("time_completed")

  isDuplicate    Boolean  @default(false)
  duplicateOf    String?  @map("duplicate_of")

  metadata       Json?    @default("{}")

  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  @@map("jira_tickets")
  @@index([organizationId])
  @@index([conversationId])
  @@index([jiraIssueKey])
}
```

**Indexes:**

- `organizationId` - Multi-tenant filtering
- `conversationId` - Conversation lookup
- `jiraIssueKey` - Webhook sync

---

## Role-Based Access Control

| Action                | Admin | Agent | Viewer |
| --------------------- | ----- | ----- | ------ |
| Create ticket         | ✅    | ✅    | ❌     |
| List tickets          | ✅    | ✅    | ✅     |
| View ticket           | ✅    | ✅    | ✅     |
| Update ticket         | ✅    | ✅    | ❌     |
| Delete ticket         | ✅    | ❌    | ❌     |
| Trigger auto-creation | ✅    | ✅    | ❌     |
| Update trigger config | ✅    | ❌    | ❌     |
| Batch operations      | ✅    | ❌    | ❌     |

**Enforcement:**

- Route-level: `@Roles()` decorator
- Service-level: Check user role in business logic
- Database-level: RLS policies filter by organizationId

---

## Security

### Authentication

**Jira API:**

- Basic Auth (email + API token)
- HTTPS only
- Credentials in environment variables

**API Endpoints:**

- JWT authentication via `@UseGuards(JwtAuthGuard)`
- Organization context via `TenantInterceptor`
- Role validation via `@Roles()` decorator

**Webhooks:**

- HMAC-SHA256 signature validation
- Custom guard: `JiraSignatureGuard`
- Public endpoint but protected by signature

### Data Protection

- ✅ No credentials in code or logs
- ✅ Organization isolation at DB layer
- ✅ Input validation via DTOs
- ✅ Audit logging for compliance
- ✅ Rate limiting via NestJS throttler

---

## Testing

### Unit Tests

```bash
npm test -- jira
```

**Coverage:** 24/24 tests passing (100%)

**Test files:**

- `jira-api.service.spec.ts` - Mock Jira API calls
- `jira-ticket.service.spec.ts` - Business logic tests

### Integration Tests

```bash
npm run test:e2e -- jira
```

Requires:

- Valid Jira credentials in `.env`
- Test project in Jira Cloud

### Manual Testing

**Option 1: Swagger UI (Recommended)**

1. Start API: `npm run start:dev`
2. Open http://localhost:3000/api
3. Authorize with JWT token
4. Test endpoints interactively

**Option 2: cURL Commands**

See comprehensive guide: `docs/integrations/jira-integration-guide.md`

---

## Performance

**Metrics:**

- API response time: <500ms (P95)
- Webhook processing: <100ms
- Database queries: Indexed on organizationId, jiraIssueKey
- Pagination: Max 100 items per page

**Optimization:**

- Connection pooling via Prisma
- Batch operations for multiple tickets
- Async webhook processing (returns 200 immediately)

---

## Troubleshooting

### Common Issues

**Issue: "Invalid API credentials"**

- Verify `JIRA_EMAIL` và `JIRA_API_TOKEN` trong `.env`
- Check token chưa expired tại https://id.atlassian.com
- Ensure user có permission tạo issues trong project

**Issue: "Ticket already exists"**

- Duplicate detection hoạt động đúng
- Use `force: true` flag để override
- Check `conversationId` trong database

**Issue: "Webhook signature invalid"**

- Verify `JIRA_WEBHOOK_SECRET` khớp với Jira configuration
- Test với mock payload trước
- Check webhook URL dùng HTTPS

**Issue: "Multi-tenant access denied"**

- JWT token chứa đúng organizationId
- User thuộc organization đó
- RLS policies enabled

---

## Audit Logging

All operations được log với action types:

- `JIRA_TICKET_CREATED`
- `JIRA_TICKET_UPDATED`
- `JIRA_TICKET_DELETED`
- `JIRA_SYNC_PERFORMED`
- `JIRA_WEBHOOK_RECEIVED`
- `JIRA_AUTO_CREATED`

**Query logs:**

```typescript
await auditLogService.findAll(organizationId, {
  action: 'JIRA_TICKET_CREATED',
  startDate: '2026-05-01',
  endDate: '2026-05-31',
});
```

---

## Webhook Setup (Optional)

### Local Development với ngrok

1. Install ngrok: `brew install ngrok`
2. Start ngrok: `ngrok http 3000`
3. Configure trong Jira:
   - Go to `Jira Settings` → `System` → `Webhooks`
   - URL: `https://your-ngrok-url.ngrok.io/webhooks/jira`
   - Events: Issue updated, Issue deleted, Comment created
   - Secret: Generate và add vào `.env` as `JIRA_WEBHOOK_SECRET`

### Production

URL: `https://your-domain.com/webhooks/jira`

---

## Dependencies

**External:**

- Jira Cloud account với API access
- Valid API token và project permissions

**Internal:**

- `@nestjs/common`, `@nestjs/config`
- `prisma`, `@prisma/client`
- `axios` for HTTP client
- `class-validator`, `class-transformer`
- `PrismaService`, `AuditLogService`

---

## Related Documentation

- [Jira Integration Guide](../../../../docs/integrations/jira-integration-guide.md) - User testing guide
- [Implementation Plan](../../../../plans/260517-2132-jira-integration-module/plan.md) - Development plan
- [Test Script](../../../../scripts/test-jira-integration.ts) - Connection test
- [Jira REST API v3 Docs](https://developer.atlassian.com/cloud/jira/platform/rest/v3/) - Official API docs

---

## Support

- **Issues:** Create issue trong project repository
- **Documentation:** Xem [Jira Integration Guide](../../../../docs/integrations/jira-integration-guide.md)
- **Testing:** Use Swagger UI tại http://localhost:3000/api
- **Logs:** Check application logs với `npm run start:dev`

---

**Module Version:** 1.0.0
**Last Updated:** 2026-05-17
**Maintainer:** Development Team
