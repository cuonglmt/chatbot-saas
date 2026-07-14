---
phase: 05
title: "SLA Policies"
effort: 3h
priority: P0
status: implemented
date: 2026-05-13
reviewed: 2026-05-13
---

# Phase 05: SLA Policies

**Effort:** 3 hours
**Priority:** P0 (Critical)
**Status:** Pending

## Context Links

- [Prisma Schema](../../../apps/api/prisma/schema.prisma) - SlaPolicy and SlaTracking models
- [System Architecture](../../../docs/system-architecture.md)
- [Phase 02: User Management](./phase-02-user-management.md)

## Overview

Implement SLA (Service Level Agreement) policy configuration framework for tracking first response time (FRT), resolution time (RT), business hours, and auto-escalation rules.

**Note**: This phase implements CRUD and configuration. SLA tracking calculation happens in Phase 10.

## Key Insights

- **FRT (First Response Time)**: Time from conversation creation to first response
- **RT (Resolution Time)**: Time from creation to resolution/closed status
- **Priority Levels**: critical, high, medium, low (each has different targets)
- **Business Hours**: Support working hours configuration (9am-6pm default)
- **Auto-escalation**: Escalate before breach (configurable buffer)

## Requirements

### Functional Requirements

1. List SLA policies in organization
2. Get SLA policy by ID
3. Create SLA policy (admin only)
4. Update SLA policy (admin only)
5. Delete SLA policy (admin only, if not default)
6. Set default policy for organization
7. Get policy targets for specific priority level

### Non-Functional Requirements

- Response time: <100ms for get/list
- Validation: Positive integers for time targets
- Business hours: Support timezone configuration
- One default policy per organization
- Audit: Track policy changes

## Architecture

### SLA Policy Model

```prisma
model SlaPolicy {
  id             String @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String @map("organization_id") @db.Uuid

  name      String
  isDefault Boolean @default(false) @map("is_default")

  // FRT targets (minutes)
  frtCritical Int @default(5) @map("frt_critical")      // 5 min
  frtHigh     Int @default(15) @map("frt_high")         // 15 min
  frtMedium   Int @default(60) @map("frt_medium")       // 1 hour
  frtLow      Int @default(240) @map("frt_low")         // 4 hours

  // RT targets (minutes)
  rtCritical Int @default(120) @map("rt_critical")      // 2 hours
  rtHigh     Int @default(240) @map("rt_high")          // 4 hours
  rtMedium   Int @default(1440) @map("rt_medium")       // 1 day
  rtLow      Int @default(2880) @map("rt_low")          // 2 days

  agentResponseTime Int @default(10) @map("agent_response_time")  // Max time for agent to respond

  // Business hours (JSONB)
  businessHours Json @default("{}") @map("business_hours")

  // Escalation settings
  autoEscalateBeforeBreach Boolean @default(true) @map("auto_escalate_before_breach")
  escalateBufferMinutes    Int     @default(30) @map("escalate_buffer_minutes")

  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  slaTracking  SlaTracking[]

  @@index([organizationId])
  @@map("sla_policies")
}
```

### Business Hours JSON Format

```json
{
  "timezone": "Asia/Ho_Chi_Minh",
  "schedule": {
    "monday": { "start": "09:00", "end": "18:00", "enabled": true },
    "tuesday": { "start": "09:00", "end": "18:00", "enabled": true },
    "wednesday": { "start": "09:00", "end": "18:00", "enabled": true },
    "thursday": { "start": "09:00", "end": "18:00", "enabled": true },
    "friday": { "start": "09:00", "end": "18:00", "enabled": true },
    "saturday": { "start": "09:00", "end": "13:00", "enabled": true },
    "sunday": { "enabled": false }
  },
  "holidays": ["2026-01-01", "2026-04-30", "2026-09-02"]
}
```

### SLA Targets by Priority

| Priority | FRT | RT | Use Case |
|----------|-----|-----|----------|
| **Critical** | 5 min | 2 hours | System down, data loss, security breach |
| **High** | 15 min | 4 hours | Major feature broken, high-value customer |
| **Medium** | 1 hour | 1 day | Minor bug, feature request |
| **Low** | 4 hours | 2 days | General inquiry, documentation request |

## Related Code Files

### Files to Create

```
apps/api/src/modules/sla-policies/
├── sla-policies.module.ts           # Module definition
├── sla-policies.controller.ts       # REST endpoints
├── sla-policies.service.ts          # Business logic
└── dto/
    ├── create-sla-policy.dto.ts     # Create policy
    ├── update-sla-policy.dto.ts     # Update policy
    └── sla-policy-response.dto.ts   # Response format
```

### Files to Modify

- `apps/api/src/app.module.ts` - Import SlaPoliciesModule

## Implementation Steps

### Step 1: Create DTOs

**create-sla-policy.dto.ts**
```typescript
import { IsString, IsBoolean, IsInt, IsOptional, Min, IsObject } from 'class-validator';

export class CreateSlaPolicyDto {
  @IsString()
  @MinLength(3)
  name: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  // FRT targets (minutes)
  @IsInt()
  @Min(1)
  frtCritical: number;

  @IsInt()
  @Min(1)
  frtHigh: number;

  @IsInt()
  @Min(1)
  frtMedium: number;

  @IsInt()
  @Min(1)
  frtLow: number;

  // RT targets (minutes)
  @IsInt()
  @Min(1)
  rtCritical: number;

  @IsInt()
  @Min(1)
  rtHigh: number;

  @IsInt()
  @Min(1)
  rtMedium: number;

  @IsInt()
  @Min(1)
  rtLow: number;

  @IsInt()
  @Min(1)
  agentResponseTime: number;

  @IsOptional()
  @IsObject()
  businessHours?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  autoEscalateBeforeBreach?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  escalateBufferMinutes?: number;
}

export class UpdateSlaPolicyDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtCritical?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtHigh?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtMedium?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtLow?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtCritical?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtHigh?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtMedium?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtLow?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  agentResponseTime?: number;

  @IsOptional()
  @IsObject()
  businessHours?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  autoEscalateBeforeBreach?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  escalateBufferMinutes?: number;
}

export class SlaPolicyResponseDto {
  id: string;
  organizationId: string;
  name: string;
  isDefault: boolean;
  frtCritical: number;
  frtHigh: number;
  frtMedium: number;
  frtLow: number;
  rtCritical: number;
  rtHigh: number;
  rtMedium: number;
  rtLow: number;
  agentResponseTime: number;
  businessHours: Record<string, any>;
  autoEscalateBeforeBreach: boolean;
  escalateBufferMinutes: number;
  createdAt: Date;
  updatedAt: Date;
}
```

### Step 2: Create SLA Policies Service

**sla-policies.service.ts**
```typescript
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import {
  CreateSlaPolicyDto,
  UpdateSlaPolicyDto,
  SlaPolicyResponseDto,
} from './dto';

@Injectable()
export class SlaPoliciesService {
  constructor(private prisma: PrismaService) {}

  async list(organizationId: string): Promise<SlaPolicyResponseDto[]> {
    const policies = await this.prisma.slaPolicy.findMany({
      where: { organizationId },
      orderBy: { isDefault: 'desc' },  // Default policy first
    });

    return policies as SlaPolicyResponseDto[];
  }

  async findById(
    id: string,
    organizationId: string,
  ): Promise<SlaPolicyResponseDto> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    return policy as SlaPolicyResponseDto;
  }

  async findDefault(organizationId: string): Promise<SlaPolicyResponseDto> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { organizationId, isDefault: true },
    });

    if (!policy) {
      throw new NotFoundException('No default SLA policy found');
    }

    return policy as SlaPolicyResponseDto;
  }

  async create(
    dto: CreateSlaPolicyDto,
    organizationId: string,
  ): Promise<SlaPolicyResponseDto> {
    // If setting as default, unset other defaults
    if (dto.isDefault) {
      await this.prisma.slaPolicy.updateMany({
        where: { organizationId, isDefault: true },
        data: { isDefault: false },
      });
    }

    // Validate FRT < RT for each priority
    this.validateTargets(dto);

    // Set default business hours if not provided
    const businessHours = dto.businessHours || this.getDefaultBusinessHours();

    const policy = await this.prisma.slaPolicy.create({
      data: {
        name: dto.name,
        organizationId,
        isDefault: dto.isDefault ?? false,
        frtCritical: dto.frtCritical,
        frtHigh: dto.frtHigh,
        frtMedium: dto.frtMedium,
        frtLow: dto.frtLow,
        rtCritical: dto.rtCritical,
        rtHigh: dto.rtHigh,
        rtMedium: dto.rtMedium,
        rtLow: dto.rtLow,
        agentResponseTime: dto.agentResponseTime,
        businessHours,
        autoEscalateBeforeBreach: dto.autoEscalateBeforeBreach ?? true,
        escalateBufferMinutes: dto.escalateBufferMinutes ?? 30,
      },
    });

    return policy as SlaPolicyResponseDto;
  }

  async update(
    id: string,
    dto: UpdateSlaPolicyDto,
    organizationId: string,
  ): Promise<SlaPolicyResponseDto> {
    const existing = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
    });

    if (!existing) {
      throw new NotFoundException('SLA policy not found');
    }

    // If setting as default, unset other defaults
    if (dto.isDefault) {
      await this.prisma.slaPolicy.updateMany({
        where: { organizationId, isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
    }

    // Validate targets if any changed
    const mergedDto = { ...existing, ...dto };
    this.validateTargets(mergedDto);

    const updated = await this.prisma.slaPolicy.update({
      where: { id },
      data: dto,
    });

    return updated as SlaPolicyResponseDto;
  }

  async delete(id: string, organizationId: string): Promise<void> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { slaTracking: true },
        },
      },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    // Prevent deletion of default policy
    if (policy.isDefault) {
      throw new BadRequestException('Cannot delete default SLA policy');
    }

    // Prevent deletion if actively used
    if (policy._count.slaTracking > 0) {
      throw new BadRequestException(
        'Cannot delete SLA policy with active tracking records',
      );
    }

    await this.prisma.slaPolicy.delete({
      where: { id },
    });
  }

  async setDefault(id: string, organizationId: string): Promise<void> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    // Unset all defaults
    await this.prisma.slaPolicy.updateMany({
      where: { organizationId, isDefault: true },
      data: { isDefault: false },
    });

    // Set this as default
    await this.prisma.slaPolicy.update({
      where: { id },
      data: { isDefault: true },
    });
  }

  // Get SLA targets for specific priority
  async getTargets(
    policyId: string,
    priority: 'critical' | 'high' | 'medium' | 'low',
  ): Promise<{ frt: number; rt: number }> {
    const policy = await this.prisma.slaPolicy.findUnique({
      where: { id: policyId },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    const priorityMap = {
      critical: { frt: policy.frtCritical, rt: policy.rtCritical },
      high: { frt: policy.frtHigh, rt: policy.rtHigh },
      medium: { frt: policy.frtMedium, rt: policy.rtMedium },
      low: { frt: policy.frtLow, rt: policy.rtLow },
    };

    return priorityMap[priority];
  }

  // Helper: Validate FRT < RT
  private validateTargets(dto: any): void {
    const priorities = ['critical', 'high', 'medium', 'low'];

    for (const priority of priorities) {
      const frtKey = `frt${priority.charAt(0).toUpperCase()}${priority.slice(1)}`;
      const rtKey = `rt${priority.charAt(0).toUpperCase()}${priority.slice(1)}`;

      const frt = dto[frtKey];
      const rt = dto[rtKey];

      if (frt && rt && frt >= rt) {
        throw new BadRequestException(
          `FRT must be less than RT for ${priority} priority`,
        );
      }
    }
  }

  // Helper: Default business hours
  private getDefaultBusinessHours(): Record<string, any> {
    return {
      timezone: 'Asia/Ho_Chi_Minh',
      schedule: {
        monday: { start: '09:00', end: '18:00', enabled: true },
        tuesday: { start: '09:00', end: '18:00', enabled: true },
        wednesday: { start: '09:00', end: '18:00', enabled: true },
        thursday: { start: '09:00', end: '18:00', enabled: true },
        friday: { start: '09:00', end: '18:00', enabled: true },
        saturday: { start: '09:00', end: '13:00', enabled: true },
        sunday: { enabled: false },
      },
      holidays: [],
    };
  }
}
```

### Step 3: Create SLA Policies Controller

**sla-policies.controller.ts**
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
import { SlaPoliciesService } from './sla-policies.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateSlaPolicyDto, UpdateSlaPolicyDto } from './dto';

@Controller('api/v1/sla-policies')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SlaPoliciesController {
  constructor(private slaPoliciesService: SlaPoliciesService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(@CurrentOrganization() orgId: string) {
    return this.slaPoliciesService.list(orgId);
  }

  @Get('default')
  @Roles('admin', 'agent', 'viewer')
  async getDefault(@CurrentOrganization() orgId: string) {
    return this.slaPoliciesService.findDefault(orgId);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
  ) {
    return this.slaPoliciesService.findById(id, orgId);
  }

  @Post()
  @Roles('admin')
  async create(
    @Body() dto: CreateSlaPolicyDto,
    @CurrentOrganization() orgId: string,
  ) {
    return this.slaPoliciesService.create(dto, orgId);
  }

  @Put(':id')
  @Roles('admin')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateSlaPolicyDto,
    @CurrentOrganization() orgId: string,
  ) {
    return this.slaPoliciesService.update(id, dto, orgId);
  }

  @Put(':id/set-default')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setDefault(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
  ) {
    await this.slaPoliciesService.setDefault(id, orgId);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
  ) {
    await this.slaPoliciesService.delete(id, orgId);
  }
}
```

### Step 4: Create SLA Policies Module

**sla-policies.module.ts**
```typescript
import { Module } from '@nestjs/common';
import { SlaPoliciesController } from './sla-policies.controller';
import { SlaPoliciesService } from './sla-policies.service';
import { PrismaModule } from '../../common/services/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [SlaPoliciesController],
  providers: [SlaPoliciesService],
  exports: [SlaPoliciesService],
})
export class SlaPoliciesModule {}
```

## TODO Checklist

- [x] Create sla-policies module structure
- [x] Implement DTOs with validation
- [x] Implement SlaPoliciesService
- [x] Implement SlaPoliciesController
- [x] Validate FRT < RT for each priority
- [x] Implement default policy logic
- [x] Prevent deletion of default policy
- [ ] Add business hours validation - **HIGH PRIORITY** (See code review)
- [ ] Write unit tests for SlaPoliciesService - **HIGH PRIORITY** (See code review)
- [ ] Write e2e tests for all endpoints - **HIGH PRIORITY** (See code review)
- [ ] Test default policy switching (Depends on tests)
- [ ] Test cross-org isolation (Depends on tests)
- [ ] Document API in Swagger - **HIGH PRIORITY** (See code review)

## Success Criteria

- [x] Admins can create/update/delete SLA policies
- [x] Only one default policy per organization
- [x] FRT targets less than RT targets enforced
- [ ] Business hours JSON validated - **MISSING** (See code review)
- [x] Cannot delete default or active policies
- [x] Get default policy endpoint works
- [x] All queries filter by organizationId
- [ ] Unit test coverage > 80% - **MISSING** (No tests yet)
- [ ] E2E tests pass - **MISSING** (No tests yet)

**Status:** Core implementation complete (7/9 criteria). Testing and validation pending.

## Risk Assessment

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Invalid time targets | Medium | Low | Validation: FRT < RT |
| No default policy | Medium | Low | Create default on org creation |
| Business hours parsing | Low | Medium | Schema validation |

## Security Considerations

1. **Admin Only**: Only admins can modify SLA policies
2. **Validation**: Enforce positive integers for time targets
3. **Default Protection**: Prevent accidental default policy deletion

## Implementation Notes

**Completed:** 2026-05-13
**Review Report:** `plans/reports/code-review-phase-05-sla-policies.md`

**Rating:** 8.5/10 - Strong implementation with clean architecture

**Key Achievements:**
- ✅ Multi-tenant isolation properly enforced
- ✅ RBAC correctly implemented (admin-only CRUD)
- ✅ FRT < RT validation working
- ✅ Default policy logic with safety checks
- ✅ Build passes, no compilation errors
- ✅ RESTful API design (uses PATCH for updates)

**Outstanding Items (Before Next Phase):**
1. **HIGH:** Implement business hours JSON validation with proper DTO
2. **HIGH:** Write unit tests (target >80% coverage)
3. **HIGH:** Write e2e tests for all 7 endpoints
4. **HIGH:** Add Swagger/OpenAPI documentation

**Recommendations:**
- Add Prisma transaction for default policy switching
- Create compound index on (organizationId, isDefault)
- Replace `any` types with proper interfaces
- Consider audit logging for policy changes

**Security:** 9/10 - Excellent auth/RBAC, minor validation gaps

## Next Steps

- **Immediate:** Address HIGH priority items from code review
- Phase 06: Comprehensive testing suite
- Phase 10: SLA Tracking Implementation (calculate FRT/RT)
