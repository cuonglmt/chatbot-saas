# Phase 02 - Customer Management Module

**Priority:** P1
**Effort:** 3h
**Status:** pending
**Depends on:** Phase 01

## Context Links

- Existing pattern: `apps/api/src/integrations/jira/jira-ticket.service.ts`
- Existing module: `apps/api/src/modules/sla-policies/`
- Plan overview: `./plan.md`

## Overview

New NestJS module at `apps/api/src/modules/customers/` for Customer CRUD and ASM assignment.

## Directory Structure

```
apps/api/src/modules/customers/
├── customers.module.ts
├── customers.controller.ts          (~100 lines)
├── customers.service.ts             (~180 lines)
├── customer-contact.service.ts      (~80 lines)  link contacts to customers
└── dto/
    ├── create-customer.dto.ts
    ├── update-customer.dto.ts
    ├── list-customers-query.dto.ts
    ├── customer-response.dto.ts
    └── index.ts
```

## API Endpoints

Base path: `GET|POST /customers`, `/customers/:id`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/customers` | admin, agent, viewer | List with filters (tier, asmId, search) |
| POST | `/customers` | admin, agent | Create customer |
| GET | `/customers/:id` | admin, agent, viewer | Get by ID with stats |
| PATCH | `/customers/:id` | admin, agent | Update |
| DELETE | `/customers/:id` | admin | Soft delete (isActive=false) |
| PATCH | `/customers/:id/assign-asm` | admin | Reassign ASM |
| POST | `/customers/:id/contacts/:contactId` | admin, agent | Link ChatwootContact to Customer |
| DELETE | `/customers/:id/contacts/:contactId` | admin | Unlink contact |

## DTOs

### CreateCustomerDto

```typescript
export class CreateCustomerDto {
  @IsString() @IsNotEmpty() name: string;
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsIn(['strategic', 'key', 'medium', 'small']) tier?: string;
  @IsOptional() @IsBoolean() isVip?: boolean;
  @IsOptional() @IsUUID() asmId?: string;
  @IsOptional() @IsString() notes?: string;
}
```

### UpdateCustomerDto — PartialType(CreateCustomerDto)

### ListCustomersQueryDto

```typescript
export class ListCustomersQueryDto {
  @IsOptional() @IsString() search?: string;           // name/code search
  @IsOptional() @IsIn(['strategic','key','medium','small']) tier?: string;
  @IsOptional() @IsUUID() asmId?: string;
  @IsOptional() @IsBoolean() isVip?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
```

### CustomerResponseDto

```typescript
interface CustomerResponseDto {
  id: string;
  organizationId: string;
  name: string;
  code: string | null;
  tier: string;
  isVip: boolean;
  asmId: string | null;
  asm: { id: string; fullName: string; email: string } | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  // Computed stats (optional, on findOne)
  stats?: {
    totalTickets: number;
    openTickets: number;
    slaBreachedTickets: number;
  };
}
```

## Service: CustomersService

Key methods:

```typescript
class CustomersService {
  async list(orgId: string, query: ListCustomersQueryDto): Promise<PaginatedResult<CustomerResponseDto>>
  async findById(id: string, orgId: string): Promise<CustomerResponseDto>
  async create(dto: CreateCustomerDto, orgId: string, userId: string): Promise<CustomerResponseDto>
  async update(id: string, dto: UpdateCustomerDto, orgId: string, userId: string): Promise<CustomerResponseDto>
  async delete(id: string, orgId: string, userId: string): Promise<void>   // soft delete
  async assignAsm(customerId: string, asmId: string, orgId: string, userId: string): Promise<CustomerResponseDto>
}
```

**`list` filtering logic:**
- `search` → `name ILIKE %q% OR code ILIKE %q%`
- `tier` → exact match
- `asmId` → exact match
- `isVip` → boolean filter
- Always filter `isActive: true`
- Include `asm: { select: { id, fullName, email } }`
- Paginate with `skip/take`

**`findById` with stats:**
```typescript
const [customer, totalTickets, openTickets, slaBreached] = await Promise.all([
  prisma.customer.findFirst({ where: { id, organizationId }, include: { asm: {...} } }),
  prisma.jiraTicket.count({ where: { customerId: id } }),
  prisma.jiraTicket.count({ where: { customerId: id, status: { notIn: ['done','closed'] } } }),
  prisma.jiraTicket.count({ where: { customerId: id, slaRisk: 'breached' } }),
]);
```

**`assignAsm`:** Update `customer.asmId`, also cascade-update all open JiraTickets for this customer to set `asmId`.

## Service: CustomerContactService

```typescript
class CustomerContactService {
  async linkContact(customerId: string, contactId: string, orgId: string): Promise<void>
    // SET chatwoot_contact.customer_id = customerId WHERE id = contactId AND organizationId = orgId

  async unlinkContact(contactId: string, orgId: string): Promise<void>
    // SET chatwoot_contact.customer_id = null

  async findContactsByCustomer(customerId: string, orgId: string): Promise<ChatwootContact[]>

  async autoLinkByPhone(customerId: string, phone: string, orgId: string): Promise<number>
    // Find all contacts with matching phone, set customerId
}
```

## Module Registration

```typescript
// customers.module.ts
@Module({
  imports: [PrismaModule],
  controllers: [CustomersController],
  providers: [CustomersService, CustomerContactService, AuditLogService],
  exports: [CustomersService, CustomerContactService],
})
export class CustomersModule {}
```

Add `CustomersModule` to `apps/api/src/app.module.ts` imports.

## Implementation Steps

1. Create `apps/api/src/modules/customers/` directory
2. Create DTOs in `dto/` (5 files, each <50 lines)
3. Implement `CustomerContactService` (~80 lines)
4. Implement `CustomersService` (~180 lines) — split stats into private method
5. Implement `CustomersController` (~100 lines)
6. Create `customers.module.ts`
7. Register in `app.module.ts`
8. Run `npx tsc --noEmit` to verify

## Todo

- [ ] Create dto files (create, update, list-query, response, index)
- [ ] Implement `customer-contact.service.ts`
- [ ] Implement `customers.service.ts`
- [ ] Implement `customers.controller.ts`
- [ ] Create `customers.module.ts`
- [ ] Register in `app.module.ts`
- [ ] Type-check passes

## Success Criteria

- `GET /customers` returns paginated list filtered by tier/asm
- `POST /customers` creates and auto-links ASM
- `PATCH /customers/:id/assign-asm` cascades asmId to open tickets
- `POST /customers/:id/contacts/:contactId` links contact
- All endpoints require JWT + org isolation

## Security Considerations

- All queries include `organizationId` filter
- `delete` is soft (isActive=false), no hard delete via API
- `assignAsm` validates asmId user belongs to same org
