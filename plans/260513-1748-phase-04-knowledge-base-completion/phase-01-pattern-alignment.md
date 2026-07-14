# Phase 01: Pattern Alignment with Phase 03

**Duration:** 4 hours
**Priority:** P0 (Critical)
**Status:** Pending
**Dependencies:** Phase 03 complete

## Context

Align Knowledge Base module with Phase 03 established patterns:
- JwtAuthGuard + RolesGuard on all endpoints
- @CurrentUser and @CurrentOrganization decorators
- Consistent pagination format { data, pagination }
- Proper error handling and logging
- AuditLogService integration (Phase 04 prepares for this)

## Key Insights

**Phase 03 Patterns (Reference):**
- Department controller uses: `@UseGuards(JwtAuthGuard, RolesGuard)`
- Decorators: `@CurrentUser()` and `@CurrentOrganization()`
- Pagination: `{ data: [], pagination: { total, page, pageSize, totalPages } }`
- Service: Inject AuditLogService for logging
- DTOs: Separate list/create/update DTOs with validation

**Current KB Module Issues:**
- Uses `@Request() req: any` instead of decorators
- Pagination format inconsistent: `{ items, total, limit, offset }`
- No guards on endpoints
- No role-based access control
- Manual organizationId extraction

## Requirements

### Functional Requirements
- All endpoints protected by JwtAuthGuard + RolesGuard
- Use @CurrentUser and @CurrentOrganization decorators
- Implement role-based permissions (admin, agent, viewer)
- Pagination format aligned with Phase 03
- Manual organizationId extraction removed

### Non-Functional Requirements
- No breaking changes to response structure (gradual migration)
- Backward compatible with existing clients
- Response time unchanged (<100ms)
- Code follows Phase 03 standards exactly

## Architecture

### File Changes

```
src/modules/knowledge-base/
├── knowledge-base.controller.ts       # MODIFY: Add guards, decorators
├── knowledge-base.service.ts          # MODIFY: Update pagination format
├── knowledge-chunk.service.ts         # MODIFY: Minor updates
├── dto/
│   ├── list-knowledge-base.dto.ts    # NEW: Replace QueryKnowledgeBaseDto
│   └── index.ts                       # MODIFY: Export new DTOs
└── interfaces/
    └── knowledge-base.interface.ts    # NEW: PaginatedKnowledgeBase type
```

## Implementation Steps

### Step 1: Create Pagination Interface (10 min)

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

export interface KnowledgeBaseWithChunks extends KnowledgeBase {
  chunks: {
    id: string;
    chunkIndex: number;
    content: string;
    tokenCount: number | null;
  }[];
  _count?: {
    chunks: number;
  };
}
```

### Step 2: Update ListKnowledgeBaseDto (15 min)

**File:** `dto/list-knowledge-base.dto.ts`

```typescript
import { IsOptional, IsEnum, IsString, IsInt, Min, Max, IsArray } from 'class-validator';
import { Type } from 'class-transformer';

export enum ProcessingStatus {
  DRAFT = 'draft',
  PROCESSING = 'processing',
  INDEXED = 'indexed',
  FAILED = 'failed',
}

export enum KnowledgeContentType {
  TEXT = 'text',
  FILE = 'file',
  URL = 'url',
}

export enum KnowledgeSourceType {
  MANUAL = 'manual',
  NOTION = 'notion',
  LEARNED = 'learned',
  UPLOAD = 'upload',
}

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
  search?: string;

  @IsOptional()
  @IsEnum(ProcessingStatus)
  status?: ProcessingStatus;

  @IsOptional()
  @IsEnum(KnowledgeContentType)
  contentType?: KnowledgeContentType;

  @IsOptional()
  @IsEnum(KnowledgeSourceType)
  sourceType?: KnowledgeSourceType;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  departmentId?: string;
}
```

### Step 3: Update KnowledgeBaseService (45 min)

**File:** `knowledge-base.service.ts`

**Changes:**
1. Update `findMany()` to `list()` with new pagination format
2. Add proper error messages
3. Remove deprecated `contentChunks` field from create

```typescript
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { Prisma } from '@prisma/client';
import {
  CreateKnowledgeBaseDto,
  UpdateKnowledgeBaseDto,
  ListKnowledgeBaseDto,
} from './dto';
import { PaginatedKnowledgeBase } from './interfaces/knowledge-base.interface';

@Injectable()
export class KnowledgeBaseService {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(private prisma: PrismaService) {}

  async create(
    organizationId: string,
    dto: CreateKnowledgeBaseDto,
    createdBy?: string,
  ) {
    this.logger.log(
      `Creating knowledge base: ${dto.title} for org: ${organizationId}`,
    );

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
          contentChunks: [], // Deprecated field
        },
        include: {
          organization: {
            select: { id: true, name: true, slug: true },
          },
          department: {
            select: { id: true, name: true, slug: true },
          },
        },
      });

      this.logger.log(`Knowledge base created: ${knowledgeBase.id}`);
      return knowledgeBase;
    } catch (error: any) {
      this.logger.error(
        `Failed to create knowledge base: ${error.message}`,
        error.stack,
      );
      throw new BadRequestException('Failed to create knowledge base');
    }
  }

  async findOne(organizationId: string, id: string) {
    const knowledgeBase = await this.prisma.knowledgeBase.findFirst({
      where: {
        id,
        organizationId,
        isActive: true,
      },
      include: {
        organization: {
          select: { id: true, name: true, slug: true },
        },
        department: {
          select: { id: true, name: true, slug: true },
        },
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
      throw new NotFoundException(`Knowledge base not found: ${id}`);
    }

    return knowledgeBase;
  }

  async list(
    organizationId: string,
    query: ListKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    const { page = 1, pageSize = 20, search, ...filters } = query;
    const skip = (page - 1) * pageSize;

    const where: Prisma.KnowledgeBaseWhereInput = {
      organizationId,
      isActive: true,
    };

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { content: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (filters.status) {
      where.processingStatus = filters.status;
    }

    if (filters.contentType) {
      where.contentType = filters.contentType;
    }

    if (filters.sourceType) {
      where.sourceType = filters.sourceType;
    }

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.tags && filters.tags.length > 0) {
      where.tags = { hasSome: filters.tags };
    }

    if (filters.departmentId) {
      where.departmentId = filters.departmentId;
    }

    const [data, total] = await Promise.all([
      this.prisma.knowledgeBase.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          organization: {
            select: { id: true, name: true, slug: true },
          },
          department: {
            select: { id: true, name: true, slug: true },
          },
          _count: {
            select: { chunks: true },
          },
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

  async update(
    organizationId: string,
    id: string,
    dto: UpdateKnowledgeBaseDto,
  ) {
    this.logger.log(`Updating knowledge base: ${id}`);

    await this.findOne(organizationId, id);

    try {
      const updated = await this.prisma.knowledgeBase.update({
        where: { id },
        data: {
          ...(dto.title && { title: dto.title }),
          ...(dto.content && { content: dto.content }),
          ...(dto.contentType && { contentType: dto.contentType }),
          ...(dto.language && { language: dto.language }),
          ...(dto.sourceType && { sourceType: dto.sourceType }),
          ...(dto.sourceUrl !== undefined && { sourceUrl: dto.sourceUrl }),
          ...(dto.sourceFilePath !== undefined && {
            sourceFilePath: dto.sourceFilePath,
          }),
          ...(dto.category !== undefined && { category: dto.category }),
          ...(dto.tags && { tags: dto.tags }),
          ...(dto.visibility && { visibility: dto.visibility }),
          ...(dto.allowedRoles && { allowedRoles: dto.allowedRoles }),
          ...(dto.processingStatus && {
            processingStatus: dto.processingStatus,
          }),
          ...(dto.errorMessage !== undefined && {
            errorMessage: dto.errorMessage,
          }),
          ...(dto.metadata && { metadata: dto.metadata }),
          ...(dto.departmentId !== undefined && {
            departmentId: dto.departmentId,
          }),
        },
        include: {
          organization: {
            select: { id: true, name: true, slug: true },
          },
          department: {
            select: { id: true, name: true, slug: true },
          },
        },
      });

      this.logger.log(`Knowledge base updated: ${id}`);
      return updated;
    } catch (error: any) {
      this.logger.error(
        `Failed to update knowledge base: ${error.message}`,
        error.stack,
      );
      throw new BadRequestException('Failed to update knowledge base');
    }
  }

  async remove(organizationId: string, id: string) {
    this.logger.log(`Deleting knowledge base: ${id}`);

    await this.findOne(organizationId, id);

    try {
      await this.prisma.knowledgeBase.update({
        where: { id },
        data: { isActive: false },
      });

      this.logger.log(`Knowledge base deleted: ${id}`);
      return { success: true };
    } catch (error: any) {
      this.logger.error(
        `Failed to delete knowledge base: ${error.message}`,
        error.stack,
      );
      throw new BadRequestException('Failed to delete knowledge base');
    }
  }

  async updateStatus(
    organizationId: string,
    id: string,
    status: string,
    errorMessage?: string,
  ) {
    await this.findOne(organizationId, id);

    return this.prisma.knowledgeBase.update({
      where: { id },
      data: {
        processingStatus: status,
        errorMessage,
      },
    });
  }
}
```

### Step 4: Update KnowledgeBaseController (90 min)

**File:** `knowledge-base.controller.ts`

**Major Changes:**
1. Add guards: `@UseGuards(JwtAuthGuard, RolesGuard)`
2. Replace `@Request()` with `@CurrentUser()` and `@CurrentOrganization()`
3. Add `@Roles()` decorator for RBAC
4. Update method names: `findAll()` → `list()`
5. Update return types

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
  @ApiResponse({ status: 400, description: 'Invalid input' })
  async create(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Body() createDto: CreateKnowledgeBaseDto,
  ) {
    this.logger.log(`Creating KB: ${createDto.title} by ${user.userId}`);

    const result = await this.knowledgeBaseService.create(
      orgId,
      createDto,
      user.userId,
    );

    return {
      success: true,
      data: result,
    };
  }

  @Get()
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'List knowledge base documents' })
  @ApiResponse({ status: 200, description: 'Documents retrieved' })
  async list(
    @CurrentOrganization() orgId: string,
    @Query() query: ListKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    return this.knowledgeBaseService.list(orgId, query);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Get knowledge base document' })
  @ApiResponse({ status: 200, description: 'Document retrieved' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  async findOne(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
  ) {
    const result = await this.knowledgeBaseService.findOne(orgId, id);
    return { success: true, data: result };
  }

  @Patch(':id')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Update knowledge base document' })
  @ApiResponse({ status: 200, description: 'Document updated' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  async update(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateKnowledgeBaseDto,
  ) {
    const result = await this.knowledgeBaseService.update(
      orgId,
      id,
      updateDto,
    );

    return { success: true, data: result };
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete knowledge base document' })
  @ApiResponse({ status: 204, description: 'Document deleted' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  async remove(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
  ) {
    await this.knowledgeBaseService.remove(orgId, id);
  }

  @Post(':id/chunks')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Create chunks for KB document' })
  @ApiResponse({ status: 201, description: 'Chunks created' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  async createChunks(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
    @Body() chunks: CreateKnowledgeChunkDto[],
  ) {
    this.logger.log(`Creating ${chunks.length} chunks for KB: ${id}`);

    // Verify KB exists
    await this.knowledgeBaseService.findOne(orgId, id);

    // Set knowledgeBaseId
    const chunksWithKbId = chunks.map((chunk) => ({
      ...chunk,
      knowledgeBaseId: id,
    }));

    const results = await this.knowledgeChunkService.createMany(
      orgId,
      chunksWithKbId,
    );

    return {
      success: true,
      data: results,
      message: `${results.length} chunks created`,
    };
  }

  @Get(':id/chunks')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'List chunks for KB document' })
  @ApiResponse({ status: 200, description: 'Chunks retrieved' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  async listChunks(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
  ) {
    // Verify KB exists
    await this.knowledgeBaseService.findOne(orgId, id);

    const chunks = await this.knowledgeChunkService.findByKnowledgeBase(
      orgId,
      id,
    );

    return { success: true, data: chunks };
  }
}
```

### Step 5: Update KnowledgeChunkService (30 min)

**File:** `knowledge-chunk.service.ts`

**Add `createMany()` method:**

```typescript
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { CreateKnowledgeChunkDto } from './dto';

@Injectable()
export class KnowledgeChunkService {
  private readonly logger = new Logger(KnowledgeChunkService.name);

  constructor(private prisma: PrismaService) {}

  async create(organizationId: string, dto: CreateKnowledgeChunkDto) {
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: {
        id: dto.knowledgeBaseId,
        organizationId,
      },
    });

    if (!kb) {
      throw new NotFoundException('Knowledge base not found');
    }

    return this.prisma.knowledgeChunk.create({
      data: {
        knowledgeBaseId: dto.knowledgeBaseId,
        organizationId,
        content: dto.content,
        chunkIndex: dto.chunkIndex,
        startOffset: dto.startOffset,
        endOffset: dto.endOffset,
        tokenCount: dto.tokenCount,
        metadata: dto.metadata || {},
      },
    });
  }

  async createMany(
    organizationId: string,
    chunks: CreateKnowledgeChunkDto[],
  ) {
    if (chunks.length === 0) {
      throw new BadRequestException('No chunks provided');
    }

    const knowledgeBaseId = chunks[0].knowledgeBaseId;

    // Verify KB exists
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: { id: knowledgeBaseId, organizationId },
    });

    if (!kb) {
      throw new NotFoundException('Knowledge base not found');
    }

    // Create all chunks in transaction
    const created = await this.prisma.$transaction(
      chunks.map((chunk) =>
        this.prisma.knowledgeChunk.create({
          data: {
            knowledgeBaseId: chunk.knowledgeBaseId,
            organizationId,
            content: chunk.content,
            chunkIndex: chunk.chunkIndex,
            startOffset: chunk.startOffset,
            endOffset: chunk.endOffset,
            tokenCount: chunk.tokenCount,
            metadata: chunk.metadata || {},
          },
        }),
      ),
    );

    this.logger.log(`Created ${created.length} chunks for KB: ${knowledgeBaseId}`);
    return created;
  }

  async findByKnowledgeBase(organizationId: string, knowledgeBaseId: string) {
    return this.prisma.knowledgeChunk.findMany({
      where: {
        knowledgeBaseId,
        organizationId,
      },
      orderBy: { chunkIndex: 'asc' },
    });
  }

  async deleteByKnowledgeBase(
    organizationId: string,
    knowledgeBaseId: string,
  ) {
    await this.prisma.knowledgeChunk.deleteMany({
      where: {
        knowledgeBaseId,
        organizationId,
      },
    });

    return { success: true };
  }
}
```

### Step 6: Update DTO Index Exports (5 min)

**File:** `dto/index.ts`

```typescript
export * from './create-knowledge-base.dto';
export * from './update-knowledge-base.dto';
export * from './list-knowledge-base.dto';
export * from './create-knowledge-chunk.dto';
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-chunk.service.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/dto/list-knowledge-base.dto.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/interfaces/knowledge-base.interface.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/departments.controller.ts` (reference)

## Todo List

- [ ] Create `interfaces/knowledge-base.interface.ts`
- [ ] Create `dto/list-knowledge-base.dto.ts`
- [ ] Update `knowledge-base.service.ts` (pagination format)
- [ ] Update `knowledge-base.controller.ts` (guards + decorators)
- [ ] Update `knowledge-chunk.service.ts` (add createMany)
- [ ] Update `dto/index.ts` (exports)
- [ ] Test all endpoints with JWT token
- [ ] Verify RBAC works (admin/agent/viewer)
- [ ] Verify pagination format matches Phase 03
- [ ] Run linter and fix any issues

## Success Criteria

- [ ] All endpoints use JwtAuthGuard + RolesGuard
- [ ] @CurrentUser and @CurrentOrganization decorators applied
- [ ] Pagination returns { data, pagination } format
- [ ] RBAC enforced (admin/agent/viewer roles)
- [ ] No manual @Request() extraction
- [ ] Response format consistent with Phase 03
- [ ] All tests pass after refactor
- [ ] No breaking changes to API contracts

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Breaking API changes | High | Keep response wrapper, test with clients |
| RBAC logic errors | Medium | Test all role combinations |
| Pagination bugs | Low | Unit test pagination logic |

## Security Considerations

- All endpoints now require authentication (JwtAuthGuard)
- Role-based permissions enforced (RolesGuard)
- organizationId automatically extracted (no manual injection)
- Viewer role: Read-only access
- Agent role: Read + Create + Update
- Admin role: Full access including Delete

## Next Steps

After completion, proceed to:
- **Phase 02:** Full-Text Search Implementation
