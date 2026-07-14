# Phase 02: Audit Logging + Enhancements

**Duration:** 3 hours
**Priority:** P1
**Status:** Pending
**Dependencies:** Phase 01 complete

## Context

Add audit logging for compliance and integrate enhancements. Keep it simple - no FTS, no extensive documentation.

**Scope:**
- Audit logging (create/update/delete)
- KnowledgeChunkService createMany()
- Swagger decorators (auto-generated docs)

**Out of scope:**
- Full-text search migration
- Separate documentation phase
- Unit tests (E2E in Phase 03)

## Implementation Steps

### Step 1: Extend AuditLogService (15 min)

**File:** `common/services/audit-log.service.ts`

Add KB action types:

```typescript
export interface AuditLogEntry {
  userId: string;
  organizationId: string;
  action:
    | 'USER_CREATED' | 'USER_UPDATED' | 'USER_DELETED' | 'ROLE_CHANGED'
    | 'DEPARTMENT_CREATED' | 'DEPARTMENT_UPDATED' | 'DEPARTMENT_DELETED'
    | 'KB_CREATED' | 'KB_UPDATED' | 'KB_DELETED' | 'KB_STATUS_CHANGED' | 'KB_VISIBILITY_CHANGED'; // NEW
  entityType: string;
  entityId: string;
  changes?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}
```

### Step 2: Inject AuditLogService (10 min)

**File:** `knowledge-base.module.ts`

```typescript
import { Module } from '@nestjs/common';
import { KnowledgeBaseService } from './knowledge-base.service';
import { KnowledgeChunkService } from './knowledge-chunk.service';
import { KnowledgeBaseController } from './knowledge-base.controller';
import { AuditLogService } from '../../common/services/audit-log.service';
import { PrismaService } from '../../common/services/prisma.service';

@Module({
  controllers: [KnowledgeBaseController],
  providers: [
    KnowledgeBaseService,
    KnowledgeChunkService,
    AuditLogService,
    PrismaService,
  ],
  exports: [KnowledgeBaseService, KnowledgeChunkService],
})
export class KnowledgeBaseModule {}
```

### Step 3: Add Audit Logging to Service (60 min)

**File:** `knowledge-base.service.ts`

Update constructor and methods:

```typescript
import { AuditLogService } from '../../common/services/audit-log.service';

@Injectable()
export class KnowledgeBaseService {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService, // NEW
  ) {}

  private getAuditFields(kb: any) {
    return {
      id: kb.id,
      title: kb.title,
      contentType: kb.contentType,
      sourceType: kb.sourceType,
      category: kb.category,
      tags: kb.tags,
      visibility: kb.visibility,
      processingStatus: kb.processingStatus,
      departmentId: kb.departmentId,
      createdBy: kb.createdBy,
      isActive: kb.isActive,
    };
  }

  async create(organizationId: string, dto: CreateKnowledgeBaseDto, createdBy?: string) {
    this.logger.log(`Creating knowledge base: ${dto.title}`);

    try {
      const knowledgeBase = await this.prisma.knowledgeBase.create({
        // ... existing create data ...
      });

      // Audit log
      if (createdBy) {
        await this.auditLogService.log({
          userId: createdBy,
          organizationId,
          action: 'KB_CREATED',
          entityType: 'knowledge_base',
          entityId: knowledgeBase.id,
          changes: {
            after: this.getAuditFields(knowledgeBase),
          },
        });
      }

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
        // ... existing update data ...
      });

      // Audit log with before/after
      const action = dto.visibility && dto.visibility !== existing.visibility
        ? 'KB_VISIBILITY_CHANGED'
        : dto.processingStatus && dto.processingStatus !== existing.processingStatus
        ? 'KB_STATUS_CHANGED'
        : 'KB_UPDATED';

      await this.auditLogService.log({
        userId,
        organizationId,
        action,
        entityType: 'knowledge_base',
        entityId: id,
        changes: {
          before: this.getAuditFields(existing),
          after: this.getAuditFields(updated),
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

      // Audit log
      await this.auditLogService.log({
        userId,
        organizationId,
        action: 'KB_DELETED',
        entityType: 'knowledge_base',
        entityId: id,
        changes: {
          before: this.getAuditFields(existing),
        },
      });

      this.logger.log(`Knowledge base deleted: ${id}`);
      return { success: true };
    } catch (error: any) {
      this.logger.error(`Failed to delete knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to delete knowledge base');
    }
  }
}
```

### Step 4: Update KnowledgeChunkService (30 min)

**File:** `knowledge-chunk.service.ts`

Add `createMany()` method:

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

  async createMany(organizationId: string, chunks: CreateKnowledgeChunkDto[]) {
    if (chunks.length === 0) {
      throw new BadRequestException('No chunks provided');
    }

    const knowledgeBaseId = chunks[0].knowledgeBaseId;

    const kb = await this.prisma.knowledgeBase.findFirst({
      where: { id: knowledgeBaseId, organizationId },
    });

    if (!kb) {
      throw new NotFoundException('Knowledge base not found');
    }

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

  async deleteByKnowledgeBase(organizationId: string, knowledgeBaseId: string) {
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

### Step 5: Enhance Swagger Decorators (45 min)

**File:** `knowledge-base.controller.ts`

Add detailed Swagger documentation:

```typescript
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
  ApiParam,
} from '@nestjs/swagger';

@ApiTags('Knowledge Base')
@ApiBearerAuth()
@Controller('knowledge-base')
@UseGuards(JwtAuthGuard, RolesGuard)
export class KnowledgeBaseController {
  @Post()
  @Roles('admin', 'agent')
  @ApiOperation({
    summary: 'Create knowledge base document',
    description: 'Create new KB document with visibility control',
  })
  @ApiResponse({
    status: 201,
    description: 'Document created successfully',
    schema: {
      example: {
        success: true,
        data: {
          id: '123e4567-e89b-12d3-a456-426614174000',
          title: 'User Guide',
          visibility: 'organization',
          processingStatus: 'draft',
          createdAt: '2026-05-13T10:00:00Z',
        },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid input' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  async create(...) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({
    summary: 'List knowledge base documents',
    description: 'List KB with pagination, filters, visibility enforcement',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, type: Number, example: 20 })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, enum: ['draft', 'processing', 'indexed', 'failed'] })
  @ApiQuery({ name: 'category', required: false, type: String })
  @ApiResponse({
    status: 200,
    description: 'Documents retrieved',
    schema: {
      example: {
        data: [],
        pagination: {
          total: 100,
          page: 1,
          pageSize: 20,
          totalPages: 5,
        },
      },
    },
  })
  async list(...) {}

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Get knowledge base document' })
  @ApiParam({ name: 'id', description: 'KB document ID' })
  @ApiResponse({ status: 200, description: 'Document retrieved' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 403, description: 'Access denied' })
  async findOne(...) {}

  @Patch(':id')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Update knowledge base document' })
  @ApiParam({ name: 'id', description: 'KB document ID' })
  @ApiResponse({ status: 200, description: 'Document updated' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 403, description: 'Permission denied' })
  async update(...) {}

  @Delete(':id')
  @Roles('admin')
  @ApiOperation({ summary: 'Delete knowledge base document' })
  @ApiParam({ name: 'id', description: 'KB document ID' })
  @ApiResponse({ status: 204, description: 'Document deleted' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 403, description: 'Permission denied' })
  async remove(...) {}

  // ... chunks endpoints with Swagger decorators
}
```

### Step 6: Compile Check (10 min)

Run compile to verify no errors:

```bash
cd /Users/thuclesy/chatbot-saas/apps/api
npm run build
```

Fix any compilation errors before proceeding to Phase 03.

## Related Files

- `src/common/services/audit-log.service.ts`
- `src/modules/knowledge-base/knowledge-base.module.ts`
- `src/modules/knowledge-base/knowledge-base.service.ts`
- `src/modules/knowledge-base/knowledge-chunk.service.ts`
- `src/modules/knowledge-base/knowledge-base.controller.ts`

## Todo List

- [ ] Extend AuditLogService action types
- [ ] Inject AuditLogService in module
- [ ] Add getAuditFields() helper
- [ ] Add audit logging to create()
- [ ] Add audit logging to update()
- [ ] Add audit logging to remove()
- [ ] Update KnowledgeChunkService (createMany)
- [ ] Enhance Swagger decorators
- [ ] Run compile check
- [ ] Fix any errors

## Success Criteria

- [ ] Audit logging works for create/update/delete
- [ ] Before/after state captured
- [ ] KnowledgeChunkService createMany() works
- [ ] Swagger docs auto-generated
- [ ] No compilation errors
- [ ] No sensitive data in audit logs

## Next Steps

After completion, proceed to Phase 03: Testing + Integration
