# Phase 08: Customer Lifecycle Tracking

**Priority**: P2 - Medium
**Status**: Pending
**Estimated Effort**: 1 day
**Dependencies**: Phase 03 (Customer Health)

## Context

HubSpot dan dau ve customer lifecycle. He thong hien tai Customer model chi co isActive (boolean) - khong track trang thai lifecycle.

**Market Reference**: HubSpot Lifecycle Stages, Salesforce Customer Journey.

## Requirements

### Functional
1. Lifecycle stages: prospect, onboarding, active, at_risk, churned, renewed
2. Auto-transitions based on activity:
   - prospect -> onboarding: first ticket created
   - onboarding -> active: 3+ tickets resolved
   - active -> at_risk: health score < 50 for 7+ days
   - at_risk -> churned: no activity 90 days
3. Manual override by admin
4. Lifecycle event history (audit trail)
5. Analytics: stage distribution, transition funnel

## Implementation Steps

### Step 1: Add to Customer model
```prisma
// In Customer:
lifecycleStage   String  @default("active") @map("lifecycle_stage")
lifecycleChangedAt DateTime? @map("lifecycle_changed_at")

model CustomerLifecycleEvent {
  id         String   @id @default(uuid())
  customerId String   @map("customer_id")
  fromStage  String   @map("from_stage")
  toStage    String   @map("to_stage")
  reason     String   // auto/manual + detail
  changedBy  String?  @map("changed_by") // userId or "system"
  createdAt  DateTime @default(now()) @map("created_at")
  customer   Customer @relation(fields: [customerId], references: [id])
  @@index([customerId, createdAt])
  @@map("customer_lifecycle_events")
}
```

### Step 2: Auto-transition logic in CustomerHealthService cron
- After health score refresh, check transition rules
- Create lifecycle event on change

### Step 3: API + Frontend
```
PATCH /api/v1/customers/:id/lifecycle  - Manual stage change
GET   /api/v1/customers/:id/lifecycle-history - Event log
GET   /api/v1/analytics/customers/lifecycle-funnel - Stage distribution
```
- Customers table: lifecycle stage badge
- Customer detail: lifecycle timeline

## Todo List

- [ ] Add lifecycleStage to Customer + CustomerLifecycleEvent model
- [ ] Run prisma migrate
- [ ] Add auto-transition rules in health scorer cron
- [ ] Add manual transition endpoint
- [ ] Add lifecycle history endpoint
- [ ] Add lifecycle funnel analytics
- [ ] Update Customers table with stage badge
- [ ] Test: auto-transitions trigger correctly

## Success Criteria
- Every customer has lifecycle stage
- Auto-transitions based on health + activity
- Full audit trail of stage changes
- Funnel analytics for management visibility
