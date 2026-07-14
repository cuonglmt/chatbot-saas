# Phase 02: Service Layer - CRUD Operations

**Estimated Effort:** 3 hours
**Priority:** P1 (Blocking - Core Business Logic)
**Status:** Pending
**Dependencies:** Phase 01 complete

---

## Context

Implement the business logic layer that orchestrates Jira API calls, database operations, and audit logging. This service layer bridges the API client (Phase 01) and REST controllers (Phase 03).

**Reference Implementation:**
- `apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- `apps/api/src/integrations/chatwoot/chatwoot-sync.service.ts`

---

## Objectives

1. Implement `JiraTicketService` with full CRUD operations
2. Integrate with Prisma for database persistence
3. Add audit logging for all ticket operations
4. Implement duplicate detection logic
5. Add pagination support for list operations
6. Write comprehensive unit tests

---

## Implementation Steps

### Step 1: Create Placeholder Services (10 min)

**File:** `apps/api/src/integrations/jira/jira-ticket.service.ts`

```typescript
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class JiraTicketService {
  private readonly logger = new Logger(JiraTicketService.name);

  constructor() {
    this.logger.log('JiraTicketService initialized');
  }

  // Methods will be implemented in Step 2
}
```

**File:** `apps/api/src/integrations/jira/jira-trigger.service.ts`

```typescript
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class JiraTriggerService {
  private readonly logger = new Logger(JiraTriggerService.name);

  constructor() {
    this.logger.log('JiraTriggerService initialized');
  }

  // Methods will be implemented in Phase 04
}
```

**File:** `apps/api/src/integrations/jira/jira-webhook.service.ts`

```typescript
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class JiraWebhookService {
  private readonly logger = new Logger(JiraWebhookService.name);

  constructor() {
    this.logger.log('JiraWebhookService initialized');
  }

  // Methods will be implemented in Phase 05
}
```

---

### Step 2: Implement JiraTicketService - Core CRUD (1.5h)

**File:** `apps/api/src/integrations/jira/jira-ticket.service.ts`

```typescript
import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { JiraApiService, CreateJiraIssueParams } from './jira-api.service';
import { JiraTicket } from '@prisma/client';

export interface CreateJiraTicketDto {
  conversationId?: string;
  customerName: string;
  customerIdJira: string;
  summary: string;
  description?: string;
  priority: string; // "Highest" | "High" | "Medium" | "Low" | "Lowest"
  issueType?: string;
  picIdJira: string;
  assigneeId?: string;
  labels?: string[];
  metadata?: Record<string, any>;
}

export interface UpdateJiraTicketDto {
  summary?: string;
  description?: string;
  priority?: string;
  status?: string;
  assigneeId?: string;
  picIdJira?: string;
  timeResponse?: Date;
  timeCompleted?: Date;
  metadata?: Record<string, any>;
}

export interface ListJiraTicketsDto {
  page?: number;
  limit?: number;
  status?: string;
  conversationId?: string;
  customerName?: string;
  sortBy?: 'timeRaised' | 'timeResponse' | 'timeCompleted' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
}

export interface PaginatedJiraTickets {
  data: JiraTicket[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

@Injectable()
export class JiraTicketService {
  private readonly logger = new Logger(JiraTicketService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraApi: JiraApiService,
    private readonly auditLog: AuditLogService,
  ) {}

  /**
   * Create Jira ticket (calls Jira API + saves to DB)
   */
  async create(
    organizationId: string,
    dto: CreateJiraTicketDto,
    userId: string,
  ): Promise<JiraTicket> {
    this.logger.debug(`Creating Jira ticket for org ${organizationId}: ${dto.summary}`);

    try {
      // Check for duplicate (same conversation)
      if (dto.conversationId) {
        const existing = await this.checkDuplicate(organizationId, dto.conversationId);
        if (existing) {
          throw new ConflictException(
            `Ticket already exists for conversation ${dto.conversationId}: ${existing.jiraIssueKey}`,
          );
        }
      }

      // Create issue in Jira
      const jiraIssue = await this.jiraApi.createIssue({
        projectKey: process.env.JIRA_PROJECT_KEY || '',
        summary: dto.summary,
        description: dto.description || '',
        issueType: dto.issueType || process.env.JIRA_ISSUE_TYPE || 'Task',
        priority: dto.priority,
        assigneeId: dto.picIdJira, // Use PIC as default assignee
        labels: dto.labels || ['chatbot'],
      });

      // Save to database
      const ticket = await this.prisma.jiraTicket.create({
        data: {
          organizationId,
          conversationId: dto.conversationId || null,
          jiraIssueKey: jiraIssue.key,
          jiraIssueId: jiraIssue.id,
          customerName: dto.customerName,
          customerIdJira: dto.customerIdJira,
          summary: dto.summary,
          description: dto.description || null,
          priority: dto.priority,
          issueType: dto.issueType || process.env.JIRA_ISSUE_TYPE || 'Task',
          status: 'open',
          picIdJira: dto.picIdJira,
          assigneeId: dto.assigneeId || null,
          timeRaised: new Date(),
          metadata: dto.metadata || {},
        },
      });

      // Audit log
      await this.auditLog.log({
        userId,
        organizationId,
        action: 'JIRA_TICKET_CREATED',
        entityType: 'jira_ticket',
        entityId: ticket.id,
        changes: { jiraIssueKey: jiraIssue.key, summary: dto.summary },
      });

      this.logger.log(`Jira ticket created: ${jiraIssue.key} (DB ID: ${ticket.id})`);

      return ticket;
    } catch (error) {
      this.logger.error(`Failed to create Jira ticket:`, error);
      throw error;
    }
  }

  /**
   * List tickets with pagination and filters
   */
  async list(
    organizationId: string,
    filters: ListJiraTicketsDto,
  ): Promise<PaginatedJiraTickets> {
    const {
      page = 1,
      limit = 20,
      status,
      conversationId,
      customerName,
      sortBy = 'timeRaised',
      sortOrder = 'desc',
    } = filters;

    const skip = (page - 1) * limit;

    // Build where clause
    const where: any = { organizationId };

    if (status) where.status = status;
    if (conversationId) where.conversationId = conversationId;
    if (customerName) where.customerName = { contains: customerName, mode: 'insensitive' };

    // Execute query
    const [tickets, total] = await Promise.all([
      this.prisma.jiraTicket.findMany({
        where,
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: limit,
        include: {
          conversation: { select: { id: true, status: true } },
          assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      this.prisma.jiraTicket.count({ where }),
    ]);

    this.logger.debug(`Listed ${tickets.length} of ${total} tickets for org ${organizationId}`);

    return {
      data: tickets,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Get single ticket by ID
   */
  async findOne(organizationId: string, ticketId: string): Promise<JiraTicket> {
    const ticket = await this.prisma.jiraTicket.findFirst({
      where: { id: ticketId, organizationId },
      include: {
        conversation: true,
        assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    if (!ticket) {
      throw new NotFoundException(`Jira ticket ${ticketId} not found`);
    }

    return ticket;
  }

  /**
   * Update ticket (syncs with Jira)
   */
  async update(
    organizationId: string,
    ticketId: string,
    dto: UpdateJiraTicketDto,
    userId: string,
  ): Promise<JiraTicket> {
    this.logger.debug(`Updating Jira ticket ${ticketId}`);

    try {
      // Get existing ticket
      const existing = await this.findOne(organizationId, ticketId);

      // Update in Jira (if fields changed)
      if (dto.summary || dto.description || dto.priority || dto.picIdJira) {
        await this.jiraApi.updateIssue(existing.jiraIssueKey, {
          summary: dto.summary,
          description: dto.description,
          priority: dto.priority,
          assigneeId: dto.picIdJira,
        });
      }

      // Update status via transition (if status changed)
      if (dto.status && dto.status !== existing.status) {
        // Get available transitions
        const transitions = await this.jiraApi.getTransitions(existing.jiraIssueKey);
        const targetTransition = transitions.find((t) =>
          t.to.name.toLowerCase().includes(dto.status.toLowerCase()),
        );

        if (targetTransition) {
          await this.jiraApi.transitionIssue(existing.jiraIssueKey, targetTransition.id);
        }
      }

      // Update in database
      const updated = await this.prisma.jiraTicket.update({
        where: { id: ticketId },
        data: {
          ...(dto.summary && { summary: dto.summary }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.priority && { priority: dto.priority }),
          ...(dto.status && { status: dto.status }),
          ...(dto.assigneeId !== undefined && { assigneeId: dto.assigneeId }),
          ...(dto.picIdJira && { picIdJira: dto.picIdJira }),
          ...(dto.timeResponse && { timeResponse: dto.timeResponse }),
          ...(dto.timeCompleted && { timeCompleted: dto.timeCompleted }),
          ...(dto.metadata && { metadata: dto.metadata }),
        },
      });

      // Audit log
      await this.auditLog.log({
        userId,
        organizationId,
        action: 'JIRA_TICKET_UPDATED',
        entityType: 'jira_ticket',
        entityId: ticketId,
        changes: dto,
      });

      this.logger.log(`Jira ticket updated: ${existing.jiraIssueKey}`);

      return updated;
    } catch (error) {
      this.logger.error(`Failed to update Jira ticket ${ticketId}:`, error);
      throw error;
    }
  }

  /**
   * Delete ticket (soft delete in DB, keep in Jira)
   */
  async delete(organizationId: string, ticketId: string, userId: string): Promise<void> {
    this.logger.debug(`Deleting Jira ticket ${ticketId}`);

    try {
      const ticket = await this.findOne(organizationId, ticketId);

      // Soft delete in database (don't delete from Jira)
      await this.prisma.jiraTicket.delete({
        where: { id: ticketId },
      });

      // Audit log
      await this.auditLog.log({
        userId,
        organizationId,
        action: 'JIRA_TICKET_DELETED',
        entityType: 'jira_ticket',
        entityId: ticketId,
        changes: { jiraIssueKey: ticket.jiraIssueKey },
      });

      this.logger.log(`Jira ticket deleted: ${ticket.jiraIssueKey}`);
    } catch (error) {
      this.logger.error(`Failed to delete Jira ticket ${ticketId}:`, error);
      throw error;
    }
  }

  /**
   * Check for duplicate ticket (same conversation)
   */
  async checkDuplicate(organizationId: string, conversationId: string): Promise<JiraTicket | null> {
    return this.prisma.jiraTicket.findFirst({
      where: {
        organizationId,
        conversationId,
        isDuplicate: false, // Only check non-duplicate tickets
      },
    });
  }

  /**
   * Sync ticket from Jira (pull latest status/assignee)
   */
  async syncFromJira(organizationId: string, ticketId: string): Promise<JiraTicket> {
    this.logger.debug(`Syncing ticket ${ticketId} from Jira`);

    try {
      const ticket = await this.findOne(organizationId, ticketId);

      // Fetch from Jira
      const jiraIssue = await this.jiraApi.getIssue(ticket.jiraIssueKey);

      // Update database with Jira data
      const updated = await this.prisma.jiraTicket.update({
        where: { id: ticketId },
        data: {
          status: jiraIssue.fields.status.name.toLowerCase(),
          picIdJira: jiraIssue.fields.assignee?.accountId || ticket.picIdJira,
          // Note: timeResponse/timeCompleted would need custom field mapping
        },
      });

      this.logger.log(`Ticket synced from Jira: ${ticket.jiraIssueKey}`);

      return updated;
    } catch (error) {
      this.logger.error(`Failed to sync ticket ${ticketId}:`, error);
      throw error;
    }
  }

  /**
   * Get ticket statistics for organization
   */
  async getStats(organizationId: string) {
    const [total, open, inProgress, completed] = await Promise.all([
      this.prisma.jiraTicket.count({ where: { organizationId } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: 'open' } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: 'in progress' } }),
      this.prisma.jiraTicket.count({ where: { organizationId, status: 'done' } }),
    ]);

    return { total, open, inProgress, completed };
  }
}
```

---

### Step 3: Update Audit Log Service (15 min)

**File:** `apps/api/src/common/services/audit-log.service.ts`

Add new audit actions:

```typescript
export interface AuditLogEntry {
  action:
    | 'JIRA_TICKET_CREATED'
    | 'JIRA_TICKET_UPDATED'
    | 'JIRA_TICKET_DELETED'
    | 'JIRA_SYNC_PERFORMED'
    | /* ... existing actions */
    | 'USER_CREATED'
    | 'USER_UPDATED'
    // ... rest
}
```

---

### Step 4: Write Unit Tests (1h)

**File:** `apps/api/src/integrations/jira/jira-ticket.service.spec.ts`

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { JiraTicketService } from './jira-ticket.service';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { JiraApiService } from './jira-api.service';
import { ConflictException, NotFoundException } from '@nestjs/common';

describe('JiraTicketService', () => {
  let service: JiraTicketService;
  let prisma: jest.Mocked<PrismaService>;
  let jiraApi: jest.Mocked<JiraApiService>;
  let auditLog: jest.Mocked<AuditLogService>;

  const mockOrgId = 'org-123';
  const mockUserId = 'user-456';
  const mockTicketId = 'ticket-789';

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JiraTicketService,
        {
          provide: PrismaService,
          useValue: {
            jiraTicket: {
              create: jest.fn(),
              findMany: jest.fn(),
              findFirst: jest.fn(),
              update: jest.fn(),
              delete: jest.fn(),
              count: jest.fn(),
            },
          },
        },
        {
          provide: JiraApiService,
          useValue: {
            createIssue: jest.fn(),
            updateIssue: jest.fn(),
            getIssue: jest.fn(),
            getTransitions: jest.fn(),
            transitionIssue: jest.fn(),
          },
        },
        {
          provide: AuditLogService,
          useValue: {
            log: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<JiraTicketService>(JiraTicketService);
    prisma = module.get(PrismaService) as jest.Mocked<PrismaService>;
    jiraApi = module.get(JiraApiService) as jest.Mocked<JiraApiService>;
    auditLog = module.get(AuditLogService) as jest.Mocked<AuditLogService>;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    const createDto = {
      conversationId: 'conv-123',
      customerName: 'John Doe',
      customerIdJira: 'jira-user-1',
      summary: 'Test ticket',
      description: 'Test description',
      priority: 'Medium',
      picIdJira: 'jira-pic-1',
    };

    it('should create Jira ticket successfully', async () => {
      const mockJiraIssue = {
        id: '10001',
        key: 'TEST-123',
        self: 'https://test.atlassian.net/rest/api/3/issue/10001',
      };

      const mockTicket = {
        id: mockTicketId,
        organizationId: mockOrgId,
        ...createDto,
        jiraIssueKey: mockJiraIssue.key,
        jiraIssueId: mockJiraIssue.id,
        status: 'open',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(null); // No duplicate
      (jiraApi.createIssue as jest.Mock).mockResolvedValue(mockJiraIssue);
      (prisma.jiraTicket.create as jest.Mock).mockResolvedValue(mockTicket);

      const result = await service.create(mockOrgId, createDto, mockUserId);

      expect(result).toEqual(mockTicket);
      expect(jiraApi.createIssue).toHaveBeenCalled();
      expect(prisma.jiraTicket.create).toHaveBeenCalled();
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'JIRA_TICKET_CREATED',
          entityId: mockTicket.id,
        }),
      );
    });

    it('should throw ConflictException for duplicate conversation', async () => {
      const existingTicket = { id: 'existing-1', jiraIssueKey: 'TEST-100' };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(existingTicket);

      await expect(service.create(mockOrgId, createDto, mockUserId)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('list', () => {
    it('should return paginated tickets', async () => {
      const mockTickets = [
        { id: '1', summary: 'Ticket 1' },
        { id: '2', summary: 'Ticket 2' },
      ];

      (prisma.jiraTicket.findMany as jest.Mock).mockResolvedValue(mockTickets);
      (prisma.jiraTicket.count as jest.Mock).mockResolvedValue(10);

      const result = await service.list(mockOrgId, { page: 1, limit: 20 });

      expect(result).toEqual({
        data: mockTickets,
        total: 10,
        page: 1,
        limit: 20,
        totalPages: 1,
      });
    });
  });

  describe('findOne', () => {
    it('should return ticket when found', async () => {
      const mockTicket = { id: mockTicketId, summary: 'Test' };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(mockTicket);

      const result = await service.findOne(mockOrgId, mockTicketId);

      expect(result).toEqual(mockTicket);
    });

    it('should throw NotFoundException when not found', async () => {
      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(service.findOne(mockOrgId, mockTicketId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('should update ticket in both Jira and DB', async () => {
      const mockTicket = {
        id: mockTicketId,
        jiraIssueKey: 'TEST-123',
        organizationId: mockOrgId,
      };

      const updateDto = {
        summary: 'Updated summary',
        status: 'done',
      };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(mockTicket);
      (jiraApi.updateIssue as jest.Mock).mockResolvedValue(undefined);
      (jiraApi.getTransitions as jest.Mock).mockResolvedValue([
        { id: '31', name: 'Done', to: { id: '3', name: 'Done' } },
      ]);
      (jiraApi.transitionIssue as jest.Mock).mockResolvedValue(undefined);
      (prisma.jiraTicket.update as jest.Mock).mockResolvedValue({ ...mockTicket, ...updateDto });

      const result = await service.update(mockOrgId, mockTicketId, updateDto, mockUserId);

      expect(jiraApi.updateIssue).toHaveBeenCalled();
      expect(jiraApi.transitionIssue).toHaveBeenCalled();
      expect(prisma.jiraTicket.update).toHaveBeenCalled();
      expect(auditLog.log).toHaveBeenCalled();
    });
  });
});
```

---

## Todo Checklist

- [ ] Create placeholder services (JiraTriggerService, JiraWebhookService)
- [ ] Implement `JiraTicketService` with all CRUD methods
- [ ] Add duplicate detection logic (`checkDuplicate`)
- [ ] Implement pagination in `list` method
- [ ] Add `syncFromJira` method for bidirectional sync
- [ ] Update `AuditLogService` with Jira actions
- [ ] Write unit tests for `JiraTicketService`
- [ ] Run tests: `npm test jira-ticket.service.spec`
- [ ] Verify TypeScript compilation
- [ ] Review error handling and logging

---

## Success Criteria

- ✅ `JiraTicketService` implements all CRUD operations
- ✅ Duplicate detection prevents multiple tickets per conversation
- ✅ Audit logs recorded for create/update/delete
- ✅ Pagination works correctly
- ✅ Unit tests passing (>80% coverage)
- ✅ Multi-tenant isolation enforced (organizationId filter)
- ✅ Sync from Jira updates DB with latest data
- ✅ Error handling for Jira API failures

---

## Related Files

**Created:**
- `apps/api/src/integrations/jira/jira-ticket.service.ts`
- `apps/api/src/integrations/jira/jira-trigger.service.ts`
- `apps/api/src/integrations/jira/jira-webhook.service.ts`
- `apps/api/src/integrations/jira/jira-ticket.service.spec.ts`

**Modified:**
- `apps/api/src/common/services/audit-log.service.ts`

---

## Next Phase

[Phase 03: REST API Controllers & DTOs](phase-03-rest-api-controllers.md)
