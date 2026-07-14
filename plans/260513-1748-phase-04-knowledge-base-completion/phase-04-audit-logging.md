# Phase 04: Audit Logging Integration

**Duration:** 2 hours
**Priority:** P1
**Status:** Pending
**Dependencies:** Phase 01 (Pattern Alignment), Phase 03 (Visibility) complete

## Context

Integrate AuditLogService to track all Knowledge Base mutations (create, update, delete) for compliance, debugging, and user activity tracking.

## Key Insights

**Audit Log Actions (Extend existing):**
- `KB_CREATED`: New document created
- `KB_UPDATED`: Document updated
- `KB_DELETED`: Document soft deleted
- `KB_STATUS_CHANGED`: Processing status changed
- `KB_VISIBILITY_CHANGED`: Visibility level changed

**Audit Log Entry Structure:**
```typescript
{
  userId: string;
  organizationId: string;
  action: 'KB_CREATED' | 'KB_UPDATED' | 'KB_DELETED';
  entityType: 'knowledge_base';
  entityId: string;
  changes?: {
    before: Partial<KnowledgeBase>;
    after: Partial<KnowledgeBase>;
  };
  ipAddress?: string;
  userAgent?: string;
}
```

## Requirements

### Functional Requirements
- Log create, update, delete operations
- Capture before/after state for updates
- Include user IP and user agent
- Link to user and organization
- Queryable by entity (KB document)

### Non-Functional Requirements
- Async logging (non-blocking)
- No impact on response time
- Secure: No sensitive data in logs
- Retention: Follow org retention policy

## Architecture

### Service Integration

```typescript
@Injectable()
export class KnowledgeBaseService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService, // Inject
  ) {}

  async create(...) {
    const result = await this.prisma.knowledgeBase.create(...);

    // Log creation
    await this.auditLogService.log({
      userId,
      organizationId,
      action: 'KB_CREATED',
      entityType: 'knowledge_base',
      entityId: result.id,
      changes: { after: result },
    });

    return result;
  }
}
```

## Implementation Steps

### Step 1: Extend AuditLogService Actions (15 min)

**File:** `common/services/audit-log.service.ts`

Update action types:

```typescript
export interface AuditLogEntry {
  userId: string;
  organizationId: string;
  action:
    | 'USER_CREATED' | 'USER_UPDATED' | 'USER_DELETED' | 'ROLE_CHANGED' | 'PASSWORD_CHANGED'
    | 'DEPARTMENT_CREATED' | 'DEPARTMENT_UPDATED' | 'DEPARTMENT_DELETED'
    | 'KB_CREATED' | 'KB_UPDATED' | 'KB_DELETED' | 'KB_STATUS_CHANGED' | 'KB_VISIBILITY_CHANGED'; // NEW
  entityType: string;
  entityId: string;
  changes?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}
```

### Step 2: Inject AuditLogService (5 min)

**File:** `knowledge-base.module.ts`

Ensure AuditLogService is available:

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

### Step 3: Update Service with Audit Logging (60 min)

**File:** `knowledge-base.service.ts`

**Changes:**
1. Inject AuditLogService
2. Add logging to create()
3. Add logging to update() (with before/after diff)
4. Add logging to remove()
5. Add helper to extract relevant fields

```typescript
import { AuditLogService } from '../../common/services/audit-log.service';

@Injectable()
export class KnowledgeBaseService {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  /**
   * Extract audit-safe fields (no sensitive data)
   */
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
          contentChunks: [],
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

      // Audit log creation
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
      this.logger.error(
        `Failed to create knowledge base: ${error.message}`,
        error.stack,
      );
      throw new BadRequestException('Failed to create knowledge base');
    }
  }

  async update(
    organizationId: string,
    userId: string,
    id: string,
    dto: UpdateKnowledgeBaseDto,
  ) {
    this.logger.log(`Updating knowledge base: ${id}`);

    const context = await this.getUserContext(organizationId, userId);

    // Get existing document (before state)
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base not found');
    }

    if (!VisibilityFilter.canUpdate(existing, context)) {
      throw new ForbiddenException(
        'You do not have permission to update this document',
      );
    }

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

      // Audit log update with before/after diff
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

      this.logger.log(`Knowledge base updated: ${id} by ${userId}`);
      return updated;
    } catch (error: any) {
      this.logger.error(
        `Failed to update knowledge base: ${error.message}`,
        error.stack,
      );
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
      throw new ForbiddenException(
        'You do not have permission to delete this document',
      );
    }

    try {
      await this.prisma.knowledgeBase.update({
        where: { id },
        data: { isActive: false },
      });

      // Audit log deletion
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

      this.logger.log(`Knowledge base deleted: ${id} by ${userId}`);
      return { success: true };
    } catch (error: any) {
      this.logger.error(
        `Failed to delete knowledge base: ${error.message}`,
        error.stack,
      );
      throw new BadRequestException('Failed to delete knowledge base');
    }
  }
}
```

### Step 4: Add Audit Query Endpoint (Optional, 20 min)

**File:** `knowledge-base.controller.ts`

Add endpoint to query audit logs for a document:

```typescript
@Get(':id/audit-logs')
@Roles('admin')
@ApiOperation({ summary: 'Get audit logs for KB document' })
@ApiResponse({ status: 200, description: 'Audit logs retrieved' })
async getAuditLogs(
  @CurrentOrganization() orgId: string,
  @Param('id') id: string,
  @Query('limit') limit?: number,
) {
  // Verify document exists
  await this.knowledgeBaseService.findOne(orgId, id);

  // Get audit logs from AuditLogService
  const logs = await this.auditLogService.getEntityLogs(
    orgId,
    'knowledge_base',
    id,
    limit || 50,
  );

  return { success: true, data: logs };
}
```

### Step 5: Add Tests (20 min)

**File:** `knowledge-base.service.spec.ts`

```typescript
describe('Audit Logging', () => {
  let auditLogService: AuditLogService;

  beforeEach(() => {
    auditLogService = module.get(AuditLogService);
    jest.spyOn(auditLogService, 'log').mockResolvedValue();
  });

  it('should log KB creation', async () => {
    await service.create(orgId, createDto, userId);

    expect(auditLogService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'KB_CREATED',
        entityType: 'knowledge_base',
        userId,
        organizationId: orgId,
      }),
    );
  });

  it('should log KB update with before/after', async () => {
    await service.update(orgId, userId, docId, { title: 'Updated' });

    expect(auditLogService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'KB_UPDATED',
        changes: expect.objectContaining({
          before: expect.any(Object),
          after: expect.any(Object),
        }),
      }),
    );
  });

  it('should log visibility change separately', async () => {
    await service.update(orgId, userId, docId, {
      visibility: 'private',
    });

    expect(auditLogService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'KB_VISIBILITY_CHANGED',
      }),
    );
  });

  it('should log KB deletion', async () => {
    await service.remove(orgId, userId, docId);

    expect(auditLogService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'KB_DELETED',
        entityId: docId,
      }),
    );
  });

  it('should not log if user not provided', async () => {
    await service.create(orgId, createDto); // No userId

    expect(auditLogService.log).not.toHaveBeenCalled();
  });
});
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/src/common/services/audit-log.service.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.module.ts`

## Todo List

- [ ] Extend AuditLogService action types
- [ ] Inject AuditLogService in KnowledgeBaseModule
- [ ] Add audit logging to create()
- [ ] Add audit logging to update() (before/after diff)
- [ ] Add audit logging to remove()
- [ ] Add getAuditFields() helper (sanitize sensitive data)
- [ ] (Optional) Add audit logs query endpoint
- [ ] Write tests for audit logging
- [ ] Verify logs stored correctly in database
- [ ] Test audit log query endpoint

## Success Criteria

- [ ] All create/update/delete operations logged
- [ ] Before/after state captured for updates
- [ ] Special actions (visibility/status change) tracked
- [ ] No sensitive data in audit logs
- [ ] Audit logs queryable by document ID
- [ ] Tests cover all audit scenarios
- [ ] No performance impact (<5ms overhead)

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Performance overhead | Low | Async logging, database indexes |
| Sensitive data leakage | Medium | Sanitize logged fields |
| Audit log storage growth | Low | Retention policy, archival |

## Security Considerations

- Sanitize logged data (no passwords, tokens, etc.)
- Limit audit log access to admin role only
- Include IP address and user agent for forensics
- Immutable audit logs (no updates/deletes)

## Performance Considerations

**Optimization:**
- Audit logging is async (non-blocking)
- Index on `organizationId`, `entityId`, `action`, `createdAt`
- Batch logging for bulk operations (future)

**Monitoring:**
- Track audit log write latency
- Monitor database growth
- Set retention policy (e.g., 90 days)

## Next Steps

After completion, proceed to:
- **Phase 05:** Testing & QA
