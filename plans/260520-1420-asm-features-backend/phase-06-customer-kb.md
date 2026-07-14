# Phase 06 - Customer-Specific Knowledge Base

**Priority:** P2
**Effort:** 2h
**Status:** pending
**Depends on:** Phase 01, Phase 02

## Context Links

- KB service: `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- KB visibility util: `apps/api/src/modules/knowledge-base/utils/visibility-filter.ts`
- KB model: `apps/api/prisma/schema.prisma`
- Plan overview: `./plan.md`

## Overview

Extend existing KB module to support `customer` visibility scope:
1. Add `customerId` as nullable FK on `KnowledgeBase` (Phase 01 handles schema)
2. Extend visibility enum: `organization | department | private | customer`
3. Update visibility filter to return customer-scoped KB entries when `customerId` context is provided
4. Add `customerId` filter to KB list endpoint
5. Add KB recommendation endpoint: given a ticket/conversation context, return relevant KB articles for that customer

## Changes Required

### Change 1: KB Visibility Filter

**File:** `apps/api/src/modules/knowledge-base/utils/visibility-filter.ts`

Current visibility values: `organization`, `department`, `private`

Add `customer` visibility support. When `visibility = 'customer'`:
- Only visible if request context includes the matching `customerId`
- Admin can see all customer-scoped KB regardless

Updated filter logic:

```typescript
export function buildVisibilityFilter(
  orgId: string,
  userId: string,
  role: string,
  deptId?: string,
  customerId?: string,   // NEW parameter
) {
  if (role === 'admin') {
    return { organizationId: orgId };  // admin sees all
  }

  const conditions = [
    { visibility: 'organization', organizationId: orgId },
    ...(deptId ? [{ visibility: 'department', departmentId: deptId }] : []),
    { visibility: 'private', createdBy: userId },
    ...(customerId ? [{ visibility: 'customer', customerId }] : []),
  ];

  return { organizationId: orgId, OR: conditions };
}
```

### Change 2: KB Create/Update DTOs

**File:** `apps/api/src/modules/knowledge-base/dto/create-knowledge-base.dto.ts`

Add:
```typescript
@IsOptional() @IsUUID() customerId?: string;
@IsOptional() @IsIn(['organization','department','private','customer']) visibility?: string;
```

**File:** `apps/api/src/modules/knowledge-base/dto/update-knowledge-base.dto.ts`

Same additions (PartialType).

**File:** `apps/api/src/modules/knowledge-base/dto/list-knowledge-base.dto.ts`

Add:
```typescript
@IsOptional() @IsUUID() customerId?: string;
```

### Change 3: KB Service

**File:** `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`

In `create()`, persist `customerId` when provided:
```typescript
customerId: dto.customerId || null,
```

In `list()`, pass `customerId` from query to `buildVisibilityFilter()`.

Add new method `getRecommendationsForTicket()`:

```typescript
async getRecommendationsForTicket(
  orgId: string,
  ticketId: string,
  userId: string,
  role: string,
): Promise<KnowledgeBase[]> {
  // 1. Get ticket with customer info
  const ticket = await this.prisma.jiraTicket.findFirst({
    where: { id: ticketId, organizationId: orgId },
    include: { customer: { select: { id: true, tier: true } } },
  });

  if (!ticket) throw new NotFoundException('Ticket not found');

  const customerId = ticket.customerId || undefined;

  // 2. Search KB by module + issueCategory (tags/category match)
  const searchTerms = [ticket.module, ticket.issueCategory].filter(Boolean);

  const visibilityFilter = buildVisibilityFilter(orgId, userId, role, undefined, customerId);

  return this.prisma.knowledgeBase.findMany({
    where: {
      ...visibilityFilter,
      isActive: true,
      processingStatus: 'indexed',
      OR: searchTerms.length > 0 ? [
        { tags: { hasSome: searchTerms as string[] } },
        { category: { in: searchTerms as string[] } },
      ] : undefined,
    },
    orderBy: [
      { customerId: 'desc' },   // customer-specific first
      { updatedAt: 'desc' },
    ],
    take: 10,
  });
}
```

### Change 4: KB Controller

**File:** `apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`

Add new endpoint:

```typescript
@Get('recommendations/ticket/:ticketId')
@Roles('admin', 'agent')
async getRecommendationsForTicket(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: any,
  @Param('ticketId') ticketId: string,
) {
  const results = await this.knowledgeBaseService.getRecommendationsForTicket(
    orgId, ticketId, user.userId, user.role,
  );
  return { success: true, data: results };
}
```

Modify existing `list()` to pass `customerId` from query to service.

## Implementation Steps

1. Modify `apps/api/src/modules/knowledge-base/utils/visibility-filter.ts` — add `customerId` parameter
2. Modify `create-knowledge-base.dto.ts` and `update-knowledge-base.dto.ts` — add `customerId` + update visibility enum
3. Modify `list-knowledge-base.dto.ts` — add `customerId` filter
4. Modify `knowledge-base.service.ts`:
   - Persist `customerId` in `create()`
   - Pass `customerId` to visibility filter in `list()`
   - Add `getRecommendationsForTicket()` method
5. Modify `knowledge-base.controller.ts`:
   - Add `GET /kb/recommendations/ticket/:ticketId` endpoint
   - Pass `customerId` from list query
6. Run `npx tsc --noEmit`

## Todo

- [ ] Update `visibility-filter.ts` with `customerId` param
- [ ] Update `CreateKnowledgeBaseDto` — add `customerId`
- [ ] Update `UpdateKnowledgeBaseDto` — add `customerId`
- [ ] Update `ListKnowledgeBaseDto` — add `customerId` filter
- [ ] Update KB service `create()` to persist `customerId`
- [ ] Update KB service `list()` to pass `customerId` to filter
- [ ] Add `getRecommendationsForTicket()` to KB service
- [ ] Add recommendations endpoint to KB controller
- [ ] TypeScript compiles

## Success Criteria

- KB entries with `visibility='customer'` only visible to requests with matching `customerId` context
- `GET /kb?customerId=uuid` returns customer-scoped KB entries for admin/agent
- `GET /kb/recommendations/ticket/:ticketId` returns relevant KB articles for that ticket's module/category
- Customer-specific entries appear first in recommendations

## Security Considerations

- Customer-scoped KB (`visibility='customer'`) requires the user to be handling a ticket for that customer OR be admin
- `customerId` in query is validated against `organizationId` (Prisma filter ensures cross-org isolation)
- Recommendations endpoint requires ticket to belong to same org
