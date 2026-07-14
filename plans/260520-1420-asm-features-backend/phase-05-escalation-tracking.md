# Phase 05 - Escalation Tracking

**Priority:** P1
**Effort:** 2.5h
**Status:** completed
**Depends on:** Phase 01, Phase 02, Phase 03, Phase 04

## Context Links

- Escalation model: Phase 01 schema (`apps/api/prisma/schema.prisma`)
- JiraTicket: `apps/api/src/integrations/jira/jira-ticket.service.ts`
- SLA Risk: Phase 04 `apps/api/src/modules/sla-risk/`
- Plan overview: `./plan.md`

## Overview

New module `apps/api/src/modules/escalations/` providing:
1. Manual escalation creation (agent/admin trigger)
2. Auto-escalation rules (SLA breach → auto-escalate, pending too long → auto-escalate)
3. Escalation resolution
4. Query endpoints for escalation list and stats

## Directory Structure

```
apps/api/src/modules/escalations/
├── escalations.module.ts
├── escalations.controller.ts          (~100 lines)
├── escalations.service.ts             (~160 lines)
├── auto-escalation.service.ts         (~100 lines)  cron-based auto rules
└── dto/
    ├── create-escalation.dto.ts
    ├── resolve-escalation.dto.ts
    ├── list-escalations-query.dto.ts
    ├── escalation-response.dto.ts
    └── index.ts
```

## Escalation Reasons Enum

```typescript
export enum EscalationReason {
  SLA_BREACH = 'sla_breach',
  PENDING_TOO_LONG = 'pending_too_long',
  MANUAL = 'manual',
  AI_LOW_CONFIDENCE = 'ai_low_confidence',
}
```

## API Endpoints

Base path: `/escalations`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/escalations` | admin, agent, viewer | List escalations with filters |
| POST | `/escalations` | admin, agent | Create manual escalation |
| GET | `/escalations/:id` | admin, agent, viewer | Get escalation detail |
| PATCH | `/escalations/:id/resolve` | admin, agent | Mark resolved |
| GET | `/escalations/stats` | admin, agent, viewer | Escalation counts per ASM/customer |

## DTOs

### CreateEscalationDto

```typescript
export class CreateEscalationDto {
  @IsUUID() ticketId: string;
  @IsIn(Object.values(EscalationReason)) reason: string;
  @IsOptional() @IsString() reasonDetail?: string;
}
```

### ResolveEscalationDto

```typescript
export class ResolveEscalationDto {
  @IsOptional() @IsString() resolutionNote?: string;
}
```

### ListEscalationsQueryDto

```typescript
export class ListEscalationsQueryDto {
  @IsOptional() @IsUUID() ticketId?: string;
  @IsOptional() @IsUUID() asmId?: string;          // tickets assigned to this ASM
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsBoolean() resolved?: boolean;   // filter open vs resolved
  @IsOptional() @Type(() => Number) page?: number;
  @IsOptional() @Type(() => Number) limit?: number;
}
```

## EscalationsService

```typescript
@Injectable()
export class EscalationsService {
  constructor(private prisma: PrismaService, private auditLog: AuditLogService) {}

  async create(dto: CreateEscalationDto, orgId: string, userId: string): Promise<Escalation>
    // 1. Verify ticket belongs to org
    // 2. Get ticket current status for fromStatus
    // 3. Create Escalation record
    // 4. Update JiraTicket status to 'escalated' if not already
    // 5. Audit log

  async list(orgId: string, query: ListEscalationsQueryDto): Promise<PaginatedResult<Escalation>>
    // JOIN with ticket (include customer, asm), filter by resolved/open
    // resolved: resolvedAt IS NULL = open, IS NOT NULL = resolved

  async findOne(id: string, orgId: string): Promise<Escalation>

  async resolve(id: string, dto: ResolveEscalationDto, orgId: string, userId: string): Promise<Escalation>
    // Set resolvedAt = now, resolvedBy = userId
    // Update reasonDetail with resolutionNote appended

  async getStats(orgId: string): Promise<EscalationStats>
    // Count open escalations grouped by: reason, asmId, customerId
}
```

**`create` detail:**

```typescript
async create(dto, orgId, userId) {
  const ticket = await this.prisma.jiraTicket.findFirst({
    where: { id: dto.ticketId, organizationId: orgId },
  });
  if (!ticket) throw new NotFoundException('Ticket not found');

  const fromStatus = ticket.status;

  return this.prisma.$transaction(async (tx) => {
    const escalation = await tx.escalation.create({
      data: {
        organizationId: orgId,
        ticketId: dto.ticketId,
        escalatedBy: userId === 'system-auto' ? null : userId,
        reason: dto.reason,
        reasonDetail: dto.reasonDetail || null,
        fromStatus,
        toStatus: 'escalated',
      },
    });

    // Update ticket status
    if (ticket.status !== 'escalated') {
      await tx.jiraTicket.update({
        where: { id: dto.ticketId },
        data: { status: 'escalated' },
      });
    }

    await this.auditLog.log({ ... });
    return escalation;
  });
}
```

## AutoEscalationService (Background Cron)

Runs every 15 minutes:

```typescript
@Injectable()
export class AutoEscalationService {
  constructor(
    private prisma: PrismaService,
    private escalationsService: EscalationsService,
    private slaRiskService: SlaRiskService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'auto-escalation' })
  async runAutoEscalation() {
    await this.escalateBreachedTickets();
    await this.escalatePendingTooLong();
  }

  private async escalateBreachedTickets() {
    // Find breached tickets not yet escalated
    const tickets = await this.prisma.jiraTicket.findMany({
      where: {
        slaRisk: 'breached',
        status: { notIn: ['done', 'closed', 'escalated'] },
        escalations: { none: { reason: 'sla_breach', resolvedAt: null } },
      },
    });

    for (const t of tickets) {
      try {
        await this.escalationsService.create(
          { ticketId: t.id, reason: EscalationReason.SLA_BREACH },
          t.organizationId,
          'system-auto',
        );
      } catch (e) { /* log, continue */ }
    }
  }

  private async escalatePendingTooLong() {
    // Find tickets pending >72h not escalated
    const cutoff = new Date(Date.now() - 72 * 3600000);
    const tickets = await this.prisma.jiraTicket.findMany({
      where: {
        status: { in: ['open', 'in_progress', 'waiting_customer'] },
        pendingAt: { lte: cutoff },
        escalations: { none: { reason: 'pending_too_long', resolvedAt: null } },
      },
    });

    for (const t of tickets) {
      try {
        await this.escalationsService.create(
          { ticketId: t.id, reason: EscalationReason.PENDING_TOO_LONG,
            reasonDetail: 'Auto-escalated: pending >72h' },
          t.organizationId,
          'system-auto',
        );
      } catch (e) { /* log, continue */ }
    }
  }
}
```

Note: `escalatedBy` is nullable in Phase 01 schema — passing `'system-auto'` as userId triggers `null` path.

## Module Registration

```typescript
@Module({
  imports: [PrismaModule, SlaRiskModule],   // need SlaRiskService for auto-escalation
  controllers: [EscalationsController],
  providers: [EscalationsService, AutoEscalationService, AuditLogService],
  exports: [EscalationsService],
})
export class EscalationsModule {}
```

## Implementation Steps

1. Create `apps/api/src/modules/escalations/` directory
2. Create enum file `escalation-reason.enum.ts`
3. Create DTOs (4 files)
4. Implement `EscalationsService` (~160 lines)
5. Implement `AutoEscalationService` (~100 lines)
6. Implement `EscalationsController` (~100 lines)
7. Create `escalations.module.ts`
8. Export `SlaRiskService` from `SlaRiskModule` (needed by AutoEscalationService)
9. Register in `app.module.ts`
10. Run `npx tsc --noEmit`

## Todo

- [x] Create `EscalationReason` enum
- [x] Create DTO files
- [x] Implement `EscalationsService`
- [x] Implement `AutoEscalationService`
- [x] Implement `EscalationsController`
- [x] Create `escalations.module.ts`
- [x] Register in `app.module.ts`
- [x] TypeScript compiles

## Success Criteria

- `POST /escalations` creates escalation and updates ticket status to 'escalated'
- Auto-escalation runs every 10 min, escalates breached tickets and >72h pending
- `GET /escalations?resolved=false` lists only open escalations
- `GET /escalations/stats` returns counts grouped by reason and ASM

## Risk Assessment

- **Idempotency:** Auto-escalation checks `escalations: { none: { reason: ..., resolvedAt: null } }` to prevent duplicate escalations
- **cascade risk:** Escalation deletes cascade with ticket (correct — ticket is source of truth)
