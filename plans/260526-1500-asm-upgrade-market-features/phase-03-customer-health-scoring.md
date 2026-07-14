# Phase 03: Customer Health Scoring

**Priority**: P1 - High
**Status**: Pending
**Estimated Effort**: 2 days
**Dependencies**: None

## Context

Chi HubSpot va Salesforce co customer health scoring tot. Day la tinh nang giup chuyen tu "reactive" sang "proactive" - phat hien khach hang co van de TRUOC khi ho escalate.

**Market Reference**: HubSpot Customer Health Score, Salesforce Health Cloud.

## Key Insights

- Customer model da co: tier, isVip, asmId, relations to tickets/contacts
- JiraTicket da co: slaRisk, slaBreachAt, status, issueCategory
- Analytics da co: by-customer aggregation, top-worst-customers
- Can: composite score tu ticket frequency, SLA breaches, escalations, response quality

## Requirements

### Functional
1. Health score 0-100 per customer, computed daily
2. Health status: healthy (>=80), warning (50-79), critical (<50)
3. Score factors: ticket volume trend, SLA compliance, escalation rate, resolution speed, CSAT (future)
4. Health trend: score over time (last 30/60/90 days)
5. Alert: notify ASM when customer drops to "critical"

### Non-Functional
- Score refresh: daily cron (midnight) + on-demand recalculation
- Historical scores stored for trend analysis
- Lightweight: no ML, pure weighted formula

## Architecture

### Health Score Formula
```
Weights (total = 100):
1. SLA Compliance (30%): % tickets met SLA in last 30 days
   - 100% compliance = 30 points
   - 80% = 24, 50% = 15, 0% = 0

2. Ticket Volume Trend (20%): compare last 30d vs previous 30d
   - Decreasing = 20 points (good)
   - Stable (+-10%) = 15 points
   - Increasing >20% = 5 points (bad signal)

3. Escalation Rate (20%): % tickets escalated in last 30d
   - 0% = 20 points
   - <10% = 15 points
   - <30% = 10 points
   - >30% = 0 points

4. Resolution Speed (15%): avg resolution time vs tier target
   - Under target = 15 points
   - Within 1.5x target = 10 points
   - Over 1.5x = 5 points
   - Over 2x = 0 points

5. Recency (15%): days since last ticket
   - No tickets in 30d = 15 points (stable)
   - Last ticket 7-30d ago = 12 points
   - Last ticket 3-7d ago = 8 points
   - Last ticket <3d ago = 5 points (active issues)
```

## Related Code Files

### Files to Modify
- `apps/api/prisma/schema.prisma` - Add CustomerHealthScore model
- `apps/api/src/modules/customers/customers.service.ts` - Include health in findById
- `apps/api/src/modules/customers/customers.controller.ts` - Health endpoints
- `apps/api/src/modules/analytics/analytics-sla.service.ts` - Reuse compliance calc
- `apps/web/src/routes/_authenticated/customers.tsx` - Health badge in table
- `apps/web/src/routes/_authenticated/dashboard.tsx` - Health summary widget

### Files to Create
- `apps/api/src/modules/customer-health/customer-health.service.ts`
- `apps/api/src/modules/customer-health/customer-health.controller.ts`
- `apps/api/src/modules/customer-health/customer-health.module.ts`
- `apps/api/src/modules/customer-health/health-calculator.util.ts`

## Implementation Steps

### Step 1: Add Prisma model
```prisma
model CustomerHealthScore {
  id             String   @id @default(uuid())
  organizationId String   @map("organization_id")
  customerId     String   @map("customer_id")
  score          Int      // 0-100
  status         String   // healthy, warning, critical
  factors        Json     // { slaCompliance: 28, ticketTrend: 15, ... }
  calculatedAt   DateTime @map("calculated_at")

  organization   Organization @relation(fields: [organizationId], references: [id])
  customer       Customer     @relation(fields: [customerId], references: [id])

  @@index([customerId, calculatedAt])
  @@index([organizationId, status])
  @@map("customer_health_scores")
}
```

Also add to Customer model:
```prisma
// In Customer:
healthScore    Int?     @map("health_score")     // latest cached score
healthStatus   String?  @map("health_status")    // healthy/warning/critical
healthScores   CustomerHealthScore[]
```

### Step 2: Create health-calculator.util.ts
Pure function, easy to test:
```typescript
interface HealthInput {
  totalTickets30d: number;
  totalTicketsPrev30d: number;
  slaMet30d: number;
  slaTotal30d: number;
  escalated30d: number;
  avgResolutionMinutes: number;
  tierTargetMinutes: number;
  daysSinceLastTicket: number | null;
}

function calculateHealthScore(input: HealthInput): {
  score: number;
  status: 'healthy' | 'warning' | 'critical';
  factors: Record<string, number>;
};
```

### Step 3: Create CustomerHealthService
- `calculateForCustomer(customerId, orgId)` - single customer
- `calculateForAll(orgId)` - batch all customers
- `getHistory(customerId, days)` - trend data
- `getSummary(orgId)` - counts by status

### Step 4: Add cron job
```typescript
@Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { name: 'customer-health-scorer' })
async refreshAllScores() {
  const orgs = await this.prisma.organization.findMany();
  for (const org of orgs) {
    await this.calculateForAll(org.id);
  }
}
```

### Step 5: API endpoints
```
GET /api/v1/customer-health/summary           - Counts by status
GET /api/v1/customer-health/:customerId       - Current score + factors
GET /api/v1/customer-health/:customerId/trend - Score history (30/60/90d)
POST /api/v1/customer-health/refresh          - Manual recalculation
```

### Step 6: Frontend integration
- Customers table: health badge (green/yellow/red dot + score)
- Customer detail: health card with factor breakdown (radar chart)
- Dashboard: "Customer Health" summary card (X healthy, Y warning, Z critical)
- Executive section: customers at risk list

## Todo List

- [ ] Add CustomerHealthScore model to Prisma schema
- [ ] Add healthScore/healthStatus to Customer model
- [ ] Run prisma migrate
- [ ] Create health-calculator.util.ts with pure scoring function
- [ ] Write unit tests for calculator (edge cases: no tickets, all breached, etc.)
- [ ] Create CustomerHealthService with batch + single calculation
- [ ] Add daily cron job for score refresh
- [ ] Add API endpoints (summary, detail, trend, refresh)
- [ ] Register CustomerHealthModule in AppModule
- [ ] Update Customers table with health badge
- [ ] Add health summary to Dashboard
- [ ] Test: verify scores reflect actual customer status

## Success Criteria
- Every customer has a health score (0-100)
- Score refreshes daily + on-demand
- Dashboard shows health distribution
- ASMs can see which customers need attention
- Score factors are transparent and actionable

## Risk Assessment
- **Low Risk**: Pure calculation, no external dependencies
- **Edge Case**: New customer with 0 tickets - default to "healthy" (score 85)
- **Calibration**: May need to adjust weights after observing real data
