# Phase 05: CSAT/NPS Tracking

**Priority**: P1 - High
**Status**: Pending
**Estimated Effort**: 1.5 days
**Dependencies**: None

## Context

Tat ca he thong ASM deu co CSAT/NPS. Hien tai SlaTracking model DA CO fields `csatScore` va `csatFeedback` nhung CHUA duoc su dung.

**Market Reference**: Zendesk (auto CSAT after resolve), Freshdesk (happiness ratings), Intercom (in-conversation surveys).

## Key Insights

- SlaTracking.csatScore va csatFeedback da ton tai nhung empty
- Chatwoot co the gui surveys qua API
- Approach: internal CSAT system - ASM gui survey link sau khi resolve ticket, khach hang danh gia qua web form

## Requirements

### Functional
1. Auto-send CSAT survey khi ticket resolve (configurable delay)
2. Survey form: 1-5 stars + optional feedback text
3. NPS question: "Muc do hai long voi dich vu?" (1-10 scale)
4. CSAT analytics: overall score, by ASM, by tier, by category, trend
5. Individual ticket CSAT in ticket detail view

### Non-Functional
- Survey link: public URL (no auth required)
- Survey expiry: 7 days after send
- One response per ticket

## Architecture

### Flow
```
Ticket resolved
  |-> (delay 30min) CsatService.createSurvey(ticketId)
  |-> Save CsatSurvey record (status: pending)
  |-> Send notification/email with survey link
  |-> Customer opens: /survey/:token (public route)
  |-> Submit: CsatService.submitResponse(token, score, feedback)
  |-> Update SlaTracking.csatScore
```

## Related Code Files

### Files to Modify
- `apps/api/prisma/schema.prisma` - Add CsatSurvey model
- `apps/api/src/app.module.ts` - Register CsatModule
- `apps/api/src/modules/analytics/analytics-sla.service.ts` - Add CSAT analytics
- `apps/web/src/routes/_authenticated/dashboard.tsx` - CSAT widget

### Files to Create
- `apps/api/src/modules/csat/csat.service.ts`
- `apps/api/src/modules/csat/csat.controller.ts` (authenticated endpoints)
- `apps/api/src/modules/csat/csat-public.controller.ts` (public survey form)
- `apps/api/src/modules/csat/csat.module.ts`
- `apps/web/src/routes/survey.$token.tsx` (public survey page)

## Implementation Steps

### Step 1: Prisma model
```prisma
model CsatSurvey {
  id             String    @id @default(uuid())
  organizationId String    @map("organization_id")
  ticketId       String    @map("ticket_id")
  token          String    @unique // random token for public URL
  csatScore      Int?      @map("csat_score")      // 1-5
  npsScore       Int?      @map("nps_score")        // 1-10
  feedback       String?
  status         String    @default("pending")       // pending, completed, expired
  sentAt         DateTime  @default(now()) @map("sent_at")
  respondedAt    DateTime? @map("responded_at")
  expiresAt      DateTime  @map("expires_at")

  organization   Organization @relation(fields: [organizationId], references: [id])
  ticket         JiraTicket   @relation(fields: [ticketId], references: [id])

  @@index([token])
  @@index([organizationId, status])
  @@map("csat_surveys")
}
```

### Step 2: CsatService
```typescript
@Injectable()
export class CsatService {
  async createSurvey(ticketId: string, orgId: string): Promise<CsatSurvey>;
  async submitResponse(token: string, csatScore: number, npsScore?: number, feedback?: string): Promise<void>;
  async getSurveyByToken(token: string): Promise<CsatSurvey | null>;
  async getForTicket(ticketId: string): Promise<CsatSurvey | null>;
  async getAnalytics(orgId: string, query: AnalyticsQuery): Promise<CsatAnalytics>;
  // Analytics: avgCsat, avgNps, responseRate, byAsm, byTier, trend
}
```

### Step 3: Public survey endpoint (no auth)
```
GET  /api/v1/survey/:token     - Get survey info (ticket summary, org name)
POST /api/v1/survey/:token     - Submit response
```

### Step 4: Authenticated endpoints
```
GET  /api/v1/csat/analytics    - CSAT/NPS analytics (admin/agent)
GET  /api/v1/csat/ticket/:id   - CSAT for specific ticket
POST /api/v1/csat/send/:ticketId - Manually send survey
```

### Step 5: Auto-trigger on ticket resolve
- In JiraWebhookService or JiraTicketService: when status -> "done"/"closed"
- Create survey with 30min delay (Bull queue job)

### Step 6: Frontend
- Public survey page: `/survey/:token` - simple star rating + text area
- Dashboard: CSAT score card (avg score, response rate)
- Ticket detail: CSAT badge if submitted
- Analytics: CSAT trend chart, by ASM breakdown

## Todo List

- [ ] Add CsatSurvey model to Prisma schema
- [ ] Run prisma migrate
- [ ] Create CsatService with survey creation + response handling
- [ ] Create public CsatController (no auth, token-based)
- [ ] Create authenticated CsatController for analytics
- [ ] Register CsatModule in AppModule
- [ ] Create public survey page (React)
- [ ] Add auto-trigger on ticket resolution
- [ ] Add CSAT analytics (avg score, by ASM, trend)
- [ ] Add CSAT widget to Dashboard
- [ ] Test: survey creation, submission, expiry
- [ ] Test: analytics accuracy

## Success Criteria
- Survey auto-sent when ticket resolves
- Public survey form accessible via token
- CSAT/NPS scores tracked per ticket
- Analytics show trends and breakdowns
- Response rate tracked

## Risk Assessment
- **Low Risk**: Standard survey pattern
- **Email**: Survey link delivery depends on notification system (Phase 04) or manual
- **Spam**: Rate limit survey submissions, one response per token
