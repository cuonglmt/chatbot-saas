---
phase: 03
title: "Department Management"
effort: 2h
priority: P0
status: pending
date: 2026-05-13
---

# Phase 03: Department Management

**Effort:** 2 hours
**Priority:** P0 (Critical)
**Status:** Pending

## Context Links

- [Prisma Schema](../../../apps/api/prisma/schema.prisma) - Department model
- [Phase 02: User Management](./phase-02-user-management.md) - User-department relationship
- [Code Standards](../../../docs/code-standards.md)

## Overview

Implement department management for organizing users into teams with department-level settings, knowledge base access control, and hierarchical structures.

## Key Insights

- **Purpose**: Departments organize users into teams (e.g., Sales, Support, Technical)
- **Knowledge Base Isolation**: Departments can have private or shared knowledge bases
- **Settings**: Store Zalo group IDs, regional configs, custom fields in JSON
- **Slug Uniqueness**: slug must be unique within organization (not globally)
- **Migration Data**: Support settings field for legacy Zalo group mappings

## Requirements

### Functional Requirements

1. List all departments in organization
2. Get department by ID (with user count)
3. Create new department (admin only)
4. Update department (admin only)
5. Delete department (admin only, soft delete if has users)
6. Assign users to department
7. Get department statistics (user count, KB count)

### Non-Functional Requirements

- Response time: <100ms for list/get
- Validation: Slug format (kebab-case), unique within org
- Settings: Support JSON for flexible configurations
- Audit: Log department creation, updates, deletions

## Architecture

### Department Model

```prisma
model Department {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  name           String
  slug           String

  // Flexible settings for migration data
  settings          Json     @default("{}")  // { zalo_group_id, region, function, etc }

  canAccessSharedKb Boolean @default(true) @map("can_access_shared_kb")
  createdAt         DateTime @default(now()) @map("created_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  users        User[]
  knowledgeBase KnowledgeBase[]
  conversations Conversation[]

  @@unique([organizationId, slug])
  @@index([organizationId])
  @@map("departments")
}
```

### Settings JSON Examples

```json
{
  "zalo_group_id": "G-12345",
  "region": "north",
  "function": "support",
  "color": "#3B82F6",
  "icon": "headphones",
  "working_hours": {
    "start": "09:00",
    "end": "18:00",
    "timezone": "Asia/Ho_Chi_Minh"
  }
}
```

## Related Code Files

### Files to Create

```
apps/api/src/modules/departments/
├── departments.module.ts           # Module definition
├── departments.controller.ts       # REST endpoints
├── departments.service.ts          # Business logic
└── dto/
    ├── create-department.dto.ts    # Create department payload
    ├── update-department.dto.ts    # Update department payload
    └── department-response.dto.ts  # Response format
```

### Files to Modify

- `apps/api/src/app.module.ts` - Import DepartmentsModule

## Implementation Steps

### Step 1: Create DTOs

**create-department.dto.ts**
```typescript
import { IsString, IsBoolean, IsOptional, IsObject, Matches } from 'class-validator';

export class CreateDepartmentDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must be kebab-case (lowercase with hyphens)',
  })
  slug: string;

  @IsOptional()
  @IsObject()
  settings?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  canAccessSharedKb?: boolean;
}

export class UpdateDepartmentDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  slug?: string;

  @IsOptional()
  @IsObject()
  settings?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  canAccessSharedKb?: boolean;
}

export class DepartmentResponseDto {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  settings: Record<string, any>;
  canAccessSharedKb: boolean;
  createdAt: Date;
  userCount?: number;
  knowledgeBaseCount?: number;
}
```

### Step 2: Create Departments Service

**departments.service.ts**
```typescript
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import {
  CreateDepartmentDto,
  UpdateDepartmentDto,
  DepartmentResponseDto,
} from './dto';

@Injectable()
export class DepartmentsService {
  constructor(private prisma: PrismaService) {}

  async list(organizationId: string): Promise<DepartmentResponseDto[]> {
    const departments = await this.prisma.department.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
      include: {
        _count: {
          select: {
            users: true,
            knowledgeBase: true,
          },
        },
      },
    });

    return departments.map((dept) => ({
      id: dept.id,
      organizationId: dept.organizationId,
      name: dept.name,
      slug: dept.slug,
      settings: dept.settings as Record<string, any>,
      canAccessSharedKb: dept.canAccessSharedKb,
      createdAt: dept.createdAt,
      userCount: dept._count.users,
      knowledgeBaseCount: dept._count.knowledgeBase,
    }));
  }

  async findById(
    id: string,
    organizationId: string,
  ): Promise<DepartmentResponseDto> {
    const department = await this.prisma.department.findFirst({
      where: {
        id,
        organizationId,
      },
      include: {
        _count: {
          select: {
            users: true,
            knowledgeBase: true,
          },
        },
      },
    });

    if (!department) {
      throw new NotFoundException('Department not found');
    }

    return {
      id: department.id,
      organizationId: department.organizationId,
      name: department.name,
      slug: department.slug,
      settings: department.settings as Record<string, any>,
      canAccessSharedKb: department.canAccessSharedKb,
      createdAt: department.createdAt,
      userCount: department._count.users,
      knowledgeBaseCount: department._count.knowledgeBase,
    };
  }

  async create(
    dto: CreateDepartmentDto,
    organizationId: string,
  ): Promise<DepartmentResponseDto> {
    // Check slug uniqueness within organization
    const existing = await this.prisma.department.findFirst({
      where: {
        organizationId,
        slug: dto.slug,
      },
    });

    if (existing) {
      throw new ConflictException('Department slug already exists');
    }

    const department = await this.prisma.department.create({
      data: {
        name: dto.name,
        slug: dto.slug,
        organizationId,
        settings: dto.settings || {},
        canAccessSharedKb: dto.canAccessSharedKb ?? true,
      },
    });

    return {
      id: department.id,
      organizationId: department.organizationId,
      name: department.name,
      slug: department.slug,
      settings: department.settings as Record<string, any>,
      canAccessSharedKb: department.canAccessSharedKb,
      createdAt: department.createdAt,
    };
  }

  async update(
    id: string,
    dto: UpdateDepartmentDto,
    organizationId: string,
  ): Promise<DepartmentResponseDto> {
    // Verify department exists
    const existing = await this.prisma.department.findFirst({
      where: { id, organizationId },
    });

    if (!existing) {
      throw new NotFoundException('Department not found');
    }

    // Check slug uniqueness if changing
    if (dto.slug && dto.slug !== existing.slug) {
      const slugExists = await this.prisma.department.findFirst({
        where: {
          organizationId,
          slug: dto.slug,
          id: { not: id },
        },
      });

      if (slugExists) {
        throw new ConflictException('Department slug already exists');
      }
    }

    const updated = await this.prisma.department.update({
      where: { id },
      data: dto,
    });

    return {
      id: updated.id,
      organizationId: updated.organizationId,
      name: updated.name,
      slug: updated.slug,
      settings: updated.settings as Record<string, any>,
      canAccessSharedKb: updated.canAccessSharedKb,
      createdAt: updated.createdAt,
    };
  }

  async delete(id: string, organizationId: string): Promise<void> {
    const department = await this.prisma.department.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { users: true },
        },
      },
    });

    if (!department) {
      throw new NotFoundException('Department not found');
    }

    // Prevent deletion if has users (soft delete alternative)
    if (department._count.users > 0) {
      throw new BadRequestException(
        'Cannot delete department with assigned users. Reassign users first.',
      );
    }

    await this.prisma.department.delete({
      where: { id },
    });
  }

  async getStats(
    id: string,
    organizationId: string,
  ): Promise<{
    userCount: number;
    knowledgeBaseCount: number;
    conversationCount: number;
  }> {
    const department = await this.prisma.department.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: {
            users: true,
            knowledgeBase: true,
            conversations: true,
          },
        },
      },
    });

    if (!department) {
      throw new NotFoundException('Department not found');
    }

    return {
      userCount: department._count.users,
      knowledgeBaseCount: department._count.knowledgeBase,
      conversationCount: department._count.conversations,
    };
  }
}
```

### Step 3: Create Departments Controller

**departments.controller.ts**
```typescript
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { DepartmentsService } from './departments.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateDepartmentDto, UpdateDepartmentDto } from './dto';

@Controller('api/v1/departments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DepartmentsController {
  constructor(private departmentsService: DepartmentsService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(@CurrentOrganization() orgId: string) {
    return this.departmentsService.list(orgId);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
  ) {
    return this.departmentsService.findById(id, orgId);
  }

  @Get(':id/stats')
  @Roles('admin', 'agent')
  async getStats(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
  ) {
    return this.departmentsService.getStats(id, orgId);
  }

  @Post()
  @Roles('admin')
  async create(
    @Body() dto: CreateDepartmentDto,
    @CurrentOrganization() orgId: string,
  ) {
    return this.departmentsService.create(dto, orgId);
  }

  @Put(':id')
  @Roles('admin')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentOrganization() orgId: string,
  ) {
    return this.departmentsService.update(id, dto, orgId);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
  ) {
    await this.departmentsService.delete(id, orgId);
  }
}
```

### Step 4: Create Departments Module

**departments.module.ts**
```typescript
import { Module } from '@nestjs/common';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import { PrismaModule } from '../../common/services/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [DepartmentsController],
  providers: [DepartmentsService],
  exports: [DepartmentsService],
})
export class DepartmentsModule {}
```

### Step 5: Update App Module

Import DepartmentsModule in `app.module.ts`:
```typescript
@Module({
  imports: [
    // ... other imports
    DepartmentsModule,
  ],
})
export class AppModule {}
```

## TODO Checklist

- [ ] Create departments module structure
- [ ] Implement DTOs with slug validation
- [ ] Implement DepartmentsService
- [ ] Implement DepartmentsController
- [ ] Validate slug uniqueness within org
- [ ] Implement department statistics endpoint
- [ ] Prevent deletion with assigned users
- [ ] Write unit tests for DepartmentsService
- [ ] Write e2e tests for all endpoints
- [ ] Test slug uniqueness constraints
- [ ] Test cross-org isolation
- [ ] Document API in Swagger

## Success Criteria

- [ ] Admins can create/update/delete departments
- [ ] Slug uniqueness enforced within organization
- [ ] Settings field supports flexible JSON
- [ ] Cannot delete department with users
- [ ] Statistics include user/KB counts
- [ ] All queries filter by organizationId
- [ ] Unit test coverage > 80%
- [ ] E2E tests pass

## Risk Assessment

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Slug conflicts | Medium | Low | Unique constraint on (orgId, slug) |
| Orphaned users | Medium | Low | Prevent deletion if users exist |
| Settings validation | Low | Medium | Document expected schema |

## Security Considerations

1. **Multi-tenant Isolation**: All queries filter by organizationId
2. **Slug Validation**: Enforce kebab-case format
3. **Settings Security**: Sanitize JSON input
4. **Admin Only**: Only admins can modify departments

## Next Steps

- Phase 04: Knowledge Base Schema
- Phase 05: SLA Policies
- Phase 06: Testing
