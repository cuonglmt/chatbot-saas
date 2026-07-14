# Phase 03: Visibility Filtering & RBAC Enhancement

**Duration:** 4 hours
**Priority:** P0 (Critical)
**Status:** Pending
**Dependencies:** Phase 01 (Pattern Alignment) complete

## Context

Implement visibility filtering to control knowledge base access at organization, department, and private levels. Enhance RBAC to respect visibility settings and user department membership.

## Key Insights

**Visibility Levels (Schema):**
- `organization`: All users in organization can access
- `department`: Only users in specific department
- `private`: Only creator can access

**Access Control Rules:**
- Admin: Full access to all documents
- Agent: Access to org + own dept + own private docs
- Viewer: Read-only access to org + own dept docs

**Department Membership:**
- Users belong to one department (user.departmentId)
- Can access shared KB across departments if `canAccessSharedKb = true`

## Requirements

### Functional Requirements
- Filter list/search results by visibility
- Enforce visibility on single document access
- Respect department membership
- Admin bypasses all visibility rules
- Creator always has access to own docs
- Support `allowedRoles` field for fine-grained control

### Non-Functional Requirements
- No performance degradation (<100ms query time)
- Secure: No data leakage across visibility boundaries
- Maintainable: Clear visibility logic
- Testable: Comprehensive test coverage

## Architecture

### Visibility Filter Logic

```typescript
interface VisibilityFilter {
  userId: string;
  userRole: 'admin' | 'agent' | 'viewer';
  userDepartmentId?: string;
  organizationId: string;
}

function buildVisibilityWhere(filter: VisibilityFilter): Prisma.KnowledgeBaseWhereInput {
  const { userId, userRole, userDepartmentId, organizationId } = filter;

  // Admin sees everything
  if (userRole === 'admin') {
    return { organizationId };
  }

  // Non-admin: visibility rules apply
  return {
    organizationId,
    OR: [
      { visibility: 'organization' }, // Public to org
      {
        visibility: 'department',
        departmentId: userDepartmentId, // Own department
      },
      {
        visibility: 'private',
        createdBy: userId, // Own private docs
      },
    ],
  };
}
```

## Implementation Steps

### Step 1: Create Visibility Helper (30 min)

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
  /**
   * Build Prisma where clause for visibility filtering
   */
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
        // Public to organization
        { visibility: 'organization' },
        // Department documents (if user has department)
        ...(departmentId
          ? [
              {
                visibility: 'department',
                departmentId,
              } as Prisma.KnowledgeBaseWhereInput,
            ]
          : []),
        // Private documents created by user
        {
          visibility: 'private',
          createdBy: userId,
        },
      ],
    };
  }

  /**
   * Check if user can access a specific document
   */
  static canAccess(
    document: {
      visibility: string;
      departmentId?: string | null;
      createdBy?: string | null;
      organizationId: string;
    },
    context: VisibilityContext,
  ): boolean {
    // Wrong organization
    if (document.organizationId !== context.organizationId) {
      return false;
    }

    // Admin can access everything
    if (context.userRole === 'admin') {
      return true;
    }

    // Organization-wide visibility
    if (document.visibility === 'organization') {
      return true;
    }

    // Department visibility
    if (
      document.visibility === 'department' &&
      context.departmentId &&
      document.departmentId === context.departmentId
    ) {
      return true;
    }

    // Private visibility (creator only)
    if (
      document.visibility === 'private' &&
      document.createdBy === context.userId
    ) {
      return true;
    }

    return false;
  }

  /**
   * Validate user can update document
   */
  static canUpdate(
    document: {
      visibility: string;
      createdBy?: string | null;
      organizationId: string;
    },
    context: VisibilityContext,
  ): boolean {
    // Admin can update everything
    if (context.userRole === 'admin') {
      return true;
    }

    // Agent can update if they can access AND they created it
    if (context.userRole === 'agent') {
      return (
        this.canAccess(document, context) &&
        document.createdBy === context.userId
      );
    }

    // Viewers cannot update
    return false;
  }

  /**
   * Validate user can delete document
   */
  static canDelete(
    document: { createdBy?: string | null },
    context: VisibilityContext,
  ): boolean {
    // Only admin or creator can delete
    return (
      context.userRole === 'admin' || document.createdBy === context.userId
    );
  }
}
```

### Step 2: Update Service with Visibility (90 min)

**File:** `knowledge-base.service.ts`

**Changes:**
1. Add `getUserContext()` helper
2. Update `list()` to use VisibilityFilter
3. Update `searchFullText()` to respect visibility
4. Update `findOne()` to check access
5. Update `update()` to check permissions
6. Update `remove()` to check permissions

```typescript
import { VisibilityFilter, VisibilityContext } from './utils/visibility-filter';
import { ForbiddenException } from '@nestjs/common';

@Injectable()
export class KnowledgeBaseService {
  // ... existing code ...

  /**
   * Get user from organization (for visibility checks)
   */
  private async getUserContext(
    organizationId: string,
    userId: string,
  ): Promise<VisibilityContext> {
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        organizationId,
      },
      select: {
        id: true,
        role: true,
        departmentId: true,
        organizationId: true,
      },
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

  /**
   * List with visibility filtering
   */
  async list(
    organizationId: string,
    userId: string,
    query: ListKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    const { page = 1, pageSize = 20, search, ...filters } = query;

    // Get user context for visibility
    const context = await this.getUserContext(organizationId, userId);

    // Use FTS if search query provided
    if (search && search.trim().length > 0) {
      return this.searchFullText(organizationId, userId, {
        query: search,
        page,
        pageSize,
        ...filters,
      });
    }

    const skip = (page - 1) * pageSize;

    // Build visibility-aware where clause
    const visibilityWhere = VisibilityFilter.buildWhere(context);

    const where: Prisma.KnowledgeBaseWhereInput = {
      ...visibilityWhere,
    };

    // Apply additional filters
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

  /**
   * Find one with access check
   */
  async findOne(organizationId: string, userId: string, id: string) {
    const context = await this.getUserContext(organizationId, userId);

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
      throw new NotFoundException('Knowledge base not found');
    }

    // Check access permission
    if (!VisibilityFilter.canAccess(knowledgeBase, context)) {
      throw new ForbiddenException('Access denied');
    }

    return knowledgeBase;
  }

  /**
   * Update with permission check
   */
  async update(
    organizationId: string,
    userId: string,
    id: string,
    dto: UpdateKnowledgeBaseDto,
  ) {
    const context = await this.getUserContext(organizationId, userId);

    // Get existing document
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base not found');
    }

    // Check update permission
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

  /**
   * Delete with permission check
   */
  async remove(organizationId: string, userId: string, id: string) {
    const context = await this.getUserContext(organizationId, userId);

    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base not found');
    }

    // Check delete permission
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

  /**
   * Search with visibility filtering
   */
  async searchFullText(
    organizationId: string,
    userId: string,
    dto: SearchKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    const context = await this.getUserContext(organizationId, userId);
    const visibilityWhere = VisibilityFilter.buildWhere(context);

    // Build FTS query with visibility
    // ... (modify existing searchFullText to include visibility where clause)
  }
}
```

### Step 3: Update Controller to Pass userId (30 min)

**File:** `knowledge-base.controller.ts`

Update all methods to pass `userId`:

```typescript
@Get()
@Roles('admin', 'agent', 'viewer')
async list(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
  @Query() query: ListKnowledgeBaseDto,
): Promise<PaginatedKnowledgeBase> {
  return this.knowledgeBaseService.list(orgId, user.userId, query);
}

@Get(':id')
@Roles('admin', 'agent', 'viewer')
async findOne(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
  @Param('id') id: string,
) {
  const result = await this.knowledgeBaseService.findOne(
    orgId,
    user.userId,
    id,
  );
  return { success: true, data: result };
}

@Patch(':id')
@Roles('admin', 'agent')
async update(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
  @Param('id') id: string,
  @Body() updateDto: UpdateKnowledgeBaseDto,
) {
  const result = await this.knowledgeBaseService.update(
    orgId,
    user.userId,
    id,
    updateDto,
  );
  return { success: true, data: result };
}

@Delete(':id')
@Roles('admin', 'agent')
@HttpCode(HttpStatus.NO_CONTENT)
async remove(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
  @Param('id') id: string,
) {
  await this.knowledgeBaseService.remove(orgId, user.userId, id);
}

@Get('search')
@Roles('admin', 'agent', 'viewer')
async search(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
  @Query() searchDto: SearchKnowledgeBaseDto,
): Promise<PaginatedKnowledgeBase> {
  return this.knowledgeBaseService.searchFullText(
    orgId,
    user.userId,
    searchDto,
  );
}
```

### Step 4: Add Tests (60 min)

**File:** `knowledge-base.service.spec.ts`

```typescript
describe('Visibility Filtering', () => {
  describe('list', () => {
    it('should return org-wide docs to all users', async () => {
      const result = await service.list(orgId, viewerId, {});
      expect(result.data.every((doc) => doc.visibility === 'organization')).toBe(
        true,
      );
    });

    it('should return department docs to dept members', async () => {
      const result = await service.list(orgId, agentId, {
        departmentId: deptId,
      });
      expect(result.data).toContainEqual(
        expect.objectContaining({ visibility: 'department' }),
      );
    });

    it('should not return private docs of other users', async () => {
      const result = await service.list(orgId, agentId, {});
      expect(result.data.every((doc) => doc.createdBy !== otherUserId)).toBe(
        true,
      );
    });

    it('should return all docs to admin', async () => {
      const adminResult = await service.list(orgId, adminId, {});
      const agentResult = await service.list(orgId, agentId, {});
      expect(adminResult.pagination.total).toBeGreaterThanOrEqual(
        agentResult.pagination.total,
      );
    });
  });

  describe('findOne', () => {
    it('should deny access to private doc of other user', async () => {
      await expect(
        service.findOne(orgId, agentId, privateDocId),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow access to own private doc', async () => {
      const result = await service.findOne(orgId, creatorId, privateDocId);
      expect(result.id).toBe(privateDocId);
    });
  });

  describe('update', () => {
    it('should deny viewer from updating', async () => {
      await expect(
        service.update(orgId, viewerId, docId, { title: 'New' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow creator to update', async () => {
      const result = await service.update(orgId, creatorId, docId, {
        title: 'Updated',
      });
      expect(result.title).toBe('Updated');
    });
  });

  describe('delete', () => {
    it('should deny non-admin from deleting others docs', async () => {
      await expect(service.remove(orgId, agentId, otherDocId)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should allow admin to delete any doc', async () => {
      const result = await service.remove(orgId, adminId, anyDocId);
      expect(result.success).toBe(true);
    });
  });
});
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/utils/visibility-filter.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`

## Todo List

- [ ] Create VisibilityFilter utility class
- [ ] Add getUserContext() helper to service
- [ ] Update list() with visibility filtering
- [ ] Update findOne() with access check
- [ ] Update update() with permission check
- [ ] Update remove() with permission check
- [ ] Update searchFullText() with visibility
- [ ] Update controller to pass userId
- [ ] Add comprehensive visibility tests
- [ ] Test all role combinations
- [ ] Test department isolation

## Success Criteria

- [ ] Visibility filtering works correctly
- [ ] Admin can access all documents
- [ ] Agent can access org + dept + own private
- [ ] Viewer can read org + dept docs only
- [ ] No data leakage across visibility boundaries
- [ ] Performance unchanged (<100ms)
- [ ] All tests pass
- [ ] ForbiddenException thrown for unauthorized access

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Data leakage | Critical | Comprehensive tests, code review |
| Performance degradation | Medium | Index optimization, query profiling |
| RBAC complexity | Medium | Clear helper functions, documentation |

## Security Considerations

- Visibility enforced at service layer (defense in depth)
- Access checks before update/delete operations
- Admin role properly validated
- Department membership verified
- Creator ownership verified

## Next Steps

After completion, proceed to:
- **Phase 04:** Audit Logging Integration
