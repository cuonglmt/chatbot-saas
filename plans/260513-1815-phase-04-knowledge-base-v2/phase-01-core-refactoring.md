# Phase 01: Core Refactoring (Guards + Pagination + Visibility)

**Duration:** 5 hours
**Priority:** P0 (Critical - blocks other work)
**Status:** Pending

## Context

Consolidate Pattern Alignment + Visibility Filtering into single phase. This is blocking work that affects all endpoints.

**Scope:**
- Guards + decorators (Phase 03 alignment)
- Pagination format standardization
- Visibility filtering (org/dept/private)

**Out of scope:**
- Full-text search (deferred to Phase 05)
- Category management (simple string field only)

## Implementation Steps

### Step 1: Create Interfaces (15 min)

**File:** `interfaces/knowledge-base.interface.ts`

```typescript
import { KnowledgeBase } from '@prisma/client';

export interface PaginatedKnowledgeBase {
  data: KnowledgeBase[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}

export interface VisibilityContext {
  userId: string;
  userRole: string;
  departmentId?: string;
  organizationId: string;
}
```

### Step 2: Create Visibility Filter (45 min)

**File:** `utils/visibility-filter.ts`

```typescript
import { Prisma } from '@prisma/client';

export interface VisibilityContext {
  userId: string;
  userRole: string;
  departmentId?: string;
  organizationId: string;
}

export class VisibilityFilter {
  static buildWhere(context: VisibilityContext): Prisma.KnowledgeBaseWhereInput {
    const { userId, userRole, departmentId, organizationId } = context;

    const baseWhere: Prisma.KnowledgeBaseWhereInput = {
      organizationId,
      isActive: true,
    };

    // Admin has full access
    if (userRole === 'admin') {
      return baseWhere;
    }

    // Non-admin: apply visibility rules
    return {
      ...baseWhere,
      OR: [
        { visibility: 'organization' },
        ...(departmentId ? [{ visibility: 'department', departmentId }] : []),
        { visibility: 'private', createdBy: userId },
      ],
    };
  }

  static canAccess(
    document: {
      visibility: string;
      departmentId?: string | null;
      createdBy?: string | null;
      organizationId: string;
    },
    context: VisibilityContext,
  ): boolean {
    if (document.organizationId !== context.organizationId) return false;
    if (context.userRole === 'admin') return true;
    if (document.visibility === 'organization') return true;
    if (document.visibility === 'department' && context.departmentId && document.departmentId === context.departmentId) return true;
    if (document.visibility === 'private' && document.createdBy === context.userId) return true;
    return false;
  }

  static canUpdate(document: { visibility: string; createdBy?: string | null; organizationId: string }, context: VisibilityContext): boolean {
    if (context.userRole === 'admin') return true;
    if (context.userRole === 'agent') {
      return this.canAccess(document, context) && document.createdBy === context.userId;
    }
    return false;
  }

  static canDelete(document: { createdBy?: string | null }, context: VisibilityContext): boolean {
    return context.userRole === 'admin' || document.createdBy === context.userId;
  }
}
```

### Step 3: Update DTOs (30 min)

**File:** `dto/list-knowledge-base.dto.ts`

```typescript
import { IsOptional, IsEnum, IsString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class ListKnowledgeBaseDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  pageSize?: number = 20;

  @IsOptional()
  @IsString()
  search?: string; // Simple LIKE search (no FTS)

  @IsOptional()
  @IsEnum(['draft', 'processing', 'indexed', 'failed'])
  status?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;
}
```

**Update:** `dto/index.ts`

```typescript
export * from './create-knowledge-base.dto';
export * from './update-knowledge-base.dto';
export * from './list-knowledge-base.dto';
export * from './create-knowledge-chunk.dto';
```

### Step 4: Update Service (120 min)

**File:** `knowledge-base.service.ts`

Key changes:
1. Add `getUserContext()` helper
2. Update `list()` with visibility + pagination
3. Update `findOne()` with access check
4. Update `update()` with permission check
5. Update `remove()` with permission check
6. Simple LIKE search (no FTS)

```typescript
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { Prisma } from '@prisma/client';
import {
  CreateKnowledgeBaseDto,
  UpdateKnowledgeBaseDto,
  ListKnowledgeBaseDto,
} from './dto';
import { PaginatedKnowledgeBase, VisibilityContext } from './interfaces/knowledge-base.interface';
import { VisibilityFilter } from './utils/visibility-filter';

@Injectable()
export class KnowledgeBaseService {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(private prisma: PrismaService) {}

  private async getUserContext(organizationId: string, userId: string): Promise<VisibilityContext> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
      select: { id: true, role: true, departmentId: true, organizationId: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      userId: user.id,
      userRole: user.role,
      departmentId: user.departmentId || undefined,
      organizationId: user.organizationId,
    };
  }

  async list(organizationId: string, userId: string, query: ListKnowledgeBaseDto): Promise<PaginatedKnowledgeBase> {
    const { page = 1, pageSize = 20, search, ...filters } = query;
    const skip = (page - 1) * pageSize;

    const context = await this.getUserContext(organizationId, userId);
    const visibilityWhere = VisibilityFilter.buildWhere(context);

    const where: Prisma.KnowledgeBaseWhereInput = {
      ...visibilityWhere,
    };

    // Simple LIKE search (no FTS)
    if (search && search.trim()) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { content: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (filters.status) where.processingStatus = filters.status;
    if (filters.category) where.category = filters.category;
    if (filters.departmentId) where.departmentId = filters.departmentId;

    const [data, total] = await Promise.all([
      this.prisma.knowledgeBase.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          department: { select: { id: true, name: true, slug: true } },
          _count: { select: { chunks: true } },
        },
      }),
      this.prisma.knowledgeBase.count({ where }),
    ]);

    return {
      data,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findOne(organizationId: string, userId: string, id: string) {
    const context = await this.getUserContext(organizationId, userId);

    const knowledgeBase = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        department: { select: { id: true, name: true, slug: true } },
        chunks: {
          orderBy: { chunkIndex: 'asc' },
          select: {
            id: true,
            chunkIndex: true,
            content: true,
            tokenCount: true,
            startOffset: true,
            endOffset: true,
            metadata: true,
            createdAt: true,
          },
        },
      },
    });

    if (!knowledgeBase) {
      throw new NotFoundException('Knowledge base not found');
    }

    if (!VisibilityFilter.canAccess(knowledgeBase, context)) {
      throw new ForbiddenException('Access denied');
    }

    return knowledgeBase;
  }

  async create(organizationId: string, dto: CreateKnowledgeBaseDto, createdBy?: string) {
    this.logger.log(`Creating knowledge base: ${dto.title}`);

    try {
      const knowledgeBase = await this.prisma.knowledgeBase.create({
        data: {
          organizationId,
          departmentId: dto.departmentId,
          title: dto.title,
          content: dto.content,
          contentType: dto.contentType,
          language: dto.language || 'vi',
          sourceType: dto.sourceType,
          sourceUrl: dto.sourceUrl,
          sourceFilePath: dto.sourceFilePath,
          category: dto.category,
          tags: dto.tags || [],
          visibility: dto.visibility || 'organization',
          allowedRoles: dto.allowedRoles || [],
          metadata: dto.metadata || {},
          createdBy,
          processingStatus: 'draft',
          contentChunks: [],
        },
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          department: { select: { id: true, name: true, slug: true } },
        },
      });

      this.logger.log(`Knowledge base created: ${knowledgeBase.id}`);
      return knowledgeBase;
    } catch (error: any) {
      this.logger.error(`Failed to create knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to create knowledge base');
    }
  }

  async update(organizationId: string, userId: string, id: string, dto: UpdateKnowledgeBaseDto) {
    this.logger.log(`Updating knowledge base: ${id}`);

    const context = await this.getUserContext(organizationId, userId);
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base not found');
    }

    if (!VisibilityFilter.canUpdate(existing, context)) {
      throw new ForbiddenException('You do not have permission to update this document');
    }

    try {
      const updated = await this.prisma.knowledgeBase.update({
        where: { id },
        data: {
          ...(dto.title && { title: dto.title }),
          ...(dto.content && { content: dto.content }),
          ...(dto.contentType && { contentType: dto.contentType }),
          ...(dto.visibility && { visibility: dto.visibility }),
          ...(dto.category !== undefined && { category: dto.category }),
          ...(dto.tags && { tags: dto.tags }),
          ...(dto.processingStatus && { processingStatus: dto.processingStatus }),
          ...(dto.departmentId !== undefined && { departmentId: dto.departmentId }),
        },
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          department: { select: { id: true, name: true, slug: true } },
        },
      });

      this.logger.log(`Knowledge base updated: ${id}`);
      return updated;
    } catch (error: any) {
      this.logger.error(`Failed to update knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to update knowledge base');
    }
  }

  async remove(organizationId: string, userId: string, id: string) {
    this.logger.log(`Deleting knowledge base: ${id}`);

    const context = await this.getUserContext(organizationId, userId);
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base not found');
    }

    if (!VisibilityFilter.canDelete(existing, context)) {
      throw new ForbiddenException('You do not have permission to delete this document');
    }

    try {
      await this.prisma.knowledgeBase.update({
        where: { id },
        data: { isActive: false },
      });

      this.logger.log(`Knowledge base deleted: ${id}`);
      return { success: true };
    } catch (error: any) {
      this.logger.error(`Failed to delete knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to delete knowledge base');
    }
  }

  async updateStatus(organizationId: string, id: string, status: string, errorMessage?: string) {
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId },
    });

    if (!kb) {
      throw new NotFoundException('Knowledge base not found');
    }

    return this.prisma.knowledgeBase.update({
      where: { id },
      data: { processingStatus: status, errorMessage },
    });
  }
}
```

### Step 5: Update Controller (60 min)

**File:** `knowledge-base.controller.ts`

```typescript
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Logger,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { KnowledgeBaseService } from './knowledge-base.service';
import { KnowledgeChunkService } from './knowledge-chunk.service';
import {
  CreateKnowledgeBaseDto,
  UpdateKnowledgeBaseDto,
  ListKnowledgeBaseDto,
  CreateKnowledgeChunkDto,
} from './dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { UserPayload } from '../users/interfaces/user.interface';
import { PaginatedKnowledgeBase } from './interfaces/knowledge-base.interface';

@ApiTags('Knowledge Base')
@ApiBearerAuth()
@Controller('knowledge-base')
@UseGuards(JwtAuthGuard, RolesGuard)
export class KnowledgeBaseController {
  private readonly logger = new Logger(KnowledgeBaseController.name);

  constructor(
    private readonly knowledgeBaseService: KnowledgeBaseService,
    private readonly knowledgeChunkService: KnowledgeChunkService,
  ) {}

  @Post()
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Create knowledge base document' })
  @ApiResponse({ status: 201, description: 'Document created' })
  async create(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Body() createDto: CreateKnowledgeBaseDto,
  ) {
    const result = await this.knowledgeBaseService.create(orgId, createDto, user.userId);
    return { success: true, data: result };
  }

  @Get()
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'List knowledge base documents' })
  @ApiResponse({ status: 200, description: 'Documents retrieved' })
  async list(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Query() query: ListKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    return this.knowledgeBaseService.list(orgId, user.userId, query);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Get knowledge base document' })
  @ApiResponse({ status: 200, description: 'Document retrieved' })
  async findOne(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    const result = await this.knowledgeBaseService.findOne(orgId, user.userId, id);
    return { success: true, data: result };
  }

  @Patch(':id')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Update knowledge base document' })
  @ApiResponse({ status: 200, description: 'Document updated' })
  async update(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body() updateDto: UpdateKnowledgeBaseDto,
  ) {
    const result = await this.knowledgeBaseService.update(orgId, user.userId, id, updateDto);
    return { success: true, data: result };
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete knowledge base document' })
  @ApiResponse({ status: 204, description: 'Document deleted' })
  async remove(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    await this.knowledgeBaseService.remove(orgId, user.userId, id);
  }

  @Post(':id/chunks')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Create chunks for KB document' })
  @ApiResponse({ status: 201, description: 'Chunks created' })
  async createChunks(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body() chunks: CreateKnowledgeChunkDto[],
  ) {
    await this.knowledgeBaseService.findOne(orgId, user.userId, id);

    const chunksWithKbId = chunks.map((chunk) => ({
      ...chunk,
      knowledgeBaseId: id,
    }));

    const results = await this.knowledgeChunkService.createMany(orgId, chunksWithKbId);
    return { success: true, data: results, message: `${results.length} chunks created` };
  }

  @Get(':id/chunks')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'List chunks for KB document' })
  @ApiResponse({ status: 200, description: 'Chunks retrieved' })
  async listChunks(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    await this.knowledgeBaseService.findOne(orgId, user.userId, id);
    const chunks = await this.knowledgeChunkService.findByKnowledgeBase(orgId, id);
    return { success: true, data: chunks };
  }
}
```

## Related Files

- `src/modules/knowledge-base/knowledge-base.controller.ts`
- `src/modules/knowledge-base/knowledge-base.service.ts`
- `src/modules/knowledge-base/dto/list-knowledge-base.dto.ts`
- `src/modules/knowledge-base/interfaces/knowledge-base.interface.ts`
- `src/modules/knowledge-base/utils/visibility-filter.ts`

## Todo List

- [ ] Create interfaces
- [ ] Create VisibilityFilter utility
- [ ] Update DTOs
- [ ] Update service (getUserContext + list + findOne + update + remove)
- [ ] Update controller (guards + decorators)
- [ ] Test all endpoints with JWT token
- [ ] Verify RBAC works (admin/agent/viewer)
- [ ] Verify visibility filtering
- [ ] Verify pagination format

## Success Criteria

- [ ] All endpoints use guards + decorators
- [ ] Pagination returns correct format
- [ ] Visibility filtering works
- [ ] RBAC enforced correctly
- [ ] Simple search works (no FTS needed)
- [ ] No breaking changes

## Next Steps

After completion, proceed to Phase 02: Audit Logging + Enhancements
