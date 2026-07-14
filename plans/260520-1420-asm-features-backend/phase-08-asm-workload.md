# Phase 08 - ASM Workload Metrics

**Priority:** P2
**Effort:** 2.5h
**Status:** pending
**Depends on:** Phase 01, Phase 02, Phase 04, Phase 05

## Context Links

- JiraTicket model: `apps/api/prisma/schema.prisma`
- SLA Risk: Phase 04 `apps/api/src/modules/sla-risk/`
- Analytics: Phase 07 `apps/api/src/modules/analytics/`
- Plan overview: `./plan.md`

## Overview

New module `apps/api/src/modules/asm-workload/` providing:
1. Per-ASM ticket counts (open, in-progress, pending, done) with aging
2. Per-ASM SLA performance (compliance %, avg FRT, avg RT, escalations)
3. Workload balance visualization data (for dashboard)
4. SLA by ASM table (matching UI mockup Screenshot 2)

## Directory Structure

```
apps/api/src/modules/asm-workload/
├── asm-workload.module.ts
├── asm-workload.controller.ts     (~80 lines)
├── asm-workload.service.ts        (~180 lines)
└── dto/
    ├── asm-workload-query.dto.ts
    ├── asm-workload-response.dto.ts
    └── index.ts
```

## API Endpoints

Base path: `/asm-workload`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/asm-workload` | admin, agent, viewer | All ASMs workload summary list |
| GET | `/asm-workload/:asmId` | admin, agent, viewer | Single ASM detail |
| GET | `/asm-workload/sla-by-asm` | admin, agent, viewer | SLA performance per ASM (table) |
| GET | `/asm-workload/balance` | admin | Workload balance for reassignment |

## DTOs

### AsmWorkloadQueryDto

```typescript
export class AsmWorkloadQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) days?: number;  // default 7
  @IsOptional() @IsUUID() asmId?: string;
}
```

### AsmWorkloadResponseDto

```typescript
interface AsmWorkloadSummary {
  asmId: string;
  asmName: string;
  asmEmail: string;
  tickets: {
    total: number;
    open: number;
    inProgress: number;
    waitingCustomer: number;
    done: number;
    escalated: number;
    slaRisk: number;       // at_risk + breached
  };
  pendingAging: {
    fresh: number;         // <12h
    h12to24: number;
    d1to2: number;
    d2to3: number;
    over3d: number;
  };
  slaPerformance: {
    compliancePct: number;
    avgFrtSeconds: number;
    avgRtSeconds: number;
    escalationCount: number;
  };
  customers: number;       // distinct customer count
}
```

## AsmWorkloadService

### Core Methods

```typescript
@Injectable()
export class AsmWorkloadService {
  constructor(private prisma: PrismaService) {}

  async getAllAsmWorkload(orgId: string, query: AsmWorkloadQueryDto): Promise<AsmWorkloadSummary[]>

  async getAsmDetail(orgId: string, asmId: string, query: AsmWorkloadQueryDto): Promise<AsmWorkloadSummary>

  async getSlaByAsm(orgId: string, query: AsmWorkloadQueryDto): Promise<AsmSlaSummary[]>

  async getWorkloadBalance(orgId: string): Promise<WorkloadBalance>
}
```

### `getAllAsmWorkload` Implementation

```typescript
async getAllAsmWorkload(orgId: string, query: AsmWorkloadQueryDto) {
  // Step 1: Get all ASMs in org
  const asms = await this.prisma.user.findMany({
    where: { organizationId: orgId, role: { in: ['admin', 'agent'] } },
    select: { id: true, fullName: true, email: true },
  });

  // Step 2: For each ASM, aggregate ticket counts
  return Promise.all(asms.map(asm => this.getAsmDetail(orgId, asm.id, query)));
}
```

### `getAsmDetail` Implementation

```typescript
async getAsmDetail(orgId: string, asmId: string, query: AsmWorkloadQueryDto) {
  const since = this.getSince(query.days || 7);

  const [asm, ticketCounts, pendingTickets, slaMetrics, escalations, customerCount] = await Promise.all([
    this.prisma.user.findFirst({
      where: { id: asmId, organizationId: orgId },
      select: { id: true, fullName: true, email: true },
    }),
    // Ticket counts by status
    this.prisma.jiraTicket.groupBy({
      by: ['status'],
      where: { asmId, organizationId: orgId },
      _count: { id: true },
    }),
    // Pending tickets for aging calculation
    this.prisma.jiraTicket.findMany({
      where: { asmId, organizationId: orgId, status: { notIn: ['done', 'closed'] } },
      select: { id: true, pendingAt: true, timeRaised: true, slaRisk: true },
    }),
    // SLA tracking for this ASM's tickets
    this.prisma.$queryRaw<Array<{avg_frt: number; avg_rt: number; met_count: bigint; total_count: bigint}>>`
      SELECT
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY st.frt_duration) AS avg_frt,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY st.rt_duration) AS avg_rt,
        COUNT(*) FILTER (WHERE st.rt_status = 'met') AS met_count,
        COUNT(*) AS total_count
      FROM sla_tracking st
      JOIN conversations c ON c.id = st.conversation_id
      JOIN jira_tickets jt ON jt.conversation_id = c.id
      WHERE jt.asm_id = ${asmId}::uuid
        AND st.organization_id = ${orgId}::uuid
        AND st.created_at >= ${since}
    `,
    // Escalations
    this.prisma.escalation.count({
      where: { organizationId: orgId, ticket: { asmId } },
    }),
    // Distinct customers
    this.prisma.jiraTicket.findMany({
      where: { asmId, organizationId: orgId, customerId: { not: null } },
      select: { customerId: true },
      distinct: ['customerId'],
    }),
  ]);

  if (!asm) throw new NotFoundException('ASM user not found');

  // Build status map
  const statusMap = Object.fromEntries(ticketCounts.map(g => [g.status, g._count.id]));
  const slaRiskCount = pendingTickets.filter(t => ['at_risk','breached'].includes(t.slaRisk || '')).length;

  // Aging buckets
  const pendingAging = this.buildAgingBuckets(pendingTickets);

  // SLA metrics
  const slaRow = slaMetrics[0];
  const total = slaRow ? Number(slaRow.total_count) : 0;
  const met = slaRow ? Number(slaRow.met_count) : 0;

  return {
    asmId,
    asmName: asm.fullName || asm.email,
    asmEmail: asm.email,
    tickets: {
      total: Object.values(statusMap).reduce((a, b) => a + b, 0),
      open: statusMap['open'] || 0,
      inProgress: statusMap['in_progress'] || 0,
      waitingCustomer: statusMap['waiting_customer'] || 0,
      done: (statusMap['done'] || 0) + (statusMap['closed'] || 0),
      escalated: statusMap['escalated'] || 0,
      slaRisk: slaRiskCount,
    },
    pendingAging,
    slaPerformance: {
      compliancePct: total > 0 ? Math.round((met / total) * 1000) / 10 : 100,
      avgFrtSeconds: slaRow?.avg_frt ? Math.round(Number(slaRow.avg_frt)) : 0,
      avgRtSeconds: slaRow?.avg_rt ? Math.round(Number(slaRow.avg_rt)) : 0,
      escalationCount: escalations,
    },
    customers: customerCount.length,
  };
}
```

### `buildAgingBuckets` Helper

```typescript
private buildAgingBuckets(tickets: Array<{ pendingAt: Date | null; timeRaised: Date }>) {
  const buckets = { fresh: 0, h12to24: 0, d1to2: 0, d2to3: 0, over3d: 0 };

  for (const t of tickets) {
    const ref = t.pendingAt || t.timeRaised;
    const hoursAgo = (Date.now() - ref.getTime()) / 3600000;

    if (hoursAgo >= 72) buckets.over3d++;
    else if (hoursAgo >= 48) buckets.d2to3++;
    else if (hoursAgo >= 24) buckets.d1to2++;
    else if (hoursAgo >= 12) buckets.h12to24++;
    else buckets.fresh++;
  }

  return buckets;
}
```

### `getWorkloadBalance`

```typescript
async getWorkloadBalance(orgId: string) {
  // Simple: return all ASMs with open ticket count + customer count for rebalancing view
  const asms = await this.prisma.user.findMany({
    where: { organizationId: orgId, role: { in: ['admin', 'agent'] } },
    select: {
      id: true, fullName: true, email: true,
      assignedTickets: {
        where: { organizationId: orgId, status: { notIn: ['done','closed'] } },
        select: { id: true },
      },
      managedCustomers: {
        where: { organizationId: orgId, isActive: true },
        select: { id: true, tier: true },
      },
    },
  });

  return asms.map(asm => ({
    asmId: asm.id,
    asmName: asm.fullName || asm.email,
    openTickets: asm.assignedTickets.length,
    customers: asm.managedCustomers.length,
    strategicCustomers: asm.managedCustomers.filter(c => c.tier === 'strategic').length,
    keyCustomers: asm.managedCustomers.filter(c => c.tier === 'key').length,
  })).sort((a, b) => b.openTickets - a.openTickets);
}
```

## Module Registration

```typescript
@Module({
  imports: [PrismaModule],
  controllers: [AsmWorkloadController],
  providers: [AsmWorkloadService],
  exports: [AsmWorkloadService],
})
export class AsmWorkloadModule {}
```

Add `AsmWorkloadModule` to `app.module.ts`.

## Implementation Steps

1. Create `apps/api/src/modules/asm-workload/` directory
2. Create DTOs (2 files)
3. Implement `AsmWorkloadService` (~180 lines) — split `buildAgingBuckets` and `getSince` as private helpers
4. Implement `AsmWorkloadController` (~80 lines)
5. Create `asm-workload.module.ts`
6. Register in `app.module.ts`
7. Run `npx tsc --noEmit`

## Todo

- [ ] Create DTO files
- [ ] Implement `AsmWorkloadService` with all 4 public methods + private helpers
- [ ] Implement `AsmWorkloadController`
- [ ] Create `asm-workload.module.ts`
- [ ] Register in `app.module.ts`
- [ ] TypeScript compiles

## Success Criteria

- `GET /asm-workload` returns list with correct ticket counts per ASM
- `GET /asm-workload/:asmId` returns full detail with aging buckets and SLA metrics
- `GET /asm-workload/sla-by-asm` returns compliance%, avg FRT, avg RT per ASM
- `GET /asm-workload/balance` returns ASMs sorted by open ticket count descending

## Performance Notes

- `getAllAsmWorkload` queries all ASMs then runs `getAsmDetail` in parallel via `Promise.all`
- If org has >20 ASMs, limit to top 20 by open ticket count
- SLA metrics use `$queryRaw` with `PERCENTILE_CONT` for correct median calculation
- `getWorkloadBalance` uses Prisma include to load in 1 query (no N+1)
