---
phase: 04
title: "Knowledge Base Schema"
effort: 3h
priority: P0
status: pending
date: 2026-05-13
---

# Phase 04: Knowledge Base Schema

**Effort:** 3 hours
**Priority:** P0 (Critical)
**Status:** Pending

## Context Links

- [Prisma Schema](../../../apps/api/prisma/schema.prisma) - KnowledgeBase model
- [System Architecture](../../../docs/system-architecture.md)
- [Phase 03: Department Management](./phase-03-department-management.md)

## Overview

Implement knowledge base schema and management API for storing articles, FAQs, and learned responses with access control, categorization, and vector embeddings support.

**Note**: This phase focuses on CRUD operations and schema. Full vector search implementation is Phase 05 (RAG Search Engine).

## Key Insights

- **Vector Embeddings**: Schema already includes `embedding vector(768)` for vietnamese-embedding
- **Source Tracking**: Support 'notion', 'learned', 'manual' sources
- **Access Control**: Organization-level, department-level, or private visibility
- **Chunking**: Store content in chunks for better RAG performance
- **Versioning**: Track Notion sync timestamps for updates

## Requirements

### Functional Requirements

1. List knowledge base entries (paginated, filtered)
2. Get KB entry by ID
3. Create KB entry (admin/agent)
4. Update KB entry (admin/agent)
5. Delete KB entry (admin only)
6. Search by title/content (basic text search)
7. Filter by category, tags, source type
8. Bulk import from Notion (future phase)

### Non-Functional Requirements

- Response time: <200ms for list, <100ms for get
- Pagination: Default 20 items, max 100
- Text search: PostgreSQL full-text search
- Access control: Filter by visibility and department
- Audit: Track creation, updates, sync timestamps

## Architecture

### Knowledge Base Model

```prisma
model KnowledgeBase {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  departmentId   String?  @map("department_id") @db.Uuid

  // Content
  title         String
  content       String
  contentChunks String[] @map("content_chunks")  // For RAG

  // Vector embedding (768 dimensions)
  embedding     Unsupported("vector(768)")?

  // Categorization
  category String?
  tags     String[]

  // Source tracking
  sourceType       String   @map("source_type") // 'notion', 'learned', 'manual'
  notionPageId     String?  @map("notion_page_id")
  notionDatabaseId String?  @map("notion_database_id")

  // Access control
  visibility   String   @default("organization") // 'organization', 'department', 'private'
  allowedRoles String[] @map("allowed_roles")   // ['admin', 'agent', 'viewer']

  // Metadata
  notionUpdatedAt DateTime? @map("notion_updated_at") @db.Timestamptz
  syncedAt        DateTime? @map("synced_at") @db.Timestamptz
  createdBy       String?   @map("created_by") @db.Uuid
  metadata        Json      @default("{}")

  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz
  isActive  Boolean  @default(true) @map("is_active")

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  department   Department?  @relation(fields: [departmentId], references: [id], onDelete: SetNull)

  @@index([organizationId])
  @@index([departmentId])
  @@index([category])
  @@index([tags], type: Gin)
  @@index([sourceType])
  @@map("knowledge_base")
}
```

### Access Control Logic

```typescript
// Visibility levels
- "organization": All users in org can access
- "department": Only users in specific department can access
- "private": Only creator and admins can access

// Role-based access
- allowedRoles: ['admin', 'agent']  // Viewers cannot see
```

## Related Code Files

### Files to Create

```
apps/api/src/modules/knowledge-base/
├── knowledge-base.module.ts              # Module definition
├── knowledge-base.controller.ts          # REST endpoints
├── knowledge-base.service.ts             # Business logic
└── dto/
    ├── create-kb-entry.dto.ts            # Create KB entry
    ├── update-kb-entry.dto.ts            # Update KB entry
    ├── kb-entry-response.dto.ts          # Response format
    └── list-kb-entries-query.dto.ts      # Query params
```

### Files to Modify

- `apps/api/src/app.module.ts` - Import KnowledgeBaseModule

## Implementation Steps

### Step 1: Create DTOs

**create-kb-entry.dto.ts**
```typescript
import {
  IsString,
  IsOptional,
  IsArray,
  IsEnum,
  MinLength,
} from 'class-validator';

export class CreateKbEntryDto {
  @IsString()
  @MinLength(3)
  title: string;

  @IsString()
  @MinLength(10)
  content: string;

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

  @IsEnum(['organization', 'department', 'private'])
  visibility: string;

  @IsOptional()
  @IsArray()
  @IsEnum(['admin', 'agent', 'viewer'], { each: true })
  allowedRoles?: string[];

  @IsEnum(['notion', 'learned', 'manual'])
  sourceType: string;

  @IsOptional()
  @IsString()
  notionPageId?: string;

  @IsOptional()
  @IsString()
  notionDatabaseId?: string;
}

export class UpdateKbEntryDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsEnum(['organization', 'department', 'private'])
  visibility?: string;

  @IsOptional()
  @IsArray()
  allowedRoles?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListKbEntriesQueryDto {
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
  search?: string;  // Search in title and content

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  tags?: string;  // Comma-separated tags

  @IsOptional()
  @IsEnum(['notion', 'learned', 'manual'])
  sourceType?: string;

  @IsOptional()
  @IsEnum(['organization', 'department', 'private'])
  visibility?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;
}

export class KbEntryResponseDto {
  id: string;
  organizationId: string;
  departmentId?: string;
  title: string;
  content: string;
  contentChunks: string[];
  category?: string;
  tags: string[];
  sourceType: string;
  visibility: string;
  allowedRoles: string[];
  createdBy?: string;
  createdAt: Date;
  updatedAt: Date;
  isActive: boolean;
}
```

### Step 2: Create Knowledge Base Service

**knowledge-base.service.ts**
```typescript
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import {
  CreateKbEntryDto,
  UpdateKbEntryDto,
  ListKbEntriesQueryDto,
  KbEntryResponseDto,
} from './dto';

@Injectable()
export class KnowledgeBaseService {
  constructor(private prisma: PrismaService) {}

  async list(
    organizationId: string,
    userId: string,
    userRole: string,
    userDepartmentId: string | null,
    query: ListKbEntriesQueryDto,
  ): Promise<{ data: KbEntryResponseDto[]; pagination: any }> {
    const {
      page = 1,
      pageSize = 20,
      search,
      category,
      tags,
      sourceType,
      visibility,
      departmentId,
    } = query;

    const skip = (page - 1) * pageSize;

    const where: any = {
      organizationId,
      isActive: true,
    };

    // Access control filter
    where.OR = [
      // Organization-level visibility
      { visibility: 'organization' },
      // Department-level visibility (if user has department)
      ...(userDepartmentId
        ? [
            {
              visibility: 'department',
              departmentId: userDepartmentId,
            },
          ]
        : []),
      // Private visibility (only for admins or creators)
      ...(userRole === 'admin'
        ? [{ visibility: 'private' }]
        : [{ visibility: 'private', createdBy: userId }]),
    ];

    // Role-based filter
    where.allowedRoles = { has: userRole };

    // Search filter
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { content: { contains: search, mode: 'insensitive' } },
      ];
    }

    // Category filter
    if (category) {
      where.category = category;
    }

    // Tags filter
    if (tags) {
      const tagArray = tags.split(',').map((t) => t.trim());
      where.tags = { hasSome: tagArray };
    }

    // Source type filter
    if (sourceType) {
      where.sourceType = sourceType;
    }

    // Visibility filter
    if (visibility) {
      where.visibility = visibility;
    }

    // Department filter
    if (departmentId) {
      where.departmentId = departmentId;
    }

    const [entries, total] = await Promise.all([
      this.prisma.knowledgeBase.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          organizationId: true,
          departmentId: true,
          title: true,
          content: true,
          contentChunks: true,
          category: true,
          tags: true,
          sourceType: true,
          visibility: true,
          allowedRoles: true,
          createdBy: true,
          createdAt: true,
          updatedAt: true,
          isActive: true,
        },
      }),
      this.prisma.knowledgeBase.count({ where }),
    ]);

    return {
      data: entries as KbEntryResponseDto[],
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findById(
    id: string,
    organizationId: string,
    userId: string,
    userRole: string,
    userDepartmentId: string | null,
  ): Promise<KbEntryResponseDto> {
    const entry = await this.prisma.knowledgeBase.findFirst({
      where: {
        id,
        organizationId,
        isActive: true,
      },
    });

    if (!entry) {
      throw new NotFoundException('Knowledge base entry not found');
    }

    // Check access permissions
    const hasAccess = this.checkAccess(
      entry,
      userId,
      userRole,
      userDepartmentId,
    );

    if (!hasAccess) {
      throw new ForbiddenException('Access denied to this entry');
    }

    return entry as KbEntryResponseDto;
  }

  async create(
    dto: CreateKbEntryDto,
    organizationId: string,
    userId: string,
  ): Promise<KbEntryResponseDto> {
    // Validate department if specified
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

    // Chunk content for RAG (simple split by paragraphs)
    const contentChunks = this.chunkContent(dto.content);

    const entry = await this.prisma.knowledgeBase.create({
      data: {
        title: dto.title,
        content: dto.content,
        contentChunks,
        category: dto.category,
        tags: dto.tags || [],
        sourceType: dto.sourceType,
        visibility: dto.visibility,
        allowedRoles: dto.allowedRoles || ['admin', 'agent', 'viewer'],
        organizationId,
        departmentId: dto.departmentId,
        createdBy: userId,
        notionPageId: dto.notionPageId,
        notionDatabaseId: dto.notionDatabaseId,
      },
    });

    return entry as KbEntryResponseDto;
  }

  async update(
    id: string,
    dto: UpdateKbEntryDto,
    organizationId: string,
    userId: string,
    userRole: string,
  ): Promise<KbEntryResponseDto> {
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base entry not found');
    }

    // Only admin or creator can update
    if (userRole !== 'admin' && existing.createdBy !== userId) {
      throw new ForbiddenException('Only creator or admin can update');
    }

    // Re-chunk if content changed
    const updateData: any = { ...dto };
    if (dto.content) {
      updateData.contentChunks = this.chunkContent(dto.content);
    }

    const updated = await this.prisma.knowledgeBase.update({
      where: { id },
      data: updateData,
    });

    return updated as KbEntryResponseDto;
  }

  async delete(
    id: string,
    organizationId: string,
    userRole: string,
  ): Promise<void> {
    if (userRole !== 'admin') {
      throw new ForbiddenException('Only admins can delete KB entries');
    }

    const entry = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId },
    });

    if (!entry) {
      throw new NotFoundException('Knowledge base entry not found');
    }

    // Soft delete
    await this.prisma.knowledgeBase.update({
      where: { id },
      data: { isActive: false },
    });
  }

  // Helper: Check access permissions
  private checkAccess(
    entry: any,
    userId: string,
    userRole: string,
    userDepartmentId: string | null,
  ): boolean {
    // Check role permission
    if (!entry.allowedRoles.includes(userRole)) {
      return false;
    }

    // Check visibility
    if (entry.visibility === 'organization') {
      return true;
    }

    if (entry.visibility === 'department') {
      return entry.departmentId === userDepartmentId;
    }

    if (entry.visibility === 'private') {
      return userRole === 'admin' || entry.createdBy === userId;
    }

    return false;
  }

  // Helper: Chunk content for RAG
  private chunkContent(content: string, maxChunkSize = 500): string[] {
    // Simple chunking by paragraphs/sentences
    const paragraphs = content.split(/\n\n+/);
    const chunks: string[] = [];

    let currentChunk = '';
    for (const para of paragraphs) {
      if ((currentChunk + para).length > maxChunkSize && currentChunk) {
        chunks.push(currentChunk.trim());
        currentChunk = para;
      } else {
        currentChunk += (currentChunk ? '\n\n' : '') + para;
      }
    }

    if (currentChunk) {
      chunks.push(currentChunk.trim());
    }

    return chunks;
  }
}
```

### Step 3: Create Knowledge Base Controller

**knowledge-base.controller.ts**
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
import { KnowledgeBaseService } from './knowledge-base.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import {
  CreateKbEntryDto,
  UpdateKbEntryDto,
  ListKbEntriesQueryDto,
} from './dto';

@Controller('api/v1/knowledge-base')
@UseGuards(JwtAuthGuard, RolesGuard)
export class KnowledgeBaseController {
  constructor(private kbService: KnowledgeBaseService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
    @Query() query: ListKbEntriesQueryDto,
  ) {
    return this.kbService.list(
      orgId,
      user.userId,
      user.role,
      user.departmentId,
      query,
    );
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
  ) {
    return this.kbService.findById(
      id,
      orgId,
      user.userId,
      user.role,
      user.departmentId,
    );
  }

  @Post()
  @Roles('admin', 'agent')
  async create(
    @Body() dto: CreateKbEntryDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
  ) {
    return this.kbService.create(dto, orgId, user.userId);
  }

  @Put(':id')
  @Roles('admin', 'agent')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateKbEntryDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
  ) {
    return this.kbService.update(id, dto, orgId, user.userId, user.role);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
  ) {
    await this.kbService.delete(id, orgId, user.role);
  }
}
```

### Step 4: Create Knowledge Base Module

**knowledge-base.module.ts**
```typescript
import { Module } from '@nestjs/common';
import { KnowledgeBaseController } from './knowledge-base.controller';
import { KnowledgeBaseService } from './knowledge-base.service';
import { PrismaModule } from '../../common/services/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [KnowledgeBaseController],
  providers: [KnowledgeBaseService],
  exports: [KnowledgeBaseService],
})
export class KnowledgeBaseModule {}
```

## TODO Checklist

- [ ] Create knowledge-base module structure
- [ ] Implement DTOs with validation
- [ ] Implement KnowledgeBaseService with access control
- [ ] Implement KnowledgeBaseController
- [ ] Add content chunking logic
- [ ] Implement visibility-based filtering
- [ ] Implement role-based access checks
- [ ] Add full-text search support
- [ ] Write unit tests for KnowledgeBaseService
- [ ] Write e2e tests for all endpoints
- [ ] Test access control logic
- [ ] Test cross-org isolation
- [ ] Document API in Swagger

## Success Criteria

- [ ] Admins/agents can create KB entries
- [ ] Viewers can only read entries
- [ ] Visibility levels enforced (org/dept/private)
- [ ] Role-based access works correctly
- [ ] Content automatically chunked
- [ ] Search filters by title/content
- [ ] Tags and category filtering works
- [ ] Soft delete preserves data
- [ ] Unit test coverage > 80%
- [ ] E2E tests pass

## Risk Assessment

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Access control bypass | Critical | Low | Multi-layer permission checks |
| Content chunking errors | Medium | Medium | Test with various content sizes |
| Performance with large KB | Medium | Medium | Pagination + indexing |

## Security Considerations

1. **Access Control**: Multi-layer checks (visibility + roles + ownership)
2. **Content Sanitization**: Validate and sanitize user input
3. **Soft Delete**: Preserve data for audit trail
4. **Department Validation**: Verify department belongs to org

## Next Steps

- Phase 05: SLA Policies
- Phase 06: Testing
- Future: Vector embeddings generation (Phase 05 - RAG Search)
