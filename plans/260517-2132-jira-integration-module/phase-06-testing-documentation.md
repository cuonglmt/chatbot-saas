# Phase 06: Testing & Documentation

**Estimated Effort:** 0.5 hours
**Priority:** P1 (Quality Assurance)
**Status:** Pending
**Dependencies:** Phases 01-05 complete

---

## Context

Final phase to ensure code quality, test coverage, and comprehensive documentation. This phase validates the entire Jira integration module and prepares it for production deployment.

---

## Objectives

1. Run full test suite (unit + integration)
2. Verify code coverage (>80% target)
3. Perform manual end-to-end testing
4. Update API documentation (Swagger)
5. Create integration guide
6. Update project changelog

---

## Testing Checklist

### Unit Tests

Run all unit tests:

```bash
npm test -- jira
```

**Expected Coverage:**
- `jira-api.service.spec.ts` - ✅ >80%
- `jira-ticket.service.spec.ts` - ✅ >80%
- `jira-trigger.service.spec.ts` - ✅ >80%
- `jira-webhook.service.spec.ts` - ✅ >80%

### Integration Tests (E2E)

Run end-to-end tests:

```bash
npm run test:e2e jira-ticket.e2e-spec
```

**Test Scenarios:**
- ✅ Create ticket via API
- ✅ List tickets with pagination
- ✅ Get ticket by ID
- ✅ Update ticket (status, assignee)
- ✅ Delete ticket (admin only)
- ✅ Trigger ticket from conversation
- ✅ Batch trigger with dry-run
- ✅ Webhook event processing

### Manual Testing

#### 1. API Testing with cURL/Postman

**Create Ticket:**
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

**List Tickets:**
```bash
curl -X GET "http://localhost:3000/jira/tickets?page=1&limit=10&status=open" \
  -H "Authorization: Bearer $TOKEN"
```

**Get Statistics:**
```bash
curl -X GET http://localhost:3000/jira/tickets/stats \
  -H "Authorization: Bearer $TOKEN"
```

**Trigger from Conversation:**
```bash
curl -X POST http://localhost:3000/jira/tickets/trigger/$CONVERSATION_ID \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "force": true }'
```

#### 2. Jira Integration Test

Run the test script:

```bash
npx ts-node scripts/test-jira-integration.ts
```

**Expected Output:**
- ✅ Ticket created in Jira
- ✅ Ticket key returned (e.g., PROJ-123)
- ✅ Ticket visible in Jira UI
- ✅ Database record created

#### 3. Webhook Testing

**Setup ngrok (for local testing):**
```bash
ngrok http 3000
```

**Configure Jira webhook with ngrok URL:**
- Webhook URL: `https://your-ngrok-url.ngrok.io/webhooks/jira`

**Trigger webhook events:**
1. Update issue status in Jira → Check DB for status sync
2. Change assignee in Jira → Check DB for assignee sync
3. Add comment in Jira → Check metadata in DB

#### 4. Multi-Tenant Isolation Test

**Create two organizations:**
```bash
# Org 1 user creates ticket
curl -X POST http://localhost:3000/jira/tickets \
  -H "Authorization: Bearer $ORG1_TOKEN" \
  -d '{ ... }'

# Org 2 user tries to access Org 1 ticket
curl -X GET http://localhost:3000/jira/tickets/$ORG1_TICKET_ID \
  -H "Authorization: Bearer $ORG2_TOKEN"
```

**Expected:** 404 Not Found (org isolation working)

---

## Documentation Tasks

### 1. Update API Documentation (Swagger)

Verify Swagger UI at `http://localhost:3000/api`:

- ✅ All endpoints documented
- ✅ Request/response schemas correct
- ✅ Authentication requirements shown
- ✅ Example payloads included

### 2. Create Integration Guide

**File:** `docs/integrations/jira-integration-guide.md`

```markdown
# Jira Integration Guide

## Overview

The Jira integration enables automatic ticket creation from chatbot conversations with full multi-tenant isolation and bidirectional sync.

## Features

- ✅ Create/update Jira tickets via API
- ✅ Auto-ticket creation from conversations
- ✅ Multi-tenant isolation (organizationId)
- ✅ Webhook support for bidirectional sync
- ✅ Audit logging for all operations
- ✅ Duplicate detection
- ✅ SLA time tracking

## Setup

### 1. Jira API Configuration

Get your Jira credentials:
1. Go to `https://id.atlassian.com/manage-profile/security/api-tokens`
2. Create API token
3. Note your Jira domain, email, and project key

### 2. Environment Variables

Add to `apps/api/.env`:

```bash
JIRA_DOMAIN=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-api-token
JIRA_PROJECT_KEY=PROJ
JIRA_ISSUE_TYPE=Task
JIRA_DEFAULT_PRIORITY=Medium
JIRA_WEBHOOK_SECRET=your-webhook-secret
```

### 3. Test Connection

Run the test script:

```bash
npx ts-node scripts/test-jira-integration.ts
```

## API Endpoints

### Create Ticket

```http
POST /jira/tickets
Authorization: Bearer {token}
Content-Type: application/json

{
  "customerName": "John Doe",
  "customerIdJira": "jira-user-1",
  "summary": "Customer inquiry",
  "description": "Details...",
  "priority": "Medium",
  "picIdJira": "jira-agent-1"
}
```

### List Tickets

```http
GET /jira/tickets?page=1&limit=20&status=open
Authorization: Bearer {token}
```

### Trigger from Conversation

```http
POST /jira/tickets/trigger/{conversationId}
Authorization: Bearer {token}
Content-Type: application/json

{ "force": true }
```

## Webhook Setup

1. Go to Jira Settings → System → Webhooks
2. Create webhook:
   - URL: `https://your-api.com/webhooks/jira`
   - Events: Issue updated, Issue deleted, Comment created
   - Secret: Generate strong secret
3. Add secret to `.env` as `JIRA_WEBHOOK_SECRET`

## Auto-Trigger Configuration

Configure trigger rules per organization:

```http
PATCH /jira/tickets/config/trigger
Authorization: Bearer {token}
Content-Type: application/json

{
  "enabled": true,
  "conditions": {
    "escalatedStatus": true,
    "lowConfidence": { "threshold": 0.5, "enabled": true }
  },
  "ticketDefaults": {
    "priority": "Medium",
    "issueType": "Task",
    "picIdJira": "jira-agent-1",
    "labels": ["chatbot", "auto"]
  }
}
```

## Troubleshooting

### Issue: "Invalid API credentials"

- Verify `JIRA_EMAIL` and `JIRA_API_TOKEN` are correct
- Check API token hasn't expired
- Ensure user has permission to create issues

### Issue: "Ticket already exists"

- Duplicate detection prevents multiple tickets per conversation
- Use `force: true` flag to override

### Issue: "Webhook signature invalid"

- Verify `JIRA_WEBHOOK_SECRET` matches Jira webhook config
- Check webhook is using HTTPS
```

### 3. Update Project Changelog

**File:** `docs/project-changelog.md`

Add entry:

```markdown
## [Unreleased]

### Added
- **Jira Integration Module** (Phase XX)
  - Full CRUD operations for Jira tickets via REST API
  - Auto-ticket creation from conversations with configurable triggers
  - Webhook handler for bidirectional sync (status, assignee updates)
  - Multi-tenant isolation with organization-level config
  - Comprehensive audit logging for all ticket operations
  - Duplicate detection to prevent multiple tickets per conversation
  - SLA time tracking (timeRaised, timeResponse, timeCompleted)
  - Pagination support for ticket listing
  - Role-based access control (admin/agent/viewer)
  - Integration tests and >80% code coverage
  - Test script for manual verification
```

### 4. Update System Architecture

**File:** `docs/system-architecture.md`

Add to integrations section:

```markdown
- `integrations/jira`: Jira ticket management integration
  - Jira REST API v3 client with Basic Auth
  - Ticket CRUD operations with multi-tenant isolation
  - Auto-creation triggers (escalated status, low confidence, unresolved)
  - Webhook handler for bidirectional sync
  - Audit logging for all operations
```

### 5. Create README

**File:** `apps/api/src/integrations/jira/README.md`

```markdown
# Jira Integration Module

Production-ready Jira integration for multi-tenant chatbot SaaS.

## Features

- Create, read, update, delete Jira tickets
- Auto-ticket creation from conversations
- Webhook support for bidirectional sync
- Multi-tenant isolation
- Audit logging
- Duplicate detection

## Architecture

```
JiraTicketController → JiraTicketService → JiraApiService → Jira REST API
                     ↓
                  PrismaService → PostgreSQL
                     ↓
                  AuditLogService → Audit Logs
```

## Files

- `jira-api.service.ts` - Jira REST API v3 client
- `jira-ticket.service.ts` - Business logic layer
- `jira-trigger.service.ts` - Auto-creation triggers
- `jira-webhook.service.ts` - Webhook event handler
- `controllers/jira-ticket.controller.ts` - REST API endpoints
- `controllers/jira-webhook.controller.ts` - Webhook receiver
- `dto/` - Data transfer objects with validation
- `guards/jira-signature.guard.ts` - Webhook security

## Testing

```bash
# Unit tests
npm test jira

# Integration tests
npm run test:e2e jira-ticket.e2e-spec

# Manual test
npx ts-node scripts/test-jira-integration.ts
```

## Configuration

See `docs/integrations/jira-integration-guide.md`
```

---

## Quality Checks

### Code Quality

```bash
# Lint check
npm run lint

# Type check
npm run build

# Format check
npm run format:check
```

### Security Checks

- ✅ API credentials in env vars (not hardcoded)
- ✅ Webhook signature validation enabled
- ✅ Multi-tenant isolation tested
- ✅ No sensitive data in logs
- ✅ Input validation on all DTOs

### Performance Checks

- ✅ API response time <500ms (P95)
- ✅ Database queries optimized (indexes on organizationId, jiraIssueKey)
- ✅ Pagination prevents large result sets
- ✅ Webhook processing <100ms

---

## Todo Checklist

- [ ] Run all unit tests - verify >80% coverage
- [ ] Run integration tests (e2e)
- [ ] Manual API testing with cURL/Postman
- [ ] Test real Jira API with test script
- [ ] Test webhook events (ngrok + Jira)
- [ ] Verify multi-tenant isolation
- [ ] Update Swagger documentation
- [ ] Create Jira integration guide
- [ ] Update project changelog
- [ ] Update system architecture docs
- [ ] Create module README
- [ ] Run lint and type checks
- [ ] Verify no security issues
- [ ] Test performance (API response times)
- [ ] Code review with team

---

## Success Criteria

- ✅ All unit tests passing (>80% coverage)
- ✅ All integration tests passing
- ✅ Manual tests complete successfully
- ✅ Real Jira ticket created via test script
- ✅ Webhook events processed correctly
- ✅ Multi-tenant isolation verified
- ✅ Swagger docs accurate and complete
- ✅ Integration guide created
- ✅ Changelog updated
- ✅ No TypeScript errors
- ✅ No lint errors
- ✅ No security vulnerabilities
- ✅ Performance benchmarks met
- ✅ Code reviewed and approved

---

## Deployment Checklist

Before deploying to production:

- [ ] All tests passing
- [ ] Environment variables configured in production
- [ ] Jira webhook configured with production URL
- [ ] Database migration applied
- [ ] API documentation deployed
- [ ] Monitoring alerts configured
- [ ] Error tracking enabled (Sentry)
- [ ] Rate limiting configured
- [ ] Backup strategy verified

---

## Related Files

**Created:**
- `docs/integrations/jira-integration-guide.md`
- `apps/api/src/integrations/jira/README.md`

**Modified:**
- `docs/project-changelog.md`
- `docs/system-architecture.md`

---

## Next Steps

After Phase 06 completion:
1. **Code Review:** Request review from team
2. **QA Testing:** Full regression testing
3. **Deploy to Staging:** Test in staging environment
4. **User Acceptance Testing:** Validate with stakeholders
5. **Production Deployment:** Roll out to production
6. **Monitor:** Watch metrics and logs for issues
7. **Iterate:** Gather feedback and improve

---

## Post-Implementation

### Future Enhancements (Not in Scope)

- Advanced JQL search filters
- Bulk ticket operations
- Custom field mapping (per organization)
- Jira workflow automation triggers
- Analytics dashboard for ticket metrics
- Email notifications on ticket events
- Mobile app integration

### Maintenance

- Monitor Jira API changes (v3 deprecation)
- Update dependencies quarterly
- Review and optimize slow queries
- Audit logs cleanup (archive old logs)
- Security patches as needed
