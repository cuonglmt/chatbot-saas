# Phase 01: Business Hours SLA

**Priority**: P0 - Critical
**Status**: Complete
**Estimated Effort**: 1-2 days
**Dependencies**: None

## Context

SLA hien tai tinh 24/7, khong loai tru ngoai gio lam viec. Day la tinh nang "table stakes" - tat ca cac he thong ASM deu co.

**Market Reference**: Salesforce, Zendesk, ServiceNow deu ho tro business hours + holidays.

## Key Insights

- SlaPolicy model DA CO field `businessHours` (JSON) va `escalateBufferMinutes`
- SlaPolicy DA CO default business hours: Mon-Fri 09:00-18:00, Sat 09:00-13:00 (Asia/Ho_Chi_Minh)
- SlaRiskService CHUA su dung businessHours - dang tinh 24/7
- Can: integrate businessHours vao calculateRisk() va SlaBreachUpdaterService

## Requirements

### Functional
1. SLA chi tinh trong business hours (loai tru ngoai gio, cuoi tuan, ngay le)
2. Admin co the cau hinh business hours per SLA Policy
3. Holidays configurable per organization
4. SLA timer pause ngoai gio, resume khi vao gio

### Non-Functional
- Performance: calculateRisk() phai < 5ms per ticket
- Backward compatible: tickets cu van tinh dung

## Architecture

### Data Flow
```
SlaRiskService.calculateRisk(ticket, tier)
  |-> getBusinessHoursConfig(orgId) // from SlaPolicy or org default
  |-> calculateBusinessMinutesElapsed(timeRaised, now, config)
  |-> compare vs tier RT target
  |-> return risk level
```

### Business Hours Calculation Logic
```
Input: startTime, endTime, businessHoursConfig
Output: businessMinutesElapsed (only counting in-hours time)

Algorithm:
1. For each day between start and end:
   a. Check if day is a holiday -> skip
   b. Get schedule for day-of-week
   c. If disabled -> skip
   d. Calculate overlap between [dayStart, dayEnd] and [scheduleStart, scheduleEnd]
   e. Sum all overlaps
```

## Related Code Files

### Files to Modify
- `apps/api/src/modules/sla-risk/sla-risk.service.ts` - Add business hours to calculateRisk()
- `apps/api/src/modules/sla-risk/sla-breach-updater.service.ts` - Use new calculation
- `apps/api/src/modules/sla-policies/sla-policies.service.ts` - Holiday management
- `apps/api/prisma/schema.prisma` - Add Holiday model

### Files to Create
- `apps/api/src/modules/sla-risk/business-hours.util.ts` - Pure function for business hours math

## Implementation Steps

### Step 1: Create business-hours.util.ts
Pure utility functions (easy to test):
```typescript
interface BusinessHoursConfig {
  timezone: string;
  schedule: Record<string, { enabled: boolean; start: string; end: string }>;
  holidays: string[]; // ISO date strings
}

function calculateBusinessMinutes(
  startTime: Date,
  endTime: Date,
  config: BusinessHoursConfig
): number;

function calculateBreachAt(
  startTime: Date,
  targetMinutes: number,
  config: BusinessHoursConfig
): Date;
```

### Step 2: Add Holiday model to Prisma
```prisma
model Holiday {
  id             String   @id @default(uuid())
  organizationId String   @map("organization_id")
  date           DateTime @db.Date
  name           String
  recurring      Boolean  @default(false) // yearly recurring
  organization   Organization @relation(fields: [organizationId], references: [id])
  @@unique([organizationId, date])
  @@map("holidays")
}
```

### Step 3: Update SlaRiskService.calculateRisk()
- Load businessHours from org's default SlaPolicy
- Load holidays from Holiday table
- Use `calculateBusinessMinutes()` instead of raw elapsed time
- Use `calculateBreachAt()` for slaBreachAt timestamp

### Step 4: Update SlaBreachUpdaterService
- Batch-load business hours config per org (cache)
- Pass config to calculateRisk()

### Step 5: Add Holiday CRUD endpoints
```
GET    /api/v1/sla-policies/holidays
POST   /api/v1/sla-policies/holidays
DELETE /api/v1/sla-policies/holidays/:id
```

### Step 6: Frontend - SLA Settings page
- Holiday management UI in Settings or SLA page
- Business hours editor (per-day schedule)

## Todo List

- [x] Create `business-hours.util.ts` with calculateBusinessMinutes() and calculateBreachAt()
- [x] Write unit tests for business hours util (edge cases: overnight, holidays, weekends)
- [x] Add Holiday model to Prisma schema
- [x] Run prisma migrate
- [x] Update SlaRiskService to use business hours
- [x] Update SlaBreachUpdaterService to cache business hours config
- [x] Add Holiday CRUD endpoints to SlaPoliciesController
- [ ] (Deferred) Add Holiday management UI to frontend SLA settings
- [x] Test: verify SLA calculations exclude non-business hours
- [x] Test: verify breachAt timestamp accounts for business hours

## Success Criteria
- SLA timer only ticks during business hours
- Business hours configurable per SLA Policy
- Holidays configurable per organization
- breachAt timestamp accurate with business hours
- Backward compatible with existing data

## Risk Assessment
- **Low Risk**: Pure math function, well-defined input/output
- **Edge Case**: Ticket raised on Friday 17:30 - should breach timer start Monday 09:00
- **Migration**: Existing slaBreachAt values need recalculation after deploy
