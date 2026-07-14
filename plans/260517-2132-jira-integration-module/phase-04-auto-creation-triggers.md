# Phase 04: Auto-Creation Trigger System

**Estimated Effort:** 2 hours
**Priority:** P2 (Enhancement)
**Status:** Pending
**Dependencies:** Phase 02 complete, Conversation module (optional)

---

## Context

Implement automatic Jira ticket creation triggered by conversation events. This enables organizations to automatically escalate customer inquiries to Jira based on configurable rules.

**Use Cases:**
- Auto-create ticket when AI confidence is low
- Create ticket when conversation is marked as "escalated"
- Manual trigger via API endpoint
- Scheduled batch creation for unresolved conversations

---

## Objectives

1. Implement `JiraTriggerService` with trigger logic
2. Add trigger endpoint to controller
3. Define trigger conditions (configurable)
4. Integrate with conversation lifecycle events
5. Add trigger configuration to organization settings

---

## Implementation Steps

### Step 1: Implement JiraTriggerService (1h)

**File:** `apps/api/src/integrations/jira/jira-trigger.service.ts`

```typescript
import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraTicketService, CreateJiraTicketDto } from './jira-ticket.service';
import { Conversation, Message } from '@prisma/client';

export interface TriggerConfig {
  enabled: boolean;
  conditions: {
    lowConfidence?: { threshold: number; enabled: boolean }; // e.g., < 0.5
    escalatedStatus?: boolean; // conversation.status === 'escalated'
    manualTrigger?: boolean; // Always allow manual trigger
    unresolved?: { hoursThreshold: number; enabled: boolean }; // No response for X hours
  };
  ticketDefaults: {
    priority: string;
    issueType: string;
    picIdJira: string;
    labels: string[];
  };
}

@Injectable()
export class JiraTriggerService {
  private readonly logger = new Logger(JiraTriggerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraTicketService: JiraTicketService,
  ) {}

  /**
   * Auto-create ticket from conversation
   */
  async createFromConversation(
    organizationId: string,
    conversationId: string,
    triggeredBy: string,
    options?: { force?: boolean },
  ): Promise<any> {
    this.logger.debug(`Creating Jira ticket from conversation ${conversationId}`);

    try {
      // Get conversation with messages
      const conversation = await this.prisma.conversation.findFirst({
        where: { id: conversationId, organizationId },
        include: {
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 10,
          },
          contact: true,
        },
      });

      if (!conversation) {
        throw new BadRequestException(`Conversation ${conversationId} not found`);
      }

      // Check if ticket already exists
      const existingTicket = await this.jiraTicketService.checkDuplicate(
        organizationId,
        conversationId,
      );

      if (existingTicket && !options?.force) {
        this.logger.warn(`Ticket already exists for conversation ${conversationId}`);
        return {
          success: false,
          message: 'Ticket already exists',
          ticket: existingTicket,
        };
      }

      // Get trigger configuration
      const config = await this.getTriggerConfig(organizationId);

      if (!config.enabled && !options?.force) {
        throw new BadRequestException('Jira auto-trigger is disabled for this organization');
      }

      // Evaluate trigger conditions (skip if force=true)
      if (!options?.force) {
        const shouldTrigger = await this.shouldCreateTicket(organizationId, conversation, config);

        if (!shouldTrigger) {
          this.logger.debug(`Trigger conditions not met for conversation ${conversationId}`);
          return {
            success: false,
            message: 'Trigger conditions not met',
          };
        }
      }

      // Build ticket data from conversation
      const ticketDto = this.buildTicketFromConversation(conversation, config);

      // Create ticket
      const ticket = await this.jiraTicketService.create(organizationId, ticketDto, triggeredBy);

      this.logger.log(`Jira ticket auto-created: ${ticket.jiraIssueKey} for conversation ${conversationId}`);

      return {
        success: true,
        ticket,
      };
    } catch (error) {
      this.logger.error(`Failed to create ticket from conversation ${conversationId}:`, error);
      throw error;
    }
  }

  /**
   * Evaluate if conversation should trigger ticket
   */
  async shouldCreateTicket(
    organizationId: string,
    conversation: any,
    config: TriggerConfig,
  ): Promise<boolean> {
    const { conditions } = config;

    // Check escalated status
    if (conditions.escalatedStatus && conversation.status === 'escalated') {
      this.logger.debug('Trigger: conversation escalated');
      return true;
    }

    // Check low AI confidence (if conversation has aiConfidence field)
    if (conditions.lowConfidence?.enabled && conversation.aiConfidence !== undefined) {
      if (conversation.aiConfidence < conditions.lowConfidence.threshold) {
        this.logger.debug(`Trigger: low AI confidence (${conversation.aiConfidence})`);
        return true;
      }
    }

    // Check unresolved for too long
    if (conditions.unresolved?.enabled) {
      const hoursThreshold = conditions.unresolved.hoursThreshold;
      const hoursSinceCreated =
        (Date.now() - new Date(conversation.createdAt).getTime()) / (1000 * 60 * 60);

      if (hoursSinceCreated > hoursThreshold && conversation.status !== 'resolved') {
        this.logger.debug(`Trigger: unresolved for ${hoursSinceCreated.toFixed(1)}h`);
        return true;
      }
    }

    return false;
  }

  /**
   * Build ticket DTO from conversation context
   */
  private buildTicketFromConversation(
    conversation: any,
    config: TriggerConfig,
  ): CreateJiraTicketDto {
    const { messages, contact } = conversation;

    // Build summary from conversation
    const summary = `[Chatbot] ${contact?.name || 'Customer'} - ${conversation.status || 'inquiry'}`;

    // Build description from recent messages
    const messageHistory = messages
      .slice(0, 5)
      .reverse()
      .map((m: any) => `[${m.senderType}] ${m.content}`)
      .join('\n');

    const description = `
Conversation ID: ${conversation.id}
Customer: ${contact?.name || 'Unknown'}
Status: ${conversation.status}
Created: ${new Date(conversation.createdAt).toLocaleString()}

Recent Messages:
${messageHistory}

---
Auto-created by chatbot trigger system
    `.trim();

    return {
      conversationId: conversation.id,
      customerName: contact?.name || 'Unknown Customer',
      customerIdJira: contact?.externalId || 'unknown',
      summary,
      description,
      priority: config.ticketDefaults.priority,
      issueType: config.ticketDefaults.issueType,
      picIdJira: config.ticketDefaults.picIdJira,
      labels: [...(config.ticketDefaults.labels || []), 'auto-created', 'chatbot'],
      metadata: {
        triggeredAt: new Date().toISOString(),
        conversationStatus: conversation.status,
        aiConfidence: conversation.aiConfidence,
      },
    };
  }

  /**
   * Get trigger configuration for organization
   */
  private async getTriggerConfig(organizationId: string): Promise<TriggerConfig> {
    // Fetch from organization settings (jiraConfig JSON field)
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { jiraConfig: true },
    });

    // Default config if not set
    const defaultConfig: TriggerConfig = {
      enabled: true,
      conditions: {
        lowConfidence: { threshold: 0.5, enabled: false },
        escalatedStatus: true,
        manualTrigger: true,
        unresolved: { hoursThreshold: 24, enabled: false },
      },
      ticketDefaults: {
        priority: process.env.JIRA_DEFAULT_PRIORITY || 'Medium',
        issueType: process.env.JIRA_ISSUE_TYPE || 'Task',
        picIdJira: process.env.JIRA_DEFAULT_PIC_ID || '',
        labels: ['chatbot', 'support'],
      },
    };

    // Merge with org-specific config
    if (org?.jiraConfig) {
      return { ...defaultConfig, ...(org.jiraConfig as any) };
    }

    return defaultConfig;
  }

  /**
   * Update trigger configuration for organization
   */
  async updateTriggerConfig(
    organizationId: string,
    config: Partial<TriggerConfig>,
  ): Promise<TriggerConfig> {
    const currentConfig = await this.getTriggerConfig(organizationId);
    const updatedConfig = { ...currentConfig, ...config };

    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { jiraConfig: updatedConfig as any },
    });

    this.logger.log(`Updated Jira trigger config for org ${organizationId}`);

    return updatedConfig;
  }

  /**
   * Batch process: Find conversations that need tickets
   */
  async batchCreateTickets(
    organizationId: string,
    triggeredBy: string,
    options?: { dryRun?: boolean; limit?: number },
  ): Promise<any[]> {
    this.logger.log(`Batch ticket creation for org ${organizationId}`);

    const config = await this.getTriggerConfig(organizationId);

    if (!config.enabled) {
      throw new BadRequestException('Jira auto-trigger is disabled');
    }

    // Find conversations that meet criteria
    const conversations = await this.prisma.conversation.findMany({
      where: {
        organizationId,
        status: { in: ['open', 'escalated', 'pending'] },
        // Exclude conversations that already have tickets
        jiraTickets: { none: {} },
      },
      include: {
        messages: { orderBy: { createdAt: 'desc' }, take: 10 },
        contact: true,
      },
      take: options?.limit || 50,
    });

    this.logger.debug(`Found ${conversations.length} candidate conversations`);

    const results = [];

    for (const conversation of conversations) {
      const shouldTrigger = await this.shouldCreateTicket(organizationId, conversation, config);

      if (shouldTrigger) {
        if (options?.dryRun) {
          results.push({
            conversationId: conversation.id,
            action: 'would_create',
            reason: 'Trigger conditions met',
          });
        } else {
          try {
            const result = await this.createFromConversation(
              organizationId,
              conversation.id,
              triggeredBy,
            );
            results.push({
              conversationId: conversation.id,
              action: 'created',
              ticket: result.ticket,
            });
          } catch (error) {
            results.push({
              conversationId: conversation.id,
              action: 'failed',
              error: error.message,
            });
          }
        }
      }
    }

    this.logger.log(`Batch creation complete: ${results.length} tickets processed`);

    return results;
  }
}
```

---

### Step 2: Add Trigger Endpoints to Controller (30 min)

**File:** `apps/api/src/integrations/jira/controllers/jira-ticket.controller.ts`

Add these endpoints:

```typescript
@Post('trigger/:conversationId')
@Roles('admin', 'agent')
@ApiOperation({ summary: 'Manually trigger ticket creation from conversation' })
@ApiParam({ name: 'conversationId', description: 'Conversation UUID' })
@ApiResponse({ status: 201, description: 'Ticket created or exists' })
async triggerFromConversation(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
  @Param('conversationId') conversationId: string,
  @Body() options?: { force?: boolean },
) {
  const result = await this.jiraTriggerService.createFromConversation(
    orgId,
    conversationId,
    user.userId,
    options,
  );

  return result;
}

@Post('trigger/batch')
@Roles('admin')
@ApiOperation({ summary: 'Batch create tickets for qualifying conversations' })
@ApiResponse({ status: 200, description: 'Batch creation complete' })
async batchTrigger(
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
  @Body() options?: { dryRun?: boolean; limit?: number },
) {
  const results = await this.jiraTriggerService.batchCreateTickets(
    orgId,
    user.userId,
    options,
  );

  return {
    success: true,
    totalProcessed: results.length,
    results,
  };
}

@Get('config/trigger')
@Roles('admin', 'agent')
@ApiOperation({ summary: 'Get trigger configuration' })
async getTriggerConfig(@CurrentOrganization() orgId: string) {
  const config = await this.jiraTriggerService['getTriggerConfig'](orgId);

  return {
    success: true,
    data: config,
  };
}

@Patch('config/trigger')
@Roles('admin')
@ApiOperation({ summary: 'Update trigger configuration' })
async updateTriggerConfig(
  @CurrentOrganization() orgId: string,
  @Body() config: any,
) {
  const updated = await this.jiraTriggerService.updateTriggerConfig(orgId, config);

  return {
    success: true,
    data: updated,
  };
}
```

Don't forget to inject `JiraTriggerService` in constructor:

```typescript
constructor(
  private readonly jiraTicketService: JiraTicketService,
  private readonly jiraTriggerService: JiraTriggerService,
) {}
```

---

### Step 3: Add Schema Enhancement (Optional) (10 min)

**File:** `apps/api/prisma/schema.prisma`

Add `jiraConfig` to Organization model (if not exists):

```prisma
model Organization {
  // ... existing fields
  jiraConfig    Json?  @map("jira_config")
  // ...
}
```

Run migration:

```bash
npx prisma migrate dev --name add-jira-config-to-org
```

---

### Step 4: Write Unit Tests (20 min)

**File:** `apps/api/src/integrations/jira/jira-trigger.service.spec.ts`

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { JiraTriggerService } from './jira-trigger.service';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraTicketService } from './jira-ticket.service';

describe('JiraTriggerService', () => {
  let service: JiraTriggerService;
  let prisma: jest.Mocked<PrismaService>;
  let jiraTicket: jest.Mocked<JiraTicketService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JiraTriggerService,
        {
          provide: PrismaService,
          useValue: {
            conversation: { findFirst: jest.fn(), findMany: jest.fn() },
            organization: { findUnique: jest.fn(), update: jest.fn() },
          },
        },
        {
          provide: JiraTicketService,
          useValue: {
            checkDuplicate: jest.fn(),
            create: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<JiraTriggerService>(JiraTriggerService);
    prisma = module.get(PrismaService) as jest.Mocked<PrismaService>;
    jiraTicket = module.get(JiraTicketService) as jest.Mocked<JiraTicketService>;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('shouldCreateTicket', () => {
    const mockConfig = {
      enabled: true,
      conditions: {
        escalatedStatus: true,
        lowConfidence: { threshold: 0.5, enabled: true },
      },
      ticketDefaults: { priority: 'Medium', issueType: 'Task', picIdJira: 'pic-1', labels: [] },
    };

    it('should return true for escalated conversation', async () => {
      const conversation = { status: 'escalated', createdAt: new Date() };

      const result = await service.shouldCreateTicket('org-1', conversation, mockConfig);

      expect(result).toBe(true);
    });

    it('should return true for low confidence', async () => {
      const conversation = { status: 'open', aiConfidence: 0.3, createdAt: new Date() };

      const result = await service.shouldCreateTicket('org-1', conversation, mockConfig);

      expect(result).toBe(true);
    });

    it('should return false when conditions not met', async () => {
      const conversation = { status: 'open', aiConfidence: 0.8, createdAt: new Date() };

      const result = await service.shouldCreateTicket('org-1', conversation, mockConfig);

      expect(result).toBe(false);
    });
  });

  describe('createFromConversation', () => {
    it('should create ticket from conversation', async () => {
      const mockConversation = {
        id: 'conv-1',
        status: 'escalated',
        messages: [{ content: 'Hello', senderType: 'user' }],
        contact: { name: 'John Doe' },
        createdAt: new Date(),
      };

      const mockTicket = { id: 'ticket-1', jiraIssueKey: 'TEST-123' };

      (prisma.conversation.findFirst as jest.Mock).mockResolvedValue(mockConversation);
      (prisma.organization.findUnique as jest.Mock).mockResolvedValue({ jiraConfig: null });
      (jiraTicket.checkDuplicate as jest.Mock).mockResolvedValue(null);
      (jiraTicket.create as jest.Mock).mockResolvedValue(mockTicket);

      const result = await service.createFromConversation('org-1', 'conv-1', 'user-1');

      expect(result.success).toBe(true);
      expect(result.ticket).toEqual(mockTicket);
      expect(jiraTicket.create).toHaveBeenCalled();
    });
  });
});
```

---

## Todo Checklist

- [ ] Implement `JiraTriggerService` with all methods
- [ ] Add trigger endpoints to controller
- [ ] Add `jiraConfig` to Organization schema (optional)
- [ ] Run migration if schema changed
- [ ] Write unit tests for trigger logic
- [ ] Test manual trigger endpoint
- [ ] Test batch trigger (dry run mode)
- [ ] Configure trigger settings via API
- [ ] Document trigger conditions in README

---

## Success Criteria

- ✅ Manual trigger creates ticket from conversation
- ✅ Trigger conditions evaluated correctly
- ✅ Duplicate detection prevents multiple tickets
- ✅ Batch processing works with dry-run mode
- ✅ Configuration stored per organization
- ✅ Force flag bypasses conditions
- ✅ Unit tests passing
- ✅ API endpoints documented in Swagger

---

## Related Files

**Created:**
- `apps/api/src/integrations/jira/jira-trigger.service.spec.ts`

**Modified:**
- `apps/api/src/integrations/jira/jira-trigger.service.ts` (full implementation)
- `apps/api/src/integrations/jira/controllers/jira-ticket.controller.ts` (add trigger endpoints)
- `apps/api/prisma/schema.prisma` (optional: jiraConfig field)

---

## Next Phase

[Phase 05: Webhook Handler (Optional)](phase-05-webhook-handler.md)
