# Phase 04 - SLA Risk Engine

**Priority:** P1
**Effort:** 3.5h
**Status:** pending
**Depends on:** Phase 01, Phase 02, Phase 03

## Context Links

- SLA policies service: `apps/api/src/modules/sla-policies/sla-policies.service.ts`
- JiraTicket model: `apps/api/prisma/schema.prisma`
- Plan overview: `./plan.md`

## Overview

New module `apps/api/src/modules/sla-risk/` providing:
1. Real-time SLA countdown calculation (time remaining before breach per ticket)
2. SLA risk classification (on_track / at_risk / breached)
3. Pending ticket aging detection (12-24h, 1-2d, 2-3d, >3d)
4. Periodic background job to refresh `slaRisk` + `slaBreachAt` on JiraTickets
5. SLA by customer tier (different targets per tier)

## Directory Structure

```
apps/api/src/modules/sla-risk/
├── sla-risk.module.ts
├── sla-risk.controller.ts        (~80 lines)
├── sla-risk.service.ts           (~150 lines)  core calculation
├── sla-breach-updater.service.ts (~100 lines)  background cron job
└── dto/
    ├── sla-risk-query.dto.ts
    ├── sla-countdown-response.dto.ts
    └── index.ts
```

## SLA Targets by Customer Tier

Tier-based SLA targets (resolution time in hours):

| Tier | FRT (min) | RT (hours) | SLA Policy |
|------|-----------|------------|------------|
| strategic | 15 | 4h | VIP SLA |
| key | 30 | 8h | High SLA |
| medium | 60 | 24h | Standard SLA |
| small | 240 | 72h | Basic SLA |

The system resolves targets using this priority chain:
1. If ticket has a `customerId` → get `customer.tier` → map to minutes
2. Fallback to `SlaTracking.frtTarget` / `rtTarget` (from conversation SLA)
3. Fallback to org default SLA policy

## Core Logic: SlaRiskService

```typescript
@Injectable()
export class SlaRiskService {
  constructor(private prisma: PrismaService) {}

  // Tier-based RT targets (minutes)
  private readonly TIER_RT_MINUTES: Record<string, number> = {
    strategic: 240,   // 4h
    key: 480,         // 8h
    medium: 1440,     // 24h
    small: 4320,      // 72h
  };

  private readonly TIER_FRT_MINUTES: Record<string, number> = {
    strategic: 15,
    key: 30,
    medium: 60,
    small: 240,
  };

  // Calculate SLA status for a single ticket
  calculateRisk(ticket: JiraTicket & { customer?: Customer }): SlaRiskResult {
    const now = new Date();
    const tier = ticket.customer?.tier || 'medium';
    const rtMinutes = this.TIER_RT_MINUTES[tier] ?? 1440;

    const raisedAt = ticket.timeRaised;
    const resolvedAt = ticket.timeCompleted;

    if (resolvedAt || ['done', 'closed'].includes(ticket.status)) {
      return { risk: 'resolved', minutesRemaining: null, breachAt: null };
    }

    const elapsedMs = now.getTime() - raisedAt.getTime();
    const targetMs = rtMinutes * 60 * 1000;
    const remainingMs = targetMs - elapsedMs;
    const remainingMinutes = Math.round(remainingMs / 60000);
    const breachAt = new Date(raisedAt.getTime() + targetMs);

    let risk: 'on_track' | 'at_risk' | 'breached';
    if (remainingMs < 0) {
      risk = 'breached';
    } else if (remainingMs < 2 * 60 * 60 * 1000) {  // <2h remaining
      risk = 'at_risk';
    } else {
      risk = 'on_track';
    }

    return { risk, minutesRemaining: remainingMinutes, breachAt };
  }

  // Pending aging bucket
  getPendingAgingBucket(ticket: JiraTicket): PendingAgingBucket {
    const pendingAt = ticket.pendingAt || ticket.timeRaised;
    const hoursAgo = (Date.now() - pendingAt.getTime()) / 3600000;

    if (hoursAgo >= 72) return '>3d';
    if (hoursAgo >= 48) return '2-3d';
    if (hoursAgo >= 24) return '1-2d';
    if (hoursAgo >= 12) return '12-24h';
    return 'fresh';
  }

  // Get SLA countdown for multiple tickets
  async getCountdowns(orgId: string, query: SlaRiskQueryDto): Promise<SlaCountdownResponse[]>

  // Get pending aging summary
  async getPendingAgingSummary(orgId: string): Promise<PendingAgingSummary>

  // Get SLA risk counts
  async getRiskCounts(orgId: string): Promise<SlaRiskCounts>
}
```

## SlaBreachUpdaterService (Background Cron)

Runs every 10 minutes, updates `slaRisk` and `slaBreachAt` on active tickets:

```typescript
@Injectable()
export class SlaBreachUpdaterService {
  constructor(
    private prisma: PrismaService,
    private slaRiskService: SlaRiskService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'sla-breach-updater' })
  async updateTicketRiskFields() {
    // Fetch open/in-progress tickets with customer data
    const tickets = await this.prisma.jiraTicket.findMany({
      where: { status: { notIn: ['done', 'closed'] } },
      include: { customer: { select: { tier: true } } },
    });

    // Batch update slaRisk + slaBreachAt
    for (const ticket of tickets) {
      const { risk, breachAt } = this.slaRiskService.calculateRisk(ticket as any);
      if (risk !== ticket.slaRisk || breachAt?.toISOString() !== ticket.slaBreachAt?.toISOString()) {
        await this.prisma.jiraTicket.update({
          where: { id: ticket.id },
          data: { slaRisk: risk === 'resolved' ? null : risk, slaBreachAt: breachAt },
        });
      }
    }
  }
}
```

## API Endpoints

Base path: `/sla-risk`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/sla-risk/countdowns` | admin, agent, viewer | SLA countdown list (at_risk/breached tickets) |
| GET | `/sla-risk/pending-aging` | admin, agent, viewer | Pending aging summary |
| GET | `/sla-risk/counts` | admin, agent, viewer | Risk count breakdown |
| GET | `/sla-risk/tier-targets` | admin, agent, viewer | SLA targets by customer tier |

### GET /sla-risk/countdowns

Query params: `asmId?`, `customerId?`, `tier?`, `riskLevel?` (at_risk|breached)

Response:
```json
{
  "data": [
    {
      "ticketId": "uuid",
      "jiraIssueKey": "AM-123",
      "summary": "[Customer A] Lỗi đồng bộ",
      "customerName": "Customer A",
      "customerTier": "strategic",
      "asmName": "Nguyen Van A",
      "slaRisk": "at_risk",
      "minutesRemaining": 87,
      "breachAt": "2026-05-20T16:00:00Z",
      "timeRaised": "2026-05-20T12:00:00Z"
    }
  ],
  "total": 8
}
```

### GET /sla-risk/pending-aging

Response:
```json
{
  "buckets": {
    ">3d": 5,
    "2-3d": 7,
    "1-2d": 9,
    "12-24h": 14
  },
  "tickets": [/* top 20 oldest pending tickets */]
}
```

### GET /sla-risk/counts

Response:
```json
{
  "on_track": 45,
  "at_risk": 8,
  "breached": 12,
  "pending_too_long": 14
}
```

## DTOs

### SlaRiskQueryDto

```typescript
export class SlaRiskQueryDto {
  @IsOptional() @IsUUID() asmId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsIn(['strategic','key','medium','small']) tier?: string;
  @IsOptional() @IsIn(['on_track','at_risk','breached']) riskLevel?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Max(100) limit?: number;
}
```

## Implementation Steps

1. Create `apps/api/src/modules/sla-risk/` directory
2. Create DTOs (3 files)
3. Implement `SlaRiskService` — pure calculation logic + 4 query methods
4. Implement `SlaBreachUpdaterService` — cron job (keep <100 lines, batch update)
5. Implement `SlaRiskController` — 4 GET endpoints (~80 lines)
6. Create `sla-risk.module.ts`
7. Register in `app.module.ts`
8. Run `npx tsc --noEmit`

## Todo

- [ ] Create DTO files
- [ ] Implement `SlaRiskService` (calculation + query methods)
- [ ] Implement `SlaBreachUpdaterService` (cron job)
- [ ] Implement `SlaRiskController`
- [ ] Create `sla-risk.module.ts`
- [ ] Register in `app.module.ts`
- [ ] TypeScript compiles

## Success Criteria

- `GET /sla-risk/countdowns` returns tickets sorted by `minutesRemaining` asc
- `GET /sla-risk/pending-aging` returns correct bucket counts
- Cron job updates `slaRisk` field on JiraTicket every 10 minutes
- Tier-based targets correctly applied (strategic=4h RT vs small=72h RT)

## Risk Assessment

- **Performance:** Cron job queries all open tickets — add `@@index([status])` on JiraTicket (already indexed by `timeRaised`, add explicit status index in Phase 01)
- **Concurrency:** Cron writes to same rows as ticket updates — use upsert or conditional update to avoid conflicts
