# Phase 01 - Database Schema Changes

**Priority:** P1 (blocker for all phases)
**Effort:** 3h
**Status:** pending

## Context Links

- Schema: `apps/api/prisma/schema.prisma`
- Plan overview: `./plan.md`

## Overview

Add `Customer` model, `Escalation` model, and new fields to `JiraTicket`, `KnowledgeBase`, `User`, and `ChatwootContact`.

## New Model: Customer

```prisma
model Customer {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  asmId          String?  @map("asm_id") @db.Uuid        // FK User (ASM)

  // Identity
  name           String
  code           String?                                  // internal code (optional)
  email          String?
  phone          String?

  // Tier (drives SLA targets)
  tier           String   @default("medium")             // strategic|key|medium|small
  isVip          Boolean  @default(false) @map("is_vip")

  // Settings / notes
  notes          String?  @db.Text
  metadata       Json     @default("{}")

  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz
  isActive       Boolean  @default(true) @map("is_active")

  // Relations
  organization   Organization      @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  asm            User?             @relation("CustomerAsm", fields: [asmId], references: [id], onDelete: SetNull)
  contacts       ChatwootContact[]
  jiraTickets    JiraTicket[]
  knowledgeBase  KnowledgeBase[]

  @@unique([organizationId, code], name: "unique_org_customer_code")
  @@index([organizationId])
  @@index([asmId])
  @@index([tier])
  @@index([isVip])
  @@map("customers")
}
```

## New Model: Escalation

```prisma
model Escalation {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  ticketId       String   @map("ticket_id") @db.Uuid        // FK JiraTicket

  // Who / when / why
  escalatedBy    String?  @map("escalated_by") @db.Uuid     // FK User (nullable = auto)
  escalatedAt    DateTime @default(now()) @map("escalated_at") @db.Timestamptz
  reason         String                                      // sla_breach|pending_too_long|manual|ai_low_confidence
  reasonDetail   String?  @map("reason_detail") @db.Text

  // State
  fromStatus     String   @map("from_status")               // open|in_progress|waiting_customer
  toStatus       String   @map("to_status")                 // escalated
  resolvedAt     DateTime? @map("resolved_at") @db.Timestamptz
  resolvedBy     String?  @map("resolved_by") @db.Uuid

  // Metadata
  metadata       Json     @default("{}")
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz

  // Relations
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  ticket         JiraTicket   @relation(fields: [ticketId], references: [id], onDelete: Cascade)
  escalatedByUser User?       @relation("EscalatedByUser", fields: [escalatedBy], references: [id])
  resolvedByUser  User?       @relation("ResolvedByUser", fields: [resolvedBy], references: [id])

  @@index([organizationId])
  @@index([ticketId])
  @@index([escalatedAt(sort: Desc)])
  @@index([reason])
  @@map("escalations")
}
```

## Modifications to Existing Models

### JiraTicket — add fields

```prisma
// New fields to add:
customerId      String?  @map("customer_id") @db.Uuid      // FK Customer
asmId           String?  @map("asm_id") @db.Uuid           // FK User (ASM)
module          String?                                     // COS|STM|SWM|default
issueCategory   String?  @map("issue_category")            // Bug|Hướng dẫn|Yêu cầu|Khác
issueSubCategory String? @map("issue_sub_category")        // Logic|Sync|Data|Permission|Upload|API
slaRisk         String?  @map("sla_risk")                  // on_track|at_risk|breached
slaBreachAt     DateTime? @map("sla_breach_at") @db.Timestamptz
pendingAt       DateTime? @map("pending_at") @db.Timestamptz // when ticket entered waiting state

// New relations:
customer        Customer? @relation(fields: [customerId], references: [id])
asm             User?     @relation("TicketAsm", fields: [asmId], references: [id])
escalations     Escalation[]

// New indexes:
@@index([customerId])
@@index([asmId])
@@index([module])
@@index([issueCategory])
@@index([slaRisk])
```

### KnowledgeBase — add customerId

```prisma
customerId      String?  @map("customer_id") @db.Uuid      // customer-scoped KB
customer        Customer? @relation(fields: [customerId], references: [id])

@@index([customerId])
```

### ChatwootContact — add customerId

```prisma
customerId      String?  @map("customer_id") @db.Uuid      // link to Customer
customer        Customer? @relation(fields: [customerId], references: [id])

@@index([customerId])
```

### User — add reverse relations (no new columns)

```prisma
// Add to existing User relations block:
managedCustomers  Customer[]  @relation("CustomerAsm")
assignedTickets   JiraTicket[] @relation("TicketAsm")
escalationsRaised Escalation[] @relation("EscalatedByUser")
escalationsResolved Escalation[] @relation("ResolvedByUser")
```

### Organization — add reverse relations

```prisma
customers     Customer[]
escalations   Escalation[]
```

## Implementation Steps

1. Open `apps/api/prisma/schema.prisma`
2. Add `Customer` model after `Department`
3. Add `Escalation` model after `SlaTracking`
4. Modify `JiraTicket` — add 8 new fields + 2 new relations + indexes
5. Modify `KnowledgeBase` — add `customerId` field + relation + index
6. Modify `ChatwootContact` — add `customerId` field + relation + index
7. Modify `User` — add reverse relation fields (no new DB columns)
8. Modify `Organization` — add `customers` and `escalations` reverse relations
9. Run `cd /Users/thuclesy/chatbot-saas/apps/api && npx prisma migrate dev --name asm_features`
10. Run `npx prisma generate`
11. Verify compile: `npx tsc --noEmit`

## Todo

- [ ] Add `Customer` model to schema
- [ ] Add `Escalation` model to schema
- [ ] Add new fields to `JiraTicket`
- [ ] Add `customerId` to `KnowledgeBase`
- [ ] Add `customerId` to `ChatwootContact`
- [ ] Add reverse relations to `User` and `Organization`
- [ ] Run Prisma migration
- [ ] Run `prisma generate`
- [ ] Verify TypeScript compiles

## Success Criteria

- Migration runs without errors
- `npx tsc --noEmit` passes
- `Customer`, `Escalation` tables exist in DB
- All new columns present on `jira_tickets`, `knowledge_base`, `chatwoot_contacts`

## Risk Assessment

- **Breaking:** New nullable FKs — safe, no existing rows affected
- **Migration risk:** Schema unique constraint `unique_org_customer_code` — safe since table is new
- **Existing code:** `JiraTicket` Prisma type gains optional fields — existing code still compiles
