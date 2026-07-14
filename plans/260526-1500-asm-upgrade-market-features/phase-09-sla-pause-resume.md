# Phase 09: SLA Pause/Resume

**Priority**: P3 - Low
**Status**: Complete
**Estimated Effort**: 1 day
**Dependencies**: Phase 01 (Business Hours)

## Context

Salesforce va ServiceNow ho tro SLA pause. Hien tai SLA timer chay lien tuc - khong co cach pause khi cho khach hang phan hoi hoac trong cac truong hop dac biet.

## Requirements

### Functional
1. Pause SLA timer on specific events:
   - Ticket status -> "waiting_customer" (auto-pause)
   - Manual pause by agent with reason
2. Resume when customer responds or agent resumes manually
3. Track total paused duration per ticket
4. SLA calculation excludes paused time

## Implementation Steps

### Step 1: Add Prisma model
```prisma
model SlaPause {
  id        String    @id @default(uuid())
  ticketId  String    @map("ticket_id")
  reason    String    // waiting_customer, holiday, manual
  pausedAt  DateTime  @default(now()) @map("paused_at")
  resumedAt DateTime? @map("resumed_at")
  pausedBy  String?   @map("paused_by") // userId or "system"
  ticket    JiraTicket @relation(fields: [ticketId], references: [id])
  @@index([ticketId, resumedAt])
  @@map("sla_pauses")
}

// In JiraTicket, add:
totalPausedMinutes Int @default(0) @map("total_paused_minutes")
isPaused           Boolean @default(false) @map("is_paused")
```

### Step 2: Update SlaRiskService.calculateRisk()
- Subtract totalPausedMinutes from elapsed time
- If ticket isPaused, freeze risk level (don't change)

### Step 3: Auto-pause on status change
- When JiraTicket.status -> "waiting_customer": create SlaPause, set isPaused=true
- When status changes from "waiting_customer": resume, calculate paused minutes

### Step 4: API
```
POST /api/v1/sla-pauses/:ticketId/pause   - Manual pause (with reason)
POST /api/v1/sla-pauses/:ticketId/resume   - Manual resume
GET  /api/v1/sla-pauses/:ticketId          - Pause history
```

### Step 5: Frontend
- Ticket detail: Pause/Resume button
- Pause indicator badge on ticket card
- Pause history in ticket timeline

## Todo List

- [x] Add SlaPause model + isPaused/totalPausedMinutes to JiraTicket
- [x] Run prisma migrate
- [x] Update SlaRiskService to subtract paused time
- [x] Auto-pause on "waiting_customer" status
- [x] Auto-resume on status change from "waiting_customer"
- [x] Add manual pause/resume endpoints
- [x] Add pause indicator in ticket UI
- [x] Test: SLA timer stops during pause

## Success Criteria
- SLA timer pauses when ticket in "waiting_customer"
- Total paused time excluded from SLA calculation
- Manual pause/resume available for agents
- Pause history tracked per ticket
