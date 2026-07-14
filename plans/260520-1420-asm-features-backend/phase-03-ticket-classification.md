# Phase 03 - Enhanced Ticket Classification

**Priority:** P1
**Effort:** 2.5h
**Status:** pending
**Depends on:** Phase 01, Phase 02

## Context Links

- AI analyzer: `apps/api/src/ai-engine/conversation-analyzer.service.ts`
- Jira ticket service: `apps/api/src/integrations/jira/jira-ticket.service.ts`
- Scheduler: `apps/api/src/scheduler/ticket-scheduler.service.ts`
- List DTO: `apps/api/src/integrations/jira/dto/list-jira-tickets.dto.ts`

## Overview

Three sets of changes:
1. Extend `IssueData` interface + LLM prompt to extract `issueSubCategory`
2. Update `JiraTicket` create/update DTOs + service to persist `customerId`, `asmId`, `module`, `issueCategory`, `issueSubCategory`
3. Update `ListJiraTicketsDto` + query service to filter by new fields

## Change 1: ConversationAnalyzerService

**File:** `apps/api/src/ai-engine/conversation-analyzer.service.ts`

Modify `IssueData` interface:

```typescript
export interface IssueData {
  summary: string;
  description: string;
  priority: 'high' | 'medium';
  category: string;
  system: 'COS' | 'STM' | 'SWM' | 'default';
  customerIssue: string;
  time_raise?: string;
  time_response?: string;
  issueSubCategory?: string;  // NEW: Logic|Sync|Data|Permission|Upload|API|Other
}
```

Modify `buildPrompt()` — add to the output JSON schema section:

```
"issueSubCategory": "Logic|Sync|Data|Permission|Upload|API|Other (chỉ với Bug)"
```

Modify system detection section — map `system` values to canonical names used in DB:
- `COS` → `COS`, `STM` → `STM`, `SWM` → `SWM`, `default` → `default`

Map `category` values to canonical `issueCategory` values: `bug` → `Bug`, `feature_request` → `Yêu cầu`, `support` → `Hướng dẫn`, default → `Khác`.

Add private helper `mapCategory(category: string): string`:

```typescript
private mapCategory(cat: string): string {
  const map: Record<string, string> = {
    bug: 'Bug',
    feature_request: 'Yêu cầu',
    support: 'Hướng dẫn',
    configuration: 'Hướng dẫn',
  };
  return map[cat?.toLowerCase()] || 'Khác';
}
```

## Change 2: CreateJiraTicketDto

**File:** `apps/api/src/integrations/jira/dto/create-jira-ticket.dto.ts`

Add optional fields:

```typescript
@IsOptional() @IsUUID() customerId?: string;
@IsOptional() @IsUUID() asmId?: string;
@IsOptional() @IsString() module?: string;          // COS|STM|SWM|default
@IsOptional() @IsString() issueCategory?: string;   // Bug|Hướng dẫn|Yêu cầu|Khác
@IsOptional() @IsString() issueSubCategory?: string;
```

## Change 3: JiraTicketService.create()

**File:** `apps/api/src/integrations/jira/jira-ticket.service.ts`

In `prisma.jiraTicket.create({ data: { ... } })`, add:

```typescript
customerId: dto.customerId || null,
asmId: dto.asmId || null,
module: dto.module || null,
issueCategory: dto.issueCategory || null,
issueSubCategory: dto.issueSubCategory || null,
```

## Change 4: TicketSchedulerService.buildTicketDto()

**File:** `apps/api/src/scheduler/ticket-scheduler.service.ts`

In `buildTicketDto()`, add a customer lookup step:

```typescript
// After existing system detection
// Look up customerId + asmId from contact
const customerId = await this.resolveCustomerId(conv.contact, conv.organizationId);
const asmId = customerId
  ? await this.resolveAsmId(customerId, conv.organizationId)
  : null;

// Add to returned DTO:
customerId: customerId || undefined,
asmId: asmId || undefined,
module: system,
issueCategory: this.mapCategory(issue.category),
issueSubCategory: issue.issueSubCategory || undefined,
```

Add private helpers to `TicketSchedulerService`:

```typescript
private async resolveCustomerId(contact: any, orgId: string): Promise<string | null> {
  if (!contact?.customerId) return null;
  // contact.customerId is already populated via ChatwootContact.customerId FK
  return contact.customerId;
}

private async resolveAsmId(customerId: string, orgId: string): Promise<string | null> {
  const customer = await this.prisma.customer.findFirst({
    where: { id: customerId, organizationId: orgId },
    select: { asmId: true },
  });
  return customer?.asmId || null;
}

private mapCategory(cat: string): string {
  const map: Record<string, string> = {
    bug: 'Bug', feature_request: 'Yêu cầu',
    support: 'Hướng dẫn', configuration: 'Hướng dẫn',
  };
  return map[cat?.toLowerCase()] || 'Khác';
}
```

The scheduler already includes `contact: true` in the conversation query — need to also include `contact: { include: { customer: { select: { asmId: true } } } }` to avoid extra query.

**Optimized approach:** Change scheduler conversation query include:

```typescript
contact: {
  include: {
    // already: nothing here currently
  }
}
// Change to:
contact: true,  // ChatwootContact has customerId field after Phase 01
```

Then `resolveCustomerId` just reads `conv.contact.customerId`.

## Change 5: ListJiraTicketsDto

**File:** `apps/api/src/integrations/jira/dto/list-jira-tickets.dto.ts`

Add:

```typescript
@IsOptional() @IsString() module?: string;
@IsOptional() @IsUUID() asmId?: string;
@IsOptional() @IsUUID() customerId?: string;
@IsOptional() @IsString() issueCategory?: string;
@IsOptional() @IsString() slaRisk?: string;       // on_track|at_risk|breached
```

## Change 6: JiraTicketQueryService.list()

**File:** `apps/api/src/integrations/jira/jira-ticket-query.service.ts`

In `list()` where clause building, add:

```typescript
if (filters.module) where.module = filters.module;
if (filters.asmId) where.asmId = filters.asmId;
if (filters.customerId) where.customerId = filters.customerId;
if (filters.issueCategory) where.issueCategory = filters.issueCategory;
if (filters.slaRisk) where.slaRisk = filters.slaRisk;
```

In `include` block, add:

```typescript
customer: { select: { id: true, name: true, tier: true, isVip: true } },
asm: { select: { id: true, fullName: true, email: true } },
```

## Implementation Steps

1. Modify `conversation-analyzer.service.ts` — extend interface + prompt + mapCategory helper
2. Modify `create-jira-ticket.dto.ts` — add 5 optional fields
3. Modify `jira-ticket.service.ts` — persist new fields in create()
4. Modify `ticket-scheduler.service.ts` — add resolveCustomerId/resolveAsmId/mapCategory helpers, update buildTicketDto
5. Modify `list-jira-tickets.dto.ts` — add filter fields
6. Modify `jira-ticket-query.service.ts` — apply new filters + include customer/asm
7. Run `npx tsc --noEmit`

## Todo

- [ ] Extend `IssueData` with `issueSubCategory`
- [ ] Update LLM prompt to extract `issueSubCategory`
- [ ] Add `mapCategory()` helper to analyzer
- [ ] Add new optional fields to `CreateJiraTicketDto`
- [ ] Persist new fields in `JiraTicketService.create()`
- [ ] Add customer/ASM resolution to scheduler `buildTicketDto()`
- [ ] Add filter fields to `ListJiraTicketsDto`
- [ ] Apply new filters in `JiraTicketQueryService.list()`
- [ ] TypeScript compiles

## Success Criteria

- LLM prompt includes `issueSubCategory` in output schema
- Created tickets have `module`, `issueCategory`, `issueSubCategory` populated
- Tickets created via scheduler auto-populate `customerId` and `asmId` from contact
- `GET /jira/tickets?module=COS&asmId=uuid` filters correctly
