# Phase 05: Webhook Handler (Optional)

**Estimated Effort:** 1.5 hours
**Priority:** P3 (Optional - Bidirectional Sync)
**Status:** Pending
**Dependencies:** Phase 02 complete

---

## Context

Implement webhook receiver to handle Jira events (issue updates, status changes, comments). This enables bidirectional sync where changes in Jira automatically update the database.

**Use Cases:**
- Sync status changes from Jira to DB
- Update assignee when changed in Jira
- Track time metrics (response/completion times)
- Add Jira comments as conversation notes

**Note:** This phase is optional for MVP. Can be implemented later if bidirectional sync is needed.

---

## Objectives

1. Implement webhook receiver endpoint
2. Add signature validation guard
3. Process Jira webhook events
4. Update database based on events
5. Add webhook configuration docs

---

## Implementation Steps

### Step 1: Implement Webhook Service (45 min)

**File:** `apps/api/src/integrations/jira/jira-webhook.service.ts`

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraTicketService } from './jira-ticket.service';

export interface JiraWebhookEvent {
  webhookEvent: string; // 'jira:issue_updated', 'jira:issue_created', etc.
  timestamp: number;
  issue_event_type_name?: string; // 'issue_updated', 'issue_assigned', etc.
  issue: {
    id: string;
    key: string;
    fields: {
      summary: string;
      description: any;
      status: { name: string; id: string };
      assignee: { accountId: string; displayName: string } | null;
      priority: { name: string };
      updated: string;
      created: string;
    };
  };
  changelog?: {
    items: Array<{
      field: string;
      fieldtype: string;
      from: string;
      fromString: string;
      to: string;
      toString: string;
    }>;
  };
}

@Injectable()
export class JiraWebhookService {
  private readonly logger = new Logger(JiraWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraTicketService: JiraTicketService,
  ) {}

  /**
   * Handle incoming Jira webhook event
   */
  async handleWebhook(event: JiraWebhookEvent): Promise<any> {
    this.logger.debug(`Received Jira webhook: ${event.webhookEvent}`);

    try {
      const { webhookEvent, issue, changelog } = event;

      // Find ticket in database by jiraIssueKey
      const ticket = await this.prisma.jiraTicket.findFirst({
        where: { jiraIssueKey: issue.key },
      });

      if (!ticket) {
        this.logger.warn(`Ticket ${issue.key} not found in database - ignoring webhook`);
        return { success: true, message: 'Ticket not found - ignored' };
      }

      // Process based on event type
      switch (webhookEvent) {
        case 'jira:issue_updated':
          await this.handleIssueUpdated(ticket, issue, changelog);
          break;

        case 'jira:issue_deleted':
          await this.handleIssueDeleted(ticket, issue);
          break;

        case 'comment_created':
          await this.handleCommentCreated(ticket, event as any);
          break;

        default:
          this.logger.debug(`Unhandled webhook event: ${webhookEvent}`);
      }

      return {
        success: true,
        message: `Processed ${webhookEvent} for ${issue.key}`,
      };
    } catch (error) {
      this.logger.error('Webhook processing failed:', error);
      // Return success to prevent Jira retries
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * Handle issue updated event
   */
  private async handleIssueUpdated(
    ticket: any,
    issue: JiraWebhookEvent['issue'],
    changelog?: JiraWebhookEvent['changelog'],
  ): Promise<void> {
    this.logger.debug(`Updating ticket ${ticket.id} from Jira webhook`);

    const updates: any = {};

    // Update status
    if (issue.fields.status.name !== ticket.status) {
      updates.status = issue.fields.status.name.toLowerCase();

      // Track completion time
      if (updates.status === 'done' && !ticket.timeCompleted) {
        updates.timeCompleted = new Date();
      }
    }

    // Update assignee
    if (issue.fields.assignee) {
      if (issue.fields.assignee.accountId !== ticket.picIdJira) {
        updates.picIdJira = issue.fields.assignee.accountId;
      }
    }

    // Update priority
    if (issue.fields.priority.name !== ticket.priority) {
      updates.priority = issue.fields.priority.name;
    }

    // Track first response time (if status changed to "in progress" and no response time yet)
    if (changelog) {
      const statusChange = changelog.items.find((item) => item.field === 'status');
      if (
        statusChange &&
        statusChange.toString.toLowerCase().includes('progress') &&
        !ticket.timeResponse
      ) {
        updates.timeResponse = new Date();
      }
    }

    // Update metadata with changelog
    if (changelog) {
      updates.metadata = {
        ...(ticket.metadata as any),
        lastWebhookUpdate: new Date().toISOString(),
        lastChangelog: changelog.items,
      };
    }

    // Apply updates
    if (Object.keys(updates).length > 0) {
      await this.prisma.jiraTicket.update({
        where: { id: ticket.id },
        data: updates,
      });

      this.logger.log(`Ticket ${ticket.jiraIssueKey} synced from Jira webhook`);
    } else {
      this.logger.debug(`No updates needed for ${ticket.jiraIssueKey}`);
    }
  }

  /**
   * Handle issue deleted event
   */
  private async handleIssueDeleted(ticket: any, issue: JiraWebhookEvent['issue']): Promise<void> {
    this.logger.warn(`Jira issue ${issue.key} deleted - marking in metadata`);

    // Don't delete from DB, just mark as deleted in Jira
    await this.prisma.jiraTicket.update({
      where: { id: ticket.id },
      data: {
        metadata: {
          ...(ticket.metadata as any),
          deletedInJira: true,
          deletedAt: new Date().toISOString(),
        },
      },
    });
  }

  /**
   * Handle comment created event
   */
  private async handleCommentCreated(ticket: any, event: any): Promise<void> {
    this.logger.debug(`Comment added to ${ticket.jiraIssueKey}`);

    // Store comment in metadata (or create separate table if needed)
    const comments = (ticket.metadata as any)?.comments || [];
    comments.push({
      author: event.comment?.author?.displayName,
      body: event.comment?.body,
      created: event.comment?.created,
    });

    await this.prisma.jiraTicket.update({
      where: { id: ticket.id },
      data: {
        metadata: {
          ...(ticket.metadata as any),
          comments,
        },
      },
    });
  }

  /**
   * Validate webhook signature (Jira uses HMAC-SHA256)
   */
  validateSignature(payload: string, signature: string, secret: string): boolean {
    const crypto = require('crypto');

    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(payload);
    const expectedSignature = hmac.digest('hex');

    return signature === expectedSignature;
  }
}
```

---

### Step 2: Create Webhook Guard (20 min)

**File:** `apps/api/src/integrations/jira/guards/jira-signature.guard.ts`

```typescript
import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JiraWebhookService } from '../jira-webhook.service';

@Injectable()
export class JiraSignatureGuard implements CanActivate {
  private readonly logger = new Logger(JiraSignatureGuard.name);
  private readonly webhookSecret: string;

  constructor(
    private configService: ConfigService,
    private jiraWebhookService: JiraWebhookService,
  ) {
    this.webhookSecret = this.configService.get('JIRA_WEBHOOK_SECRET', '');
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    // Skip validation if no secret configured (dev mode)
    if (!this.webhookSecret) {
      this.logger.warn('JIRA_WEBHOOK_SECRET not set - skipping signature validation');
      return true;
    }

    // Get signature from header
    const signature = request.headers['x-hub-signature'] || request.headers['x-atlassian-webhook-identifier'];

    if (!signature) {
      this.logger.error('Missing webhook signature header');
      throw new UnauthorizedException('Missing webhook signature');
    }

    // Get raw body (need to configure raw body parser for webhook endpoint)
    const rawBody = JSON.stringify(request.body);

    // Validate signature
    const isValid = this.jiraWebhookService.validateSignature(
      rawBody,
      signature,
      this.webhookSecret,
    );

    if (!isValid) {
      this.logger.error('Invalid webhook signature');
      throw new UnauthorizedException('Invalid webhook signature');
    }

    this.logger.debug('Webhook signature validated successfully');
    return true;
  }
}
```

---

### Step 3: Create Webhook Controller (15 min)

**File:** `apps/api/src/integrations/jira/controllers/jira-webhook.controller.ts`

```typescript
import { Controller, Post, Body, UseGuards, HttpCode, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { Public } from '../../../modules/auth/decorators/public.decorator';
import { JiraSignatureGuard } from '../guards/jira-signature.guard';
import { JiraWebhookService, JiraWebhookEvent } from '../jira-webhook.service';

@ApiTags('Jira Webhooks')
@Controller('webhooks/jira')
export class JiraWebhookController {
  private readonly logger = new Logger(JiraWebhookController.name);

  constructor(private webhookService: JiraWebhookService) {}

  /**
   * Jira webhook endpoint
   * Validates signature and processes webhook events
   */
  @Public()
  @Post()
  @HttpCode(200)
  @UseGuards(JiraSignatureGuard)
  @ApiOperation({ summary: 'Receive Jira webhook events' })
  @ApiResponse({ status: 200, description: 'Webhook processed' })
  async handleWebhook(@Body() event: JiraWebhookEvent) {
    this.logger.debug(`Received Jira webhook: ${event.webhookEvent}`);

    try {
      const result = await this.webhookService.handleWebhook(event);
      return result;
    } catch (error) {
      this.logger.error('Webhook processing failed:', error);
      // Still return 200 to prevent Jira from retrying
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}
```

---

### Step 4: Register Webhook Components (10 min)

**File:** `apps/api/src/integrations/jira/jira.module.ts`

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JiraApiService } from './jira-api.service';
import { JiraTicketService } from './jira-ticket.service';
import { JiraTriggerService } from './jira-trigger.service';
import { JiraWebhookService } from './jira-webhook.service';
import { JiraTicketController } from './controllers/jira-ticket.controller';
import { JiraWebhookController } from './controllers/jira-webhook.controller';
import { JiraSignatureGuard } from './guards/jira-signature.guard';

@Module({
  imports: [ConfigModule],
  controllers: [
    JiraTicketController,
    JiraWebhookController, // Add webhook controller
  ],
  providers: [
    JiraApiService,
    JiraTicketService,
    JiraTriggerService,
    JiraWebhookService,
    JiraSignatureGuard, // Add guard
  ],
  exports: [
    JiraApiService,
    JiraTicketService,
    JiraTriggerService,
    JiraWebhookService,
  ],
})
export class JiraModule {}
```

---

### Step 5: Add Environment Variables (5 min)

**File:** `apps/api/.env.example`

```bash
# Jira Webhook Configuration
JIRA_WEBHOOK_SECRET=your-webhook-secret-here
```

---

### Step 6: Write Unit Tests (15 min)

**File:** `apps/api/src/integrations/jira/jira-webhook.service.spec.ts`

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { JiraWebhookService } from './jira-webhook.service';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraTicketService } from './jira-ticket.service';

describe('JiraWebhookService', () => {
  let service: JiraWebhookService;
  let prisma: jest.Mocked<PrismaService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JiraWebhookService,
        {
          provide: PrismaService,
          useValue: {
            jiraTicket: {
              findFirst: jest.fn(),
              update: jest.fn(),
            },
          },
        },
        {
          provide: JiraTicketService,
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<JiraWebhookService>(JiraWebhookService);
    prisma = module.get(PrismaService) as jest.Mocked<PrismaService>;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('handleWebhook', () => {
    const mockEvent = {
      webhookEvent: 'jira:issue_updated',
      timestamp: Date.now(),
      issue: {
        id: '10001',
        key: 'TEST-123',
        fields: {
          summary: 'Updated summary',
          status: { name: 'In Progress', id: '3' },
          assignee: { accountId: 'user-1', displayName: 'John Doe' },
          priority: { name: 'High' },
          updated: new Date().toISOString(),
          created: new Date().toISOString(),
        },
      },
      changelog: {
        items: [
          {
            field: 'status',
            fieldtype: 'jira',
            from: '1',
            fromString: 'Open',
            to: '3',
            toString: 'In Progress',
          },
        ],
      },
    };

    it('should process issue_updated event', async () => {
      const mockTicket = {
        id: 'ticket-1',
        jiraIssueKey: 'TEST-123',
        status: 'open',
        metadata: {},
      };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(mockTicket);
      (prisma.jiraTicket.update as jest.Mock).mockResolvedValue({ ...mockTicket, status: 'in progress' });

      const result = await service.handleWebhook(mockEvent);

      expect(result.success).toBe(true);
      expect(prisma.jiraTicket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: mockTicket.id },
          data: expect.objectContaining({
            status: 'in progress',
          }),
        }),
      );
    });

    it('should ignore webhook for non-existent ticket', async () => {
      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(null);

      const result = await service.handleWebhook(mockEvent);

      expect(result.success).toBe(true);
      expect(result.message).toContain('Ticket not found');
      expect(prisma.jiraTicket.update).not.toHaveBeenCalled();
    });
  });

  describe('validateSignature', () => {
    it('should validate correct signature', () => {
      const payload = JSON.stringify({ test: 'data' });
      const secret = 'test-secret';

      const crypto = require('crypto');
      const hmac = crypto.createHmac('sha256', secret);
      hmac.update(payload);
      const signature = hmac.digest('hex');

      const isValid = service.validateSignature(payload, signature, secret);

      expect(isValid).toBe(true);
    });

    it('should reject invalid signature', () => {
      const payload = JSON.stringify({ test: 'data' });
      const secret = 'test-secret';
      const invalidSignature = 'invalid-signature';

      const isValid = service.validateSignature(payload, invalidSignature, secret);

      expect(isValid).toBe(false);
    });
  });
});
```

---

## Jira Webhook Configuration

### Setup in Jira

1. **Navigate to Jira Settings:**
   - Go to `Settings` → `System` → `Webhooks`

2. **Create Webhook:**
   - Click "Create a webhook"
   - Name: `Chatbot Webhook`
   - URL: `https://your-api.com/webhooks/jira`
   - Events: Select relevant events
     - Issue: updated, created, deleted
     - Comment: created
   - Secret: Generate strong secret, add to `JIRA_WEBHOOK_SECRET`

3. **Test Webhook:**
   - Use Jira's "Test" button
   - Check API logs for incoming events

### Webhook Events

Supported events:
- `jira:issue_updated` - Status, assignee, priority changes
- `jira:issue_deleted` - Issue deleted in Jira
- `comment_created` - New comment added

---

## Todo Checklist

- [ ] Implement `JiraWebhookService` with event handlers
- [ ] Create `JiraSignatureGuard` for validation
- [ ] Create `JiraWebhookController`
- [ ] Register components in `JiraModule`
- [ ] Add `JIRA_WEBHOOK_SECRET` to env vars
- [ ] Write unit tests for webhook service
- [ ] Configure webhook in Jira UI
- [ ] Test webhook with real Jira events
- [ ] Document webhook setup process

---

## Success Criteria

- ✅ Webhook endpoint receives Jira events
- ✅ Signature validation works correctly
- ✅ Status changes sync to database
- ✅ Assignee changes sync to database
- ✅ Response time tracked on first status change
- ✅ Completion time tracked when status = done
- ✅ Non-existent tickets ignored gracefully
- ✅ Invalid signatures rejected
- ✅ Unit tests passing

---

## Related Files

**Created:**
- `apps/api/src/integrations/jira/guards/jira-signature.guard.ts`
- `apps/api/src/integrations/jira/controllers/jira-webhook.controller.ts`
- `apps/api/src/integrations/jira/jira-webhook.service.spec.ts`

**Modified:**
- `apps/api/src/integrations/jira/jira-webhook.service.ts` (full implementation)
- `apps/api/src/integrations/jira/jira.module.ts` (add webhook components)
- `apps/api/.env.example` (add JIRA_WEBHOOK_SECRET)

---

## Next Phase

[Phase 06: Testing & Documentation](phase-06-testing-documentation.md)
