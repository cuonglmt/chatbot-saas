# Phase 02: CRUD Service Layer

**Duration:** 1 hour
**Priority:** P0 (Critical Path)
**Status:** Pending
**Dependencies:** Phase 01 (Schema Migration) COMPLETE

## Context

Implement NestJS service layer for Knowledge Base CRUD operations following established patterns from Chatwoot integration. Focus on basic operations needed for document management and RAG integration.

## Key Insights

1. **Reuse Patterns:** Follow ChatwootContactService/MessageService patterns
2. **RLS Integration:** PrismaService middleware handles tenant isolation
3. **Simple Operations:** Create, Read, Update, Delete, List with filters
4. **No Chunking Yet:** Manual chunk creation only, automated chunking in Phase 05
5. **Status Management:** Track document processing lifecycle

## Requirements

### Functional Requirements
- Create knowledge base documents with validation
- Read single document by ID
- List documents with filtering (status, type, category, tags)
- Update document content and metadata
- Soft delete (set isActive=false)
- Basic chunk CRUD operations

### Non-Functional Requirements
- All operations respect RLS tenant isolation
- Input validation on all DTOs
- Comprehensive error handling
- Logging for debugging
- Performance: queries < 100ms for single document

## Architecture

### Module Structure

```
src/modules/knowledge-base/
├── knowledge-base.module.ts           # NestJS module definition
├── knowledge-base.service.ts          # Main CRUD service
├── knowledge-chunk.service.ts         # Chunk management service
├── knowledge-base.controller.ts       # API endpoints (Phase 03)
├── dto/
│   ├── create-knowledge-base.dto.ts
│   ├── update-knowledge-base.dto.ts
│   ├── query-knowledge-base.dto.ts
│   ├── create-knowledge-chunk.dto.ts
│   └── knowledge-base-response.dto.ts
└── interfaces/
    └── knowledge-base.interface.ts    # Type definitions
```

## Implementation Steps

### Step 1: Create Module Structure

```bash
cd /Users/thuclesy/chatbot-saas/apps/api/src/modules
mkdir -p knowledge-base/dto knowledge-base/interfaces
```

### Step 2: Define DTOs

**File:** `dto/create-knowledge-base.dto.ts`

```typescript
import { IsString, IsOptional, IsEnum, IsArray, IsUUID, MaxLength } from 'class-validator';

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

export enum KnowledgeVisibility {
  ORGANIZATION = 'organization',
  DEPARTMENT = 'department',
  PRIVATE = 'private',
}

export class CreateKnowledgeBaseDto {
  @IsString()
  @MaxLength(500)
  title: string;

  @IsString()
  content: string;

  @IsEnum(KnowledgeContentType)
  contentType: KnowledgeContentType;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string = 'vi';

  @IsEnum(KnowledgeSourceType)
  sourceType: KnowledgeSourceType;

  @IsOptional()
  @IsString()
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  sourceFilePath?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsEnum(KnowledgeVisibility)
  visibility?: KnowledgeVisibility = KnowledgeVisibility.ORGANIZATION;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedRoles?: string[];

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  metadata?: Record<string, any>;
}
```

**File:** `dto/update-knowledge-base.dto.ts`

```typescript
import { PartialType } from '@nestjs/mapped-types';
import { IsOptional, IsEnum } from 'class-validator';
import { CreateKnowledgeBaseDto } from './create-knowledge-base.dto';

export enum ProcessingStatus {
  DRAFT = 'draft',
  PROCESSING = 'processing',
  INDEXED = 'indexed',
  FAILED = 'failed',
}

export class UpdateKnowledgeBaseDto extends PartialType(CreateKnowledgeBaseDto) {
  @IsOptional()
  @IsEnum(ProcessingStatus)
  processingStatus?: ProcessingStatus;

  @IsOptional()
  errorMessage?: string;
}
```

**File:** `dto/query-knowledge-base.dto.ts`

```typescript
import { IsOptional, IsEnum, IsString, IsInt, Min, Max, IsArray } from 'class-validator';
import { Type } from 'class-transformer';
import { ProcessingStatus } from './update-knowledge-base.dto';
import { KnowledgeContentType, KnowledgeSourceType } from './create-knowledge-base.dto';

export class QueryKnowledgeBaseDto {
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

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number = 25;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  offset?: number = 0;

  @IsOptional()
  @IsString()
  search?: string; // Simple text search in title/content
}
```

**File:** `dto/create-knowledge-chunk.dto.ts`

```typescript
import { IsString, IsInt, IsUUID, IsOptional, Min } from 'class-validator';

export class CreateKnowledgeChunkDto {
  @IsUUID()
  knowledgeBaseId: string;

  @IsString()
  content: string;

  @IsInt()
  @Min(0)
  chunkIndex: number;

  @IsInt()
  @Min(0)
  startOffset: number;

  @IsInt()
  @Min(0)
  endOffset: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  tokenCount?: number;

  @IsOptional()
  metadata?: Record<string, any>;
}
```

### Step 3: Implement KnowledgeBaseService

**File:** `knowledge-base.service.ts`

```typescript
import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';
import { CreateKnowledgeBaseDto } from './dto/create-knowledge-base.dto';
import { UpdateKnowledgeBaseDto } from './dto/update-knowledge-base.dto';
import { QueryKnowledgeBaseDto } from './dto/query-knowledge-base.dto';

@Injectable()
export class KnowledgeBaseService {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Create a new knowledge base document
   */
  async create(organizationId: string, dto: CreateKnowledgeBaseDto, createdBy?: string) {
    this.logger.log(`Creating knowledge base document: ${dto.title} for org: ${organizationId}`);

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
    } catch (error) {
      this.logger.error(`Failed to create knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to create knowledge base document');
    }
  }

  /**
   * Find a knowledge base document by ID
   */
  async findOne(organizationId: string, id: string) {
    this.logger.debug(`Finding knowledge base: ${id} for org: ${organizationId}`);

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
          },
        },
      },
    });

    if (!knowledgeBase) {
      throw new NotFoundException(`Knowledge base document not found: ${id}`);
    }

    return knowledgeBase;
  }

  /**
   * List knowledge base documents with filtering
   */
  async findMany(organizationId: string, query: QueryKnowledgeBaseDto) {
    this.logger.debug(`Listing knowledge base documents for org: ${organizationId}`);

    const where: any = {
      organizationId,
      isActive: true,
    };

    if (query.status) {
      where.processingStatus = query.status;
    }

    if (query.contentType) {
      where.contentType = query.contentType;
    }

    if (query.sourceType) {
      where.sourceType = query.sourceType;
    }

    if (query.category) {
      where.category = query.category;
    }

    if (query.tags && query.tags.length > 0) {
      where.tags = { hasSome: query.tags };
    }

    if (query.departmentId) {
      where.departmentId = query.departmentId;
    }

    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { content: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.knowledgeBase.findMany({
        where,
        take: query.limit || 25,
        skip: query.offset || 0,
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
      items,
      total,
      limit: query.limit || 25,
      offset: query.offset || 0,
    };
  }

  /**
   * Update a knowledge base document
   */
  async update(organizationId: string, id: string, dto: UpdateKnowledgeBaseDto) {
    this.logger.log(`Updating knowledge base: ${id} for org: ${organizationId}`);

    // Verify ownership
    await this.findOne(organizationId, id);

    try {
      const updated = await this.prisma.knowledgeBase.update({
        where: { id },
        data: {
          title: dto.title,
          content: dto.content,
          contentType: dto.contentType,
          language: dto.language,
          sourceType: dto.sourceType,
          sourceUrl: dto.sourceUrl,
          sourceFilePath: dto.sourceFilePath,
          category: dto.category,
          tags: dto.tags,
          visibility: dto.visibility,
          allowedRoles: dto.allowedRoles,
          processingStatus: dto.processingStatus,
          errorMessage: dto.errorMessage,
          metadata: dto.metadata,
          departmentId: dto.departmentId,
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
    } catch (error) {
      this.logger.error(`Failed to update knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to update knowledge base document');
    }
  }

  /**
   * Soft delete a knowledge base document
   */
  async remove(organizationId: string, id: string) {
    this.logger.log(`Soft deleting knowledge base: ${id} for org: ${organizationId}`);

    // Verify ownership
    await this.findOne(organizationId, id);

    try {
      await this.prisma.knowledgeBase.update({
        where: { id },
        data: { isActive: false },
      });

      this.logger.log(`Knowledge base soft deleted: ${id}`);
      return { success: true, message: 'Document deleted successfully' };
    } catch (error) {
      this.logger.error(`Failed to delete knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to delete knowledge base document');
    }
  }

  /**
   * Update processing status
   */
  async updateStatus(
    organizationId: string,
    id: string,
    status: string,
    errorMessage?: string,
  ) {
    this.logger.log(`Updating status for KB: ${id} to ${status}`);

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

### Step 4: Implement KnowledgeChunkService

**File:** `knowledge-chunk.service.ts`

```typescript
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';
import { CreateKnowledgeChunkDto } from './dto/create-knowledge-chunk.dto';

@Injectable()
export class KnowledgeChunkService {
  private readonly logger = new Logger(KnowledgeChunkService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Create a knowledge chunk
   */
  async create(organizationId: string, dto: CreateKnowledgeChunkDto) {
    this.logger.debug(`Creating chunk for KB: ${dto.knowledgeBaseId}, index: ${dto.chunkIndex}`);

    // Verify knowledge base exists and belongs to org
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: {
        id: dto.knowledgeBaseId,
        organizationId,
      },
    });

    if (!kb) {
      throw new NotFoundException('Knowledge base document not found');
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

  /**
   * List chunks for a knowledge base document
   */
  async findByKnowledgeBase(organizationId: string, knowledgeBaseId: string) {
    this.logger.debug(`Fetching chunks for KB: ${knowledgeBaseId}`);

    return this.prisma.knowledgeChunk.findMany({
      where: {
        knowledgeBaseId,
        organizationId,
      },
      orderBy: { chunkIndex: 'asc' },
    });
  }

  /**
   * Delete all chunks for a knowledge base
   */
  async deleteByKnowledgeBase(organizationId: string, knowledgeBaseId: string) {
    this.logger.log(`Deleting all chunks for KB: ${knowledgeBaseId}`);

    await this.prisma.knowledgeChunk.deleteMany({
      where: {
        knowledgeBaseId,
        organizationId,
      },
    });

    return { success: true, message: 'All chunks deleted' };
  }
}
```

### Step 5: Create Module Definition

**File:** `knowledge-base.module.ts`

```typescript
import { Module } from '@nestjs/common';
import { KnowledgeBaseService } from './knowledge-base.service';
import { KnowledgeChunkService } from './knowledge-chunk.service';
import { KnowledgeBaseController } from './knowledge-base.controller';

@Module({
  controllers: [KnowledgeBaseController],
  providers: [KnowledgeBaseService, KnowledgeChunkService],
  exports: [KnowledgeBaseService, KnowledgeChunkService],
})
export class KnowledgeBaseModule {}
```

### Step 6: Register Module in AppModule

**File:** `src/app.module.ts`

```typescript
import { KnowledgeBaseModule } from './modules/knowledge-base/knowledge-base.module';

@Module({
  imports: [
    // ... existing modules
    KnowledgeBaseModule,
  ],
})
export class AppModule {}
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/`
- `/Users/thuclesy/chatbot-saas/apps/api/src/app.module.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/common/services/prisma.service.ts`

## Todo List

- [ ] Create module directory structure
- [ ] Implement all DTOs with validation
- [ ] Implement KnowledgeBaseService with CRUD operations
- [ ] Implement KnowledgeChunkService
- [ ] Create module definition file
- [ ] Register module in AppModule
- [ ] Add comprehensive logging
- [ ] Implement error handling
- [ ] Add JSDoc comments to public methods
- [ ] Test service methods manually with Prisma Studio

## Success Criteria

- [ ] All DTOs defined with proper validation
- [ ] KnowledgeBaseService implements create, read, update, delete
- [ ] KnowledgeChunkService manages chunk operations
- [ ] Module properly registered in AppModule
- [ ] RLS tenant isolation working via PrismaService
- [ ] Logging added for all major operations
- [ ] Error handling covers common failure cases
- [ ] Code follows NestJS best practices

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| RLS not working | High | Test with multiple organizations |
| Query performance | Medium | Add indexes, use explain analyze |
| DTO validation fails | Low | Comprehensive testing with invalid inputs |

## Security Considerations

- All operations verify organizationId ownership
- DTOs validate input data types and formats
- MaxLength constraints prevent memory issues
- RLS policies enforce database-level isolation

## Next Steps

After completion, proceed to:
- [Phase 03: API Endpoints](./phase-03-api-endpoints.md)
