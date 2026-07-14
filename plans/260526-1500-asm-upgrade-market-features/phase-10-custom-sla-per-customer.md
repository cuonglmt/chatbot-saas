# Phase 10: Custom SLA per Customer

**Priority**: P3 - Low
**Status**: Pending
**Estimated Effort**: 0.5 day
**Dependencies**: Phase 01 (Business Hours), Phase 09 (Pause/Resume)

## Context

Enterprise feature. Hien tai SLA chi theo tier (strategic=4h, key=8h, etc.). Mot so khach hang VIP can custom targets khac voi tier mac dinh.

## Requirements

### Functional
1. Override SLA targets per customer (optional)
2. If customer has custom SLA -> use it; else -> use tier default
3. Admin can set custom RT/FRT per customer
4. Display custom SLA in customer detail

## Implementation Steps

### Step 1: Add to Customer model
```prisma
// In Customer:
customFrtMinutes Int? @map("custom_frt_minutes") // override tier FRT
customRtMinutes  Int? @map("custom_rt_minutes")  // override tier RT
```

### Step 2: Update SlaRiskService
```typescript
calculateRisk(ticket, tier, customer?) {
  const rtTarget = customer?.customRtMinutes ?? TIER_RT_MINUTES[tier];
  const frtTarget = customer?.customFrtMinutes ?? TIER_FRT_MINUTES[tier];
  // rest of calculation unchanged
}
```

### Step 3: Update SlaBreachUpdater
- Load customer with custom SLA fields
- Pass to calculateRisk()

### Step 4: API + Frontend
- Customer edit form: optional custom SLA fields
- Customer detail: show custom SLA if set, else "Using tier default"
- SLA Risk countdowns: use correct target per customer

## Todo List

- [ ] Add customFrtMinutes and customRtMinutes to Customer model
- [ ] Run prisma migrate
- [ ] Update SlaRiskService to accept customer override
- [ ] Update SlaBreachUpdater to load customer SLA
- [ ] Add custom SLA fields to customer edit form
- [ ] Display custom SLA in customer detail
- [ ] Test: custom SLA overrides tier default

## Success Criteria
- Customer with custom SLA uses custom targets
- Customer without custom SLA falls back to tier default
- Custom SLA visible in customer detail and SLA risk views
