# Phase 07: Intelligent Routing

**Priority**: P2 - Medium
**Status**: Pending
**Estimated Effort**: 2 days
**Dependencies**: Phase 03 (Customer Health)

## Context

Salesforce va Zendesk co skill-based routing. Hien tai ticket duoc assign cho ASM cua customer - khong co logic de route theo skills, workload, hay expertise.

**Market Reference**: Salesforce Omni-Channel Routing, Zendesk Skill-based Routing.

## Key Insights

- Hien tai: Customer.asmId -> ticket auto-assigned to ASM
- AsmWorkloadService da co workload data per ASM
- User model chua co skills/expertise fields
- Approach: add skills to User, routing algorithm in TicketSchedulerService

## Requirements

### Functional
1. ASM skill tags: module expertise (COS, STM, SWM), language, category specialization
2. Routing rules: round-robin within qualified ASMs, weighted by current load
3. Auto-reassign if ASM overloaded (>10 open tickets)
4. Fallback: if no skilled ASM available, assign to least loaded ASM
5. Manual override always available

## Implementation Steps

### Step 1: Add skills to User
```prisma
// In User model:
skills String[] @default([]) // ["COS", "STM", "bug", "config"]
maxConcurrentTickets Int @default(10) @map("max_concurrent_tickets")
```

### Step 2: Create RoutingService
```typescript
@Injectable()
export class RoutingService {
  async findBestAsm(orgId: string, ticket: { module: string, issueCategory: string, customerId?: string }): Promise<string | null>;
  // Algorithm:
  // 1. If customer has assigned ASM with capacity -> return ASM
  // 2. Find ASMs with matching skills + capacity
  // 3. Sort by: current load (ascending), skill match score
  // 4. Return top match
}
```

### Step 3: Integrate into TicketSchedulerService
- Replace direct customer.asmId assignment with RoutingService.findBestAsm()
- Store routing reason in ticket metadata

### Step 4: API + Frontend
```
GET  /api/v1/users/:id/skills    - Get user skills
PATCH /api/v1/users/:id/skills   - Update skills (admin)
GET  /api/v1/routing/suggest/:ticketId - Get routing suggestion
POST /api/v1/routing/reassign/:ticketId - Reassign to suggested ASM
```
- User edit dialog: skills multi-select
- Ticket detail: "Reassign" button with suggested ASM

## Todo List

- [ ] Add skills and maxConcurrentTickets to User model
- [ ] Create RoutingService with skill-based + load-balanced algorithm
- [ ] Integrate into TicketSchedulerService
- [ ] Add skills management endpoints
- [ ] Add skills editor to User management UI
- [ ] Add routing suggestion in ticket view
- [ ] Test: routing assigns to qualified ASM with lowest load

## Success Criteria
- Tickets auto-routed to qualified ASM
- Workload balanced across team
- Skills configurable per user
- Fallback routing when no skilled ASM available
