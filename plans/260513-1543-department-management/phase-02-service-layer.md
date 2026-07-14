# Phase 02: Service Layer Implementation

**Duration:** 30 minutes
**Priority:** P0
**Status:** Pending

## Overview

Implement DepartmentsService with full CRUD operations, multi-tenant RLS enforcement, audit logging, and error handling.

## Context Links

- Plan: `/Users/thuclesy/chatbot-saas/plans/260513-1543-department-management/plan.md`
- Phase 01: `/Users/thuclesy/chatbot-saas/plans/260513-1543-department-management/phase-01-module-structure.md`
- Reference: `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/users.service.ts`
- Code standards: `/Users/thuclesy/chatbot-saas/docs/code-standards.md`

## Key Insights

- Follow UsersService pattern (proven multi-tenant implementation)
- ALWAYS filter by organizationId in WHERE clauses
- Use Prisma transactions for atomic operations
- Integrate AuditLogService for all mutations
- Handle unique constraint violations (P2002 error)
- Validate organization ownership before operations

## Requirements

### Functional
- CRUD operations (list, findById, create, update, delete)
- Multi-tenant filtering on ALL queries
- Audit logging for create/update/delete
- Pagination support for list endpoint
- Search by name (case-insensitive)
- Unique name validation per organization

### Non-functional
- Response time: <100ms for single queries
- <200ms for list queries
- Type-safe Prisma queries
- Proper error handling with HTTP exceptions
- Comprehensive logging

## Architecture

```
Controller → Service → PrismaService → PostgreSQL
                ↓
          AuditLogService
```

## Related Code Files

**To Create:**
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/departments.service.ts`

**Reference:**
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/users.service.ts` (pattern)
- `/Users/thuclesy/chatbot-saas/apps/api/src/common/services/audit-log.service.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/common/services/prisma.service.ts`

## Implementation Steps

### Step 1: Service Class Structure

**File:** `departments.service.ts`

```typescript
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { Prisma } from '@prisma/client';
import {
  CreateDepartmentDto,
  UpdateDepartmentDto,
  ListDepartmentsQueryDto,
  DepartmentResponseDto,
} from './dto';
import { PaginatedDepartments } from './interfaces/department.interface';

@Injectable()
export class DepartmentsService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  // Methods implemented below
}
```

### Step 2: List Method with Pagination

```typescript
async list(
  organizationId: string,
  query: ListDepartmentsQueryDto,
): Promise<PaginatedDepartments> {
  const { page = 1, pageSize = 20, search } = query;
  const skip = (page - 1) * pageSize;

  const where: Prisma.DepartmentWhereInput = {
    organizationId,
  };

  if (search) {
    where.name = { contains: search, mode: 'insensitive' };
  }

  const [departments, total] = await Promise.all([
    this.prisma.department.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        description: true,
        organizationId: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    this.prisma.department.count({ where }),
  ]);

  return {
    data: departments,
    pagination: {
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}
```

**Key Points:**
- Parallel queries for data + count (performance)
- organizationId ALWAYS in WHERE clause
- Case-insensitive search
- Explicit field selection (no password leaks)

### Step 3: FindById Method

```typescript
async findById(
  departmentId: string,
  organizationId: string,
): Promise<DepartmentResponseDto> {
  const department = await this.prisma.department.findFirst({
    where: {
      id: departmentId,
      organizationId,
    },
    select: {
      id: true,
      name: true,
      description: true,
      organizationId: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!department) {
    throw new NotFoundException('Department not found');
  }

  return department;
}
```

**Key Points:**
- Use findFirst (not findUnique) to enforce RLS
- Check organizationId ownership
- 404 if not found or wrong org

### Step 4: Create Method

```typescript
async create(
  dto: CreateDepartmentDto,
  organizationId: string,
  createdBy: string,
): Promise<DepartmentResponseDto> {
  // Check for duplicate name in same org
  const existing = await this.prisma.department.findFirst({
    where: {
      organizationId,
      name: dto.name,
    },
  });

  if (existing) {
    throw new ConflictException(
      `Department "${dto.name}" already exists in this organization`,
    );
  }

  const department = await this.prisma.department.create({
    data: {
      name: dto.name,
      description: dto.description,
      organizationId,
    },
    select: {
      id: true,
      name: true,
      description: true,
      organizationId: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  // Audit log
  await this.auditLogService.log({
    userId: createdBy,
    organizationId,
    action: 'DEPARTMENT_CREATED',
    entityType: 'department',
    entityId: department.id,
    changes: {
      name: department.name,
      description: department.description,
    },
  });

  return department;
}
```

**Key Points:**
- Manual duplicate check (Prisma unique constraint is async)
- Meaningful conflict message
- Audit log with changes object
- Return only safe fields

### Step 5: Update Method

```typescript
async update(
  departmentId: string,
  dto: UpdateDepartmentDto,
  organizationId: string,
  currentUserId: string,
): Promise<DepartmentResponseDto> {
  // Verify department exists in org
  const department = await this.prisma.department.findFirst({
    where: { id: departmentId, organizationId },
  });

  if (!department) {
    throw new NotFoundException('Department not found');
  }

  // Check for duplicate name if name is being changed
  if (dto.name && dto.name !== department.name) {
    const existing = await this.prisma.department.findFirst({
      where: {
        organizationId,
        name: dto.name,
      },
    });

    if (existing) {
      throw new ConflictException(
        `Department "${dto.name}" already exists in this organization`,
      );
    }
  }

  // Track changes for audit
  const changes: Record<string, any> = {};
  if (dto.name && dto.name !== department.name) {
    changes.name = { from: department.name, to: dto.name };
  }
  if (dto.description !== undefined && dto.description !== department.description) {
    changes.description = { from: department.description, to: dto.description };
  }

  const updated = await this.prisma.department.update({
    where: { id: departmentId },
    data: dto,
    select: {
      id: true,
      name: true,
      description: true,
      organizationId: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  // Audit log if changes occurred
  if (Object.keys(changes).length > 0) {
    await this.auditLogService.log({
      userId: currentUserId,
      organizationId,
      action: 'DEPARTMENT_UPDATED',
      entityType: 'department',
      entityId: departmentId,
      changes,
    });
  }

  return updated;
}
```

**Key Points:**
- Verify ownership before update
- Check name uniqueness if changed
- Track before/after changes
- Only log if actual changes occurred

### Step 6: Delete Method

```typescript
async delete(
  departmentId: string,
  organizationId: string,
  currentUserId: string,
): Promise<void> {
  const department = await this.prisma.department.findFirst({
    where: { id: departmentId, organizationId },
  });

  if (!department) {
    throw new NotFoundException('Department not found');
  }

  // Log deletion before removing
  await this.auditLogService.log({
    userId: currentUserId,
    organizationId,
    action: 'DEPARTMENT_DELETED',
    entityType: 'department',
    entityId: departmentId,
    changes: {
      name: department.name,
      description: department.description,
    },
  });

  // Delete department (cascade: users.departmentId will be set to null)
  await this.prisma.department.delete({
    where: { id: departmentId },
  });
}
```

**Key Points:**
- Verify ownership before delete
- Log before deletion (preserve record)
- Cascade handled by Prisma (users.departmentId → null)

## Todo List

- [ ] Create DepartmentsService class with constructor
- [ ] Implement list() method with pagination
- [ ] Implement findById() with RLS check
- [ ] Implement create() with duplicate validation
- [ ] Implement update() with change tracking
- [ ] Implement delete() with audit logging
- [ ] Add proper error handling (try-catch)
- [ ] Add logging statements (debug/warn/error)
- [ ] Verify all methods filter by organizationId
- [ ] Test compile with: `npm run build`

## Success Criteria

- All 5 CRUD methods implemented
- Multi-tenant filtering on ALL queries
- Audit logs for all mutations
- Unique constraint validation working
- Proper HTTP exceptions (404, 409)
- No TypeScript errors
- Service ready for controller integration

## Error Handling

| Scenario | Exception | Status Code |
|----------|-----------|-------------|
| Department not found | NotFoundException | 404 |
| Duplicate name in org | ConflictException | 409 |
| Invalid organization | BadRequestException | 400 |
| Prisma errors | InternalServerErrorException | 500 |

## Security Considerations

- organizationId enforced on ALL operations
- No cross-tenant data access possible
- Audit trail for accountability
- Input sanitization via class-validator

## Performance Targets

- list(): <200ms (with pagination)
- findById(): <50ms
- create(): <100ms
- update(): <100ms
- delete(): <100ms

## Validation Rules

1. Department must belong to organization
2. Name must be unique per organization
3. Name CAN be duplicated across organizations
4. Users can be assigned to departments (validated in UsersService)

## Next Steps

After completion, proceed to Phase 03: Controller & API Implementation
