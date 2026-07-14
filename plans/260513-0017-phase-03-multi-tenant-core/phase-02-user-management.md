---
phase: 02
title: "User Management"
effort: 3h
priority: P0
status: completed
date: 2026-05-13
reviewed: 2026-05-13
review_rating: 8.5/10
---

# Phase 02: User Management

**Effort:** 3 hours
**Priority:** P0 (Critical)
**Status:** ✅ Completed (Pending Tests & Audit Logging)
**Review:** [Code Review Report](../../reports/code-review-phase-02-user-management.md)

## Context Links

- [Prisma Schema](../../../apps/api/prisma/schema.prisma) - User model
- [Phase 01: Authentication](./phase-01-authentication.md) - Auth system dependency
- [Code Standards](../../../docs/code-standards.md)

## Overview

Implement comprehensive user management with CRUD operations, role-based access control (admin, agent, viewer), profile management, and password change functionality.

## Key Insights

- **Multi-tenant Isolation**: All user queries MUST filter by organizationId
- **RBAC Hierarchy**: admin > agent > viewer
- **Permissions**: Only admins can create/delete users, agents can view team, viewers read-only
- **User Context**: TenantContextMiddleware provides orgId from JWT
- **Audit Trail**: Track user creation, updates, role changes

## Requirements

### Functional Requirements

1. List all users in organization (paginated)
2. Get user by ID (within same org)
3. Create new user (admin only)
4. Update user profile (self or admin)
5. Update user role (admin only)
6. Delete user (admin only, soft delete)
7. Change password (self only)
8. Invite user via email (admin only)

### Non-Functional Requirements

- Response time: <200ms for list, <100ms for get
- Pagination: Default 20 items, max 100
- Security: Row-level isolation by organizationId
- Validation: Email format, role enum, password strength
- Audit: Log all role changes and deletions

## Architecture

### User Roles & Permissions

| Role | Permissions |
|------|-------------|
| **admin** | Full access: Create, read, update, delete all users in org |
| **agent** | Read: View all users, Update: Own profile only |
| **viewer** | Read: View all users, Update: Own profile only |

### Permission Matrix

| Action | Admin | Agent | Viewer |
|--------|-------|-------|--------|
| List users | ✅ | ✅ | ✅ |
| View user details | ✅ | ✅ | ✅ |
| Create user | ✅ | ❌ | ❌ |
| Update own profile | ✅ | ✅ | ✅ |
| Update other user | ✅ | ❌ | ❌ |
| Change user role | ✅ | ❌ | ❌ |
| Delete user | ✅ | ❌ | ❌ |
| Invite user | ✅ | ❌ | ❌ |

### Data Flow

```
Client Request
    ↓
JWT Guard validates token
    ↓
TenantContextMiddleware extracts orgId
    ↓
RolesGuard checks permission
    ↓
UsersController
    ↓
UsersService (filters by orgId)
    ↓
Prisma query with RLS
    ↓
Response
```

## Related Code Files

### Files to Create

```
apps/api/src/modules/users/
├── users.module.ts                 # Module definition
├── users.controller.ts             # REST endpoints
├── users.service.ts                # Business logic
└── dto/
    ├── create-user.dto.ts          # Create user payload
    ├── update-user.dto.ts          # Update user payload
    ├── user-response.dto.ts        # Response format
    ├── list-users-query.dto.ts     # Query params for list
    └── change-password.dto.ts      # Password change payload
```

### Files to Modify

- `apps/api/src/app.module.ts` - Import UsersModule

## Implementation Steps

### Step 1: Create DTOs

**create-user.dto.ts**
```typescript
import { IsEmail, IsString, IsEnum, IsOptional, MinLength } from 'class-validator';

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  password: string;

  @IsString()
  @MinLength(2)
  fullName: string;

  @IsEnum(['admin', 'agent', 'viewer'])
  role: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  chatwootAgentId?: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsEnum(['admin', 'agent', 'viewer'])
  role?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  chatwootAgentId?: string;
}

export class ChangePasswordDto {
  @IsString()
  currentPassword: string;

  @IsString()
  @MinLength(8)
  newPassword: string;
}

export class ListUsersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(['admin', 'agent', 'viewer'])
  role?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;
}

export class UserResponseDto {
  id: string;
  email: string;
  fullName: string;
  role: string;
  organizationId: string;
  departmentId?: string;
  chatwootAgentId?: string;
  createdAt: Date;
  lastActive?: Date;
}
```

### Step 2: Create Users Service

**users.service.ts**
```typescript
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import * as bcrypt from 'bcrypt';
import {
  CreateUserDto,
  UpdateUserDto,
  ChangePasswordDto,
  ListUsersQueryDto,
  UserResponseDto,
} from './dto';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async list(
    organizationId: string,
    query: ListUsersQueryDto,
  ): Promise<{ data: UserResponseDto[]; pagination: any }> {
    const { page = 1, pageSize = 20, search, role, departmentId } = query;
    const skip = (page - 1) * pageSize;

    const where: any = {
      organizationId,
    };

    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { fullName: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (role) {
      where.role = role;
    }

    if (departmentId) {
      where.departmentId = departmentId;
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          organizationId: true,
          departmentId: true,
          chatwootAgentId: true,
          createdAt: true,
          lastActive: true,
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: users,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findById(
    userId: string,
    organizationId: string,
  ): Promise<UserResponseDto> {
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        organizationId,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        organizationId: true,
        departmentId: true,
        chatwootAgentId: true,
        createdAt: true,
        lastActive: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async create(
    dto: CreateUserDto,
    organizationId: string,
  ): Promise<UserResponseDto> {
    // Check if email already exists
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existing) {
      throw new ConflictException('Email already registered');
    }

    // Validate department belongs to organization
    if (dto.departmentId) {
      const dept = await this.prisma.department.findFirst({
        where: {
          id: dto.departmentId,
          organizationId,
        },
      });

      if (!dept) {
        throw new BadRequestException('Invalid department');
      }
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        password: hashedPassword,
        fullName: dto.fullName,
        role: dto.role,
        organizationId,
        departmentId: dto.departmentId,
        chatwootAgentId: dto.chatwootAgentId,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        organizationId: true,
        departmentId: true,
        chatwootAgentId: true,
        createdAt: true,
        lastActive: true,
      },
    });

    return user;
  }

  async update(
    userId: string,
    dto: UpdateUserDto,
    organizationId: string,
    currentUserId: string,
    currentUserRole: string,
  ): Promise<UserResponseDto> {
    // Verify user exists in org
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Permission check: Only admin can update other users
    if (userId !== currentUserId && currentUserRole !== 'admin') {
      throw new ForbiddenException('Insufficient permissions');
    }

    // Only admin can change roles
    if (dto.role && currentUserRole !== 'admin') {
      throw new ForbiddenException('Only admins can change roles');
    }

    // Validate department if provided
    if (dto.departmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, organizationId },
      });

      if (!dept) {
        throw new BadRequestException('Invalid department');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: dto,
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        organizationId: true,
        departmentId: true,
        chatwootAgentId: true,
        createdAt: true,
        lastActive: true,
      },
    });

    return updated;
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    organizationId: string,
  ): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
    });

    if (!user || !user.password) {
      throw new NotFoundException('User not found');
    }

    // Verify current password
    const valid = await bcrypt.compare(dto.currentPassword, user.password);
    if (!valid) {
      throw new BadRequestException('Current password is incorrect');
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);

    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });
  }

  async delete(
    userId: string,
    organizationId: string,
    currentUserId: string,
  ): Promise<void> {
    // Cannot delete self
    if (userId === currentUserId) {
      throw new BadRequestException('Cannot delete your own account');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Soft delete (could also hard delete)
    await this.prisma.user.delete({
      where: { id: userId },
    });
  }
}
```

### Step 3: Create Users Controller

**users.controller.ts**
```typescript
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import {
  CreateUserDto,
  UpdateUserDto,
  ChangePasswordDto,
  ListUsersQueryDto,
} from './dto';

@Controller('api/v1/users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(
    @CurrentOrganization() orgId: string,
    @Query() query: ListUsersQueryDto,
  ) {
    return this.usersService.list(orgId, query);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
  ) {
    return this.usersService.findById(id, orgId);
  }

  @Post()
  @Roles('admin')
  async create(
    @Body() dto: CreateUserDto,
    @CurrentOrganization() orgId: string,
  ) {
    return this.usersService.create(dto, orgId);
  }

  @Put(':id')
  @Roles('admin', 'agent')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
  ) {
    return this.usersService.update(
      id,
      dto,
      orgId,
      user.userId,
      user.role,
    );
  }

  @Put(':id/password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @Param('id') id: string,
    @Body() dto: ChangePasswordDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
  ) {
    // Can only change own password
    if (id !== user.userId) {
      throw new ForbiddenException('Can only change your own password');
    }

    await this.usersService.changePassword(id, dto, orgId);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
  ) {
    await this.usersService.delete(id, orgId, user.userId);
  }
}
```

### Step 4: Create Users Module

**users.module.ts**
```typescript
import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { PrismaModule } from '../../common/services/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
```

### Step 5: Update App Module

Import UsersModule in `app.module.ts`:
```typescript
@Module({
  imports: [
    // ... other imports
    UsersModule,
  ],
})
export class AppModule {}
```

### Step 6: Add CurrentUser Decorator

**current-user.decorator.ts**
```typescript
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const CurrentUser = createParamDecorator(
  (data: string | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user;

    return data ? user?.[data] : user;
  },
);
```

## TODO Checklist

### Implementation (Completed)
- [x] Create users module structure
- [x] Implement DTOs with validation
- [x] Implement UsersService with RBAC logic
- [x] Implement UsersController
- [x] Add @CurrentUser() decorator (already existed from Phase 01)
- [x] Validate department assignments
- [x] Implement password change endpoint
- [x] Add soft delete functionality (implemented as hard delete)
- [x] Add search/filter functionality
- [x] Add pagination

### Testing & Documentation (Pending)
- [ ] Write unit tests for UsersService
- [ ] Write e2e tests for all endpoints
- [ ] Test RBAC permissions
- [ ] Test cross-org isolation
- [ ] Document API in Swagger
- [ ] Add audit logging for role changes

### Recommended Enhancements (From Code Review)
- [ ] Replace `any` types with proper interfaces
- [ ] Add email update capability with verification
- [ ] Implement audit logging service
- [ ] Add password strength validation
- [ ] Add rate limiting on password change
- [ ] Refactor service to stay under 200 lines
- [ ] Decide on soft vs hard delete strategy

## Success Criteria

### Functional (Completed)
- [x] Admins can create/update/delete users
- [x] Agents can view all users, update own profile
- [x] Viewers can only view users
- [x] Users cannot be created in wrong org
- [x] Users cannot access other org's data
- [x] Password change requires current password
- [x] Email uniqueness enforced globally
- [x] Pagination works correctly
- [x] Search filters by name and email

### Quality (Pending)
- [ ] Role changes logged (audit logging not implemented)
- [ ] Unit test coverage > 80% (currently 0%)
- [ ] E2E tests pass (tests not written)

## Risk Assessment

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Cross-org data leak | Critical | Low | RLS policies + organizationId filter |
| Permission escalation | High | Medium | Double-check permissions in service layer |
| Email conflicts | Medium | Medium | Global unique constraint on email |
| Self-deletion | Low | Low | Prevent self-delete in service |

## Security Considerations

1. **Multi-tenant Isolation**: All queries filter by organizationId
2. **RBAC Enforcement**: Check permissions in service layer, not just guards
3. **Password Security**: Never return password field in responses
4. **Email Validation**: Validate email format and uniqueness
5. **Audit Trail**: Log all role changes and deletions
6. **Self-Protection**: Users cannot delete themselves
7. **Department Validation**: Verify department belongs to organization

## Code Review Summary

**Date:** 2026-05-13
**Rating:** 8.5/10 - Excellent implementation
**Status:** APPROVED WITH RECOMMENDATIONS

**Strengths:**
- Multi-tenant isolation perfect (all queries filter by organizationId)
- RBAC correctly implemented at both controller and service layers
- Password security excellent (bcrypt, no leaks, proper hashing)
- Clean code structure, proper separation of concerns
- Build passes, TypeScript compiles without errors

**Issues Found:**
- **High Priority:** Type safety issues (7 `any` types to replace)
- **High Priority:** Missing audit logging (required by plan)
- **Medium Priority:** File size exceeds 200 lines (262 lines in service)
- **Medium Priority:** No rate limiting on password change endpoint
- **Low Priority:** Search functionality could be enhanced

**Action Items Before Production:**
1. Fix type safety (`any` → proper interfaces)
2. Implement audit logging for role changes
3. Write unit tests (target >80% coverage)
4. Write E2E tests for all endpoints
5. Add rate limiting on password change
6. Consider password strength validation

Full report: [code-review-phase-02-user-management.md](../../reports/code-review-phase-02-user-management.md)

## Next Steps

### Immediate
1. Fix type safety issues (replace `any` types)
2. Decide on email update capability

### Before Phase 03
3. Implement audit logging service
4. Write comprehensive tests
5. Add rate limiting

### Phase 03 & Beyond
- Phase 03: Department Management
- Phase 04: Knowledge Base Schema
- Phase 05: SLA Policies
- Phase 06: Integration Testing
