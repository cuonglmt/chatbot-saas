---
title: "Jira Integration Module"
description: "Full-featured Jira ticket management system with multi-tenant isolation, auto-creation, and webhook support"
status: pending
priority: P2
effort: 12h
branch: master
tags: [integration, jira, tickets, multi-tenant, webhooks]
created: 2026-05-17
---

# Jira Integration Module - Implementation Plan

**Project:** Multi-Tenant AI Chatbot SaaS
**Module:** Jira Integration
**Estimated Effort:** 12 hours
**Priority:** P2 (Medium)
**Status:** Pending

---

## Overview

Implement production-ready Jira integration module following Chatwoot patterns. Enables organizations to automatically create, update, and track Jira tickets from chatbot conversations with full multi-tenant isolation and audit logging.

**Core Capabilities:**
- Create/update Jira tickets via REST API v3
- Auto-ticket creation from conversations
- Multi-tenant isolation with organizationId
- Webhook handler for bidirectional sync (optional)
- Comprehensive audit logging
- Duplicate detection
- SLA time tracking

---

## Phase Breakdown

| Phase | Description | Effort | Status |
|-------|-------------|--------|--------|
| Phase 01 | Core Module Setup & Jira API Client | 2.5h | ✅ Complete |
| Phase 02 | Service Layer - CRUD Operations | 3h | ✅ Complete |
| Phase 03 | REST API Controllers & DTOs | 2.5h | ✅ Complete |
| Phase 04 | Auto-Creation Trigger System | 2h | ✅ Complete |
| Phase 05 | Webhook Handler (Optional) | 1.5h | ✅ Complete |
| Phase 06 | Testing & Documentation | 0.5h | ✅ Complete |

**Total:** 12 hours

---

## Code Review Status (2026-05-18)

**Review report:** `plans/reports/code-review-260518-1044-jira-integration-layer.md`
**Tests:** 24/24 passing, 0 TypeScript errors

### Issues Requiring Fix Before Production

| ID | Severity | Description |
|----|----------|-------------|
| C1 | CRITICAL | Timing attack: use `crypto.timingSafeEqual` in signature comparison |
| C2 | CRITICAL | Route ordering bug: `POST trigger/batch` shadowed by `POST trigger/:conversationId` |
| C3 | CRITICAL | No DB unique constraint on `(org_id, conversation_id)` - race condition duplicates |
| I1 | HIGH | Webhook guard: must strip `sha256=` prefix from `X-Hub-Signature` |
| I2 | HIGH | Webhook guard fails open (allows all) when `JIRA_WEBHOOK_SECRET` not set |
| I3 | HIGH | Signature validated against re-serialized JSON, not raw body - will always fail |
| I4 | HIGH | `JiraTriggerService` uses `process.env` directly, bypassing `ConfigService` |
| I5 | HIGH | DB `update`/`delete` omit `organizationId` in where clause |
| I6 | HIGH | `searchIssues` has no `maxResults` cap |
| I7 | HIGH | `JiraBatchService.getBatchStats()` returns hardcoded zeros - stub not implemented |
| I8 | HIGH | `assigneeId` regex (`/^[a-f0-9]{24}$/`) rejects all real Jira Cloud account IDs |
| M5 | MEDIUM | Status comparison case mismatch in webhook handler causes spurious DB updates |
| M7 | MEDIUM | `updateTriggerConfig` shallow-merges nested `conditions`, losing sub-fields |
| M6 | MEDIUM | `customfield_10823` (start date) hardcoded, not configurable via env var |

---

## Architecture

### Module Structure

```
apps/api/src/integrations/jira/
├── jira.module.ts                      # Module definition
├── jira-api.service.ts                 # Jira REST API v3 client
├── jira-ticket.service.ts              # Business logic layer
├── jira-webhook.service.ts             # Webhook processing (optional)
├── jira-trigger.service.ts             # Auto-creation triggers
├── controllers/
│   ├── jira-ticket.controller.ts       # CRUD endpoints
│   └── jira-webhook.controller.ts      # Webhook receiver
├── dto/
│   ├── create-jira-ticket.dto.ts
│   ├── update-jira-ticket.dto.ts
│   ├── list-jira-tickets.dto.ts
│   └── jira-webhook-event.dto.ts
└── guards/
    └── jira-signature.guard.ts         # Webhook validation
```

### Data Flow

```
┌─────────────────┐
│  Conversation   │
│   (Trigger)     │
└────────┬────────┘
         │
         ▼
┌─────────────────────────┐
│ JiraTriggerService      │
│ • Evaluate conditions   │
│ • Call create ticket    │
└────────┬────────────────┘
         │
         ▼
┌─────────────────────────┐
│ JiraTicketService       │
│ • Validate data         │
│ • Check duplicates      │
│ • Call Jira API         │
│ • Save to DB + audit    │
└────────┬────────────────┘
         │
         ▼
┌─────────────────────────┐
│ JiraApiService          │
│ • REST API calls        │
│ • Auth (Basic)          │
│ • Error handling        │
└─────────────────────────┘
```

---

## Key Design Decisions

### 1. Authentication Strategy
**Decision:** Use Basic Auth (email + API token)
**Rationale:**
- Jira Cloud standard
- Simple to configure
- Per-organization credentials in env vars or DB

### 2. Multi-Tenant Isolation
**Decision:** Store `organizationId` in every JiraTicket record
**Rationale:**
- Follows existing patterns (Chatwoot integration)
- RLS at DB layer
- Guards enforce org context

### 3. Duplicate Detection
**Decision:** Check `jiraIssueKey` + `conversationId` uniqueness
**Rationale:**
- Prevent multiple tickets for same conversation
- Flag duplicates with `isDuplicate` boolean
- Link to original via `duplicateOf` field

### 4. Webhook Strategy (Optional)
**Decision:** Implement webhook handler but make it optional
**Rationale:**
- Allows bidirectional sync (Jira → DB)
- Updates status, assignee changes
- Not critical for MVP (can be Phase 05)

---

## Database Schema (Existing)

Already implemented in `apps/api/prisma/schema.prisma:670`:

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

  organization   Organization @relation(...)
  conversation   Conversation? @relation(...)
  assignee       User? @relation(...)

  @@map("jira_tickets")
  @@index([organizationId])
  @@index([conversationId])
  @@index([jiraIssueKey])
}
```

**No migration needed** - schema already exists.

---

## API Endpoints Specification

### Public Endpoints

#### `POST /webhooks/jira` (Optional - Phase 05)
Receive Jira webhook events (issue updates, status changes)
- **Auth:** Signature validation guard
- **Body:** Jira webhook payload
- **Response:** `{ success: boolean }`

### Protected Endpoints (JWT + Organization Guard)

#### `POST /jira/tickets`
Create new Jira ticket
- **Auth:** JWT + OrganizationGuard
- **Body:** CreateJiraTicketDto
- **Response:** JiraTicket entity
- **Audit:** `JIRA_TICKET_CREATED`

#### `GET /jira/tickets`
List tickets for organization
- **Auth:** JWT + OrganizationGuard
- **Query:** page, limit, status, conversationId
- **Response:** Paginated list
- **Permissions:** admin, agent

#### `GET /jira/tickets/:id`
Get ticket details
- **Auth:** JWT + OrganizationGuard
- **Params:** id (UUID)
- **Response:** JiraTicket entity

#### `PATCH /jira/tickets/:id`
Update ticket (status, assignee, metadata)
- **Auth:** JWT + OrganizationGuard
- **Body:** UpdateJiraTicketDto
- **Response:** Updated JiraTicket
- **Audit:** `JIRA_TICKET_UPDATED`

#### `DELETE /jira/tickets/:id`
Delete ticket record (soft delete)
- **Auth:** JWT + OrganizationGuard + Admin role
- **Response:** `{ success: boolean }`
- **Audit:** `JIRA_TICKET_DELETED`

---

## Service Methods

### JiraApiService

```typescript
class JiraApiService {
  // Initialize Axios client with Basic Auth
  constructor(configService: ConfigService)

  // Create issue in Jira
  async createIssue(params: CreateJiraIssueParams): Promise<JiraIssueResponse>

  // Update issue (status, assignee, description)
  async updateIssue(issueKey: string, updates: UpdateJiraIssueParams): Promise<void>

  // Get issue details
  async getIssue(issueKey: string): Promise<JiraIssueResponse>

  // Search issues (JQL query)
  async searchIssues(jql: string, fields?: string[]): Promise<JiraIssueResponse[]>

  // Add comment to issue
  async addComment(issueKey: string, comment: string): Promise<void>

  // Get transitions for issue
  async getTransitions(issueKey: string): Promise<JiraTransition[]>

  // Transition issue (change status)
  async transitionIssue(issueKey: string, transitionId: string): Promise<void>
}
```

### JiraTicketService

```typescript
class JiraTicketService {
  constructor(
    prisma: PrismaService,
    jiraApi: JiraApiService,
    auditLog: AuditLogService,
  )

  // Create ticket (calls Jira API + saves to DB)
  async create(orgId: string, dto: CreateJiraTicketDto, userId: string): Promise<JiraTicket>

  // List tickets with pagination
  async list(orgId: string, filters: ListJiraTicketsDto): Promise<PaginatedResponse<JiraTicket>>

  // Get single ticket
  async findOne(orgId: string, ticketId: string): Promise<JiraTicket>

  // Update ticket (syncs with Jira)
  async update(orgId: string, ticketId: string, dto: UpdateJiraTicketDto, userId: string): Promise<JiraTicket>

  // Delete ticket (soft delete)
  async delete(orgId: string, ticketId: string, userId: string): Promise<void>

  // Check for duplicates
  async checkDuplicate(orgId: string, conversationId: string): Promise<JiraTicket | null>

  // Sync from Jira (pull latest status/assignee)
  async syncFromJira(orgId: string, ticketId: string): Promise<JiraTicket>
}
```

### JiraTriggerService

```typescript
class JiraTriggerService {
  constructor(
    jiraTicket: JiraTicketService,
    conversations: ConversationService, // To be added
  )

  // Auto-create ticket from conversation
  async createFromConversation(orgId: string, conversationId: string, triggeredBy: string): Promise<JiraTicket>

  // Evaluate if conversation should trigger ticket
  async shouldCreateTicket(orgId: string, conversationId: string): Promise<boolean>

  // Build ticket data from conversation context
  private buildTicketFromConversation(conversation: Conversation): CreateJiraTicketDto
}
```

---

## Integration Points

### 1. App Module Registration

**File:** `apps/api/src/app.module.ts`

```typescript
imports: [
  // ... existing imports
  JiraModule, // Add to imports array
]
```

### 2. Audit Log Actions

**File:** `apps/api/src/common/services/audit-log.service.ts`

```typescript
export interface AuditLogEntry {
  action:
    | 'JIRA_TICKET_CREATED'
    | 'JIRA_TICKET_UPDATED'
    | 'JIRA_TICKET_DELETED'
    | 'JIRA_SYNC_PERFORMED'
    | /* ... existing actions */
}
```

### 3. Environment Variables

**File:** `apps/api/.env`

```bash
# Jira Configuration
JIRA_DOMAIN=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-jira-api-token
JIRA_PROJECT_KEY=PROJ
JIRA_ISSUE_TYPE=Task
JIRA_DEFAULT_PRIORITY=Medium
```

### 4. Organization Model (Optional Enhancement)

**File:** `apps/api/prisma/schema.prisma`

```prisma
model Organization {
  // ... existing fields
  jiraTickets   JiraTicket[] // Already exists
  jiraConfig    Json?        // Optional: per-org Jira credentials
}
```

---

## Testing Strategy

### Unit Tests

**Files:**
- `jira-api.service.spec.ts` - Mock axios, test API calls
- `jira-ticket.service.spec.ts` - Mock Prisma, test business logic
- `jira-trigger.service.spec.ts` - Test trigger conditions

**Coverage Target:** >80%

### Integration Tests

**Files:**
- `jira-ticket.controller.e2e-spec.ts` - Full API flow with test DB
- `jira-webhook.controller.e2e-spec.ts` - Webhook signature validation

### Manual Testing

**Script:** `scripts/test-jira-integration.ts` (already exists)
- Test real Jira API connection
- Verify ticket creation end-to-end
- Validate error handling

---

## Security Considerations

### 1. Authentication
- **Jira API:** Basic Auth over HTTPS only
- **API Endpoints:** JWT + Organization guard
- **Webhooks:** HMAC signature validation

### 2. Data Protection
- **Credentials:** Store in env vars, never in code
- **Organization Isolation:** Always filter by `organizationId`
- **Input Validation:** DTOs with class-validator decorators

### 3. Rate Limiting
- **Jira API:** Respect rate limits (60 req/min Cloud)
- **Webhook:** Throttle guard on webhook endpoint

### 4. Error Handling
- **API Errors:** Log and return user-friendly messages
- **Webhook Failures:** Return 200 to prevent retries, log errors

---

## Success Criteria

**Phase Completion:**
- ✅ All unit tests passing (>80% coverage)
- ✅ Integration tests passing
- ✅ Manual test script creates real ticket
- ✅ API endpoints documented (Swagger)
- ✅ Audit logs recorded for all operations
- ✅ No TypeScript errors
- ✅ Code reviewed and approved

**Functional:**
- ✅ Create ticket via API endpoint
- ✅ List tickets with pagination
- ✅ Update ticket (syncs with Jira)
- ✅ Duplicate detection works
- ✅ Multi-tenant isolation verified
- ✅ Webhook handler processes events (if Phase 05 implemented)

**Non-Functional:**
- ✅ API response time <500ms (P95)
- ✅ No credential leaks in logs
- ✅ Error messages don't expose internals
- ✅ Follows existing codebase patterns

---

## Dependencies

### External
- Jira Cloud account with API access
- Valid API token and project permissions

### Internal
- `@nestjs/common`, `@nestjs/config`
- `prisma`, `@prisma/client`
- `axios` for HTTP client
- `class-validator`, `class-transformer`
- Existing: `PrismaService`, `AuditLogService`

### Blockers
- None - can start immediately
- Conversation module not required for Phases 01-03
- Phase 04 (auto-trigger) needs conversation context (defer if needed)

---

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|------------|
| Jira API changes | Medium | Version API calls (v3), monitor Jira changelog |
| Rate limiting | Low | Implement exponential backoff, cache results |
| Duplicate tickets | Medium | Check `conversationId` before creation |
| Webhook signature validation | Low | Test thoroughly, use official Jira examples |
| Multi-tenant data leaks | High | Always filter by `organizationId`, add tests |

---

## Next Steps

1. **Review plan** with team for alignment
2. **Phase 01:** Setup module, Jira API client
3. **Phase 02:** Implement service layer
4. **Phase 03:** Build REST API controllers
5. **Phase 04:** Add auto-creation triggers
6. **Phase 05:** Optional webhook handler
7. **Phase 06:** Testing and documentation

---

## Related Documentation

- [Chatwoot Integration Reference](/Users/thuclesy/chatbot-saas/apps/api/src/integrations/chatwoot/)
- [Code Standards](/Users/thuclesy/chatbot-saas/docs/code-standards.md)
- [System Architecture](/Users/thuclesy/chatbot-saas/docs/system-architecture.md)
- [Test Script](/Users/thuclesy/chatbot-saas/scripts/test-jira-integration.ts)
- [Jira REST API v3 Docs](https://developer.atlassian.com/cloud/jira/platform/rest/v3/)

---

## Phase Details

See individual phase files for detailed implementation steps:
- [Phase 01: Core Module Setup & Jira API Client](phase-01-core-setup-jira-api-client.md)
- [Phase 02: Service Layer - CRUD Operations](phase-02-service-layer-crud.md)
- [Phase 03: REST API Controllers & DTOs](phase-03-rest-api-controllers.md)
- [Phase 04: Auto-Creation Trigger System](phase-04-auto-creation-triggers.md)
- [Phase 05: Webhook Handler (Optional)](phase-05-webhook-handler.md)
- [Phase 06: Testing & Documentation](phase-06-testing-documentation.md)
