# Phase 01: Module Structure Setup

**Duration:** 20 minutes
**Priority:** P0
**Status:** Pending

## Overview

Create file structure, DTOs, interfaces, and module configuration for Department Management.

## Context Links

- Plan: `/Users/thuclesy/chatbot-saas/plans/260513-1543-department-management/plan.md`
- Reference: `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/` (similar structure)
- Code standards: `/Users/thuclesy/chatbot-saas/docs/code-standards.md`

## Key Insights

- Prisma schema already exists and migrated
- Follow existing pattern from UsersModule
- DTOs should mirror validation in schema
- Use class-validator decorators
- Export all DTOs from index.ts

## Requirements

### Functional
- Create complete module file structure
- Define all DTOs with validation
- Setup interfaces for response types
- Configure module imports/exports

### Non-functional
- Follow NestJS naming conventions
- Maximum 100 lines per DTO file
- Type-safe interfaces
- Proper validation decorators

## Architecture

```
departments/
├── departments.module.ts          # Module configuration
├── dto/
│   ├── index.ts                   # Barrel export
│   ├── create-department.dto.ts   # POST validation
│   ├── update-department.dto.ts   # PATCH validation
│   ├── list-departments-query.dto.ts # GET query params
│   └── department-response.dto.ts # Response shape
└── interfaces/
    └── department.interface.ts    # Type definitions
```

## Related Code Files

**To Create:**
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/departments.module.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/dto/index.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/dto/create-department.dto.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/dto/update-department.dto.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/dto/list-departments-query.dto.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/dto/department-response.dto.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/interfaces/department.interface.ts`

**Reference Files:**
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/dto/create-user.dto.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/users.module.ts`

## Implementation Steps

### Step 1: Create Directory Structure
```bash
mkdir -p /Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/dto
mkdir -p /Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/interfaces
```

### Step 2: Create CreateDepartmentDto

**File:** `dto/create-department.dto.ts`

```typescript
import { IsString, IsOptional, MinLength, MaxLength } from 'class-validator';

export class CreateDepartmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
```

**Validation Rules:**
- name: Required, 2-100 chars
- description: Optional, max 500 chars

### Step 3: Create UpdateDepartmentDto

**File:** `dto/update-department.dto.ts`

```typescript
import { IsString, IsOptional, MinLength, MaxLength } from 'class-validator';

export class UpdateDepartmentDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
```

**Validation Rules:**
- All fields optional
- Same constraints as CreateDto

### Step 4: Create ListDepartmentsQueryDto

**File:** `dto/list-departments-query.dto.ts`

```typescript
import { IsOptional, IsInt, Min, Max, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class ListDepartmentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @IsOptional()
  @IsString()
  search?: string;
}
```

**Query Parameters:**
- page: Default 1, min 1
- pageSize: Default 20, max 100
- search: Optional text search

### Step 5: Create DepartmentResponseDto

**File:** `dto/department-response.dto.ts`

```typescript
export class DepartmentResponseDto {
  id!: string;
  name!: string;
  description!: string | null;
  organizationId!: string;
  createdAt!: Date;
  updatedAt!: Date;
}
```

### Step 6: Create Interface Definitions

**File:** `interfaces/department.interface.ts`

```typescript
import { DepartmentResponseDto } from '../dto/department-response.dto';

export interface PaginatedDepartments {
  data: DepartmentResponseDto[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}
```

### Step 7: Create DTO Index Barrel

**File:** `dto/index.ts`

```typescript
export * from './create-department.dto';
export * from './update-department.dto';
export * from './list-departments-query.dto';
export * from './department-response.dto';
```

### Step 8: Create Module Configuration

**File:** `departments.module.ts`

```typescript
import { Module } from '@nestjs/common';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import { PrismaModule } from '../../common/services/prisma.module';
import { AuditLogService } from '../../common/services/audit-log.service';

@Module({
  imports: [PrismaModule],
  controllers: [DepartmentsController],
  providers: [DepartmentsService, AuditLogService],
  exports: [DepartmentsService],
})
export class DepartmentsModule {}
```

## Todo List

- [ ] Create directory structure (dto/, interfaces/)
- [ ] Create CreateDepartmentDto with validation
- [ ] Create UpdateDepartmentDto with validation
- [ ] Create ListDepartmentsQueryDto with pagination
- [ ] Create DepartmentResponseDto
- [ ] Create department.interface.ts
- [ ] Create DTO barrel export (index.ts)
- [ ] Create DepartmentsModule configuration
- [ ] Verify no TypeScript errors

## Success Criteria

- All DTO files created with proper validation
- Module file follows NestJS conventions
- No TypeScript compilation errors
- All imports resolve correctly
- Barrel exports working

## Validation Checklist

- [ ] class-validator decorators on all DTOs
- [ ] Proper min/max constraints
- [ ] Optional fields marked with @IsOptional()
- [ ] Type transformations for query params
- [ ] Interface matches Prisma model shape

## Security Considerations

- organizationId NOT in DTOs (injected from JWT)
- No sensitive fields exposed
- Input validation prevents injection
- Max lengths prevent DoS

## Next Steps

After completion, proceed to Phase 02: Service Layer Implementation
