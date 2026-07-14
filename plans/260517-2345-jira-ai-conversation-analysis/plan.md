---
title: "Jira AI Conversation Analysis Enhancement"
description: "Enhance Jira integration với AI-powered conversation analysis, duplicate detection, và batch processing từ n8n workflow"
status: pending
priority: P2
effort: 8h
branch: master
tags: [jira, ai, conversation-analysis, gemini, batch-processing]
created: 2026-05-17
reviewed: 2026-05-18
---

# Jira AI Conversation Analysis Enhancement - Implementation Plan

**Project:** Multi-Tenant AI Chatbot SaaS
**Module:** Jira Integration Enhancement
**Estimated Effort:** 8 hours
**Priority:** P2 (Medium)
**Status:** Pending
**Base:** Existing Jira Integration Module (v1.0.0)

---

## Overview

Nâng cấp Jira integration module hiện tại với các tính năng từ workflow n8n production:
- AI-powered conversation analysis (Gemini)
- Smart duplicate detection với AI comparison
- Batch processing cho multiple conversations
- Custom fields mapping cho Jira
- Schedule-based auto-creation

**Workflow n8n hiện tại:**
- Chạy mỗi 15 phút, parse conversations từ Zalo OA
- Dùng Gemini AI để extract issues từ conversation text
- Check duplicate với tickets Jira 2 ngày gần đây
- Tự động tạo tickets với custom fields mapping
- Track time_raise và time_response từ conversation

---

## Phase Breakdown

| Phase | Description | Effort | Status |
|-------|-------------|--------|--------|
| Phase 01 | AI Conversation Analysis Service | 2.5h | ⬜ Pending |
| Phase 02 | Enhanced Duplicate Detection | 1.5h | ⬜ Pending |
| Phase 03 | Batch Processing Support | 1.5h | ⬜ Pending |
| Phase 04 | Custom Fields Mapping | 1.5h | ⬜ Pending |
| Phase 05 | Schedule-based Auto-Creation | 1h | ⬜ Pending |

**Total:** 8 hours

---

## Architecture

### Current System
```
Conversation → JiraTriggerService → JiraTicketService → Jira API
```

### Enhanced System
```
Conversations (batch)
    ↓
ConversationAnalysisService (Gemini AI)
    ↓
Extract: customer, issue, priority, time_raise, time_response
    ↓
SmartDuplicateService (AI comparison)
    ↓
JiraBatchService
    ↓
Jira API (with custom fields)
```

---

## Phase 01: AI Conversation Analysis Service (2.5h)

### Goal
Tạo service dùng Gemini AI để parse conversation text và extract ticket information.

### Input
```typescript
interface ConversationInput {
  conversationId: string;
  groupId: string;
  groupName: string;
  messages: Array<{
    senderId: string;
    senderType: 'customer' | 'agent';
    message: string;
    sendAt: Date;
  }>;
}
```

### Output
```typescript
interface ExtractedIssue {
  customerName: string;
  customerIdJira: string;
  picIdJira: string;
  issue: string;              // Summary (max 10 words)
  priority: '2' | '3';        // 2=High, 3=Medium
  timeRaise: Date;            // Timestamp khi customer raise issue
  timeResponse: Date | null;  // Timestamp khi agent phản hồi (null nếu chưa)
}
```

### Implementation

**File:** `apps/api/src/integrations/jira/services/conversation-analysis.service.ts`

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';

@Injectable()
export class ConversationAnalysisService {
  private readonly logger = new Logger(ConversationAnalysisService.name);
  private readonly genAI: GoogleGenerativeAI;

  constructor(private configService: ConfigService) {
    const apiKey = this.configService.get('GEMINI_API_KEY');
    this.genAI = new GoogleGenerativeAI(apiKey);
  }

  /**
   * Analyze conversation và extract issues
   */
  async analyzeConversation(
    conversation: ConversationInput,
    metadata: {
      customerIdJira: string;
      picIdJira: string;
    }
  ): Promise<ExtractedIssue[]> {
    const conversationText = this.formatConversation(conversation);
    const prompt = this.buildPrompt(conversationText, metadata);

    const model = this.genAI.getGenerativeModel({
      model: 'gemini-1.5-flash',
      generationConfig: {
        responseMimeType: 'application/json',
      }
    });

    const result = await model.generateContent(prompt);
    const response = result.response.text();

    return this.parseResponse(response, conversation.groupName);
  }

  /**
   * Format conversation thành text format
   */
  private formatConversation(conversation: ConversationInput): string {
    return conversation.messages
      .map(m => `[${m.sendAt.toISOString()}] - [${m.senderId}]: ${m.message}`)
      .join('\n');
  }

  /**
   * Build prompt cho Gemini (dựa trên n8n workflow)
   */
  private buildPrompt(conversationText: string, metadata: any): string {
    return `
## Vai trò
Bạn là chuyên gia phân tích hội thoại hỗ trợ khách hàng.
Nhiệm vụ: Đọc log chat và trích xuất các Issue của KHÁCH HÀNG cần xử lý.

## Định nghĩa Issue
- Issue là yêu cầu/lỗi/câu hỏi do khách hàng đưa ra cần xử lý.
- KHÔNG tạo Issue cho trao đổi nội bộ của khách hàng.

## Priority
- "2" (High): Khẩn cấp, block vận hành, có từ "gấp"/"khẩn"
- "3" (Medium): Các trường hợp còn lại

## Thời gian
- time_raise: Timestamp dòng đầu tiên khách nêu issue
- time_response: Timestamp dòng đầu tiên agent phản hồi (null nếu chưa)

## Output Format
Trả về JSON array:
[
  {
    "customer_name": "${metadata.customerName || 'Unknown'}",
    "customer_id_jira": "${metadata.customerIdJira}",
    "pic_id_jira": "${metadata.picIdJira}",
    "issue": "Tóm tắt issue (max 10 từ)",
    "priority": "2" or "3",
    "time_raise": "<ISO timestamp>",
    "time_response": "<ISO timestamp>" or null
  }
]

## Conversation:
${conversationText}
`;
  }

  private parseResponse(response: string, customerName: string): ExtractedIssue[] {
    const parsed = JSON.parse(response);
    return parsed.map((item: any) => ({
      customerName: item.customer_name || customerName,
      customerIdJira: item.customer_id_jira,
      picIdJira: item.pic_id_jira,
      issue: item.issue,
      priority: item.priority,
      timeRaise: new Date(item.time_raise),
      timeResponse: item.time_response ? new Date(item.time_response) : null,
    }));
  }
}
```

### Testing
- Unit tests với mock Gemini API
- Integration tests với real conversation data
- Validate output format

---

## Phase 02: Enhanced Duplicate Detection (1.5h)

### Goal
Smart duplicate detection dùng AI để so sánh issues với tickets Jira gần đây.

### Implementation

**File:** `apps/api/src/integrations/jira/services/smart-duplicate.service.ts`

```typescript
@Injectable()
export class SmartDuplicateService {
  constructor(
    private jiraApiService: JiraApiService,
    private genAI: GoogleGenerativeAI,
  ) {}

  /**
   * Check duplicates với AI comparison
   */
  async filterDuplicates(
    issues: ExtractedIssue[],
    organizationId: string,
  ): Promise<{
    uniqueIssues: ExtractedIssue[];
    duplicates: Array<{
      issue: ExtractedIssue;
      matchedTicket: string;
    }>;
  }> {
    // 1. Lấy tickets Jira 2 ngày gần đây
    const recentTickets = await this.getRecentTickets(organizationId);

    // 2. Build prompt cho AI comparison
    const prompt = this.buildComparisonPrompt(issues, recentTickets);

    // 3. Call Gemini AI
    const model = this.genAI.getGenerativeModel({
      model: 'gemini-1.5-flash',
      generationConfig: { responseMimeType: 'application/json' }
    });

    const result = await model.generateContent(prompt);
    const response = JSON.parse(result.response.text());

    return {
      uniqueIssues: response.list_not_double,
      duplicates: response.double_pairs,
    };
  }

  private async getRecentTickets(orgId: string): Promise<any[]> {
    const jql = `created >= -2d ORDER BY created DESC`;
    return await this.jiraApiService.searchIssues(jql, ['summary', 'created']);
  }

  private buildComparisonPrompt(issues: ExtractedIssue[], tickets: any[]): string {
    return `
## Role
Bạn là chuyên gia so sánh và loại bỏ ticket trùng lặp.

## Input
List A (New Issues): ${JSON.stringify(issues)}
List B (Existing Tickets): ${JSON.stringify(tickets.map(t => ({ summary: t.fields.summary })))}

## Goal
Loại bỏ issues trong List A nếu đã tồn tại trong List B (cùng customer).

## Rules
1. Match mã tham chiếu (DI, DO, ST, THP, PO, số dài >=6 chữ số)
2. Match bản chất vấn đề (cùng underlying issue + có anchor trùng)
3. Không match mơ hồ

## Output
{
  "list_not_double": [...],  // Issues không trùng
  "double_pairs": [          // Issues trùng
    {
      "customer_name": "...",
      "issue": "...",
      "summary_double": "..."
    }
  ]
}
`;
  }
}
```

### Features
- AI-powered semantic comparison
- Reference code matching (DI, DO, ST, PO)
- Customer-specific duplicate checking
- Return both unique and duplicate lists

---

## Phase 03: Batch Processing Support (1.5h)

### Goal
Xử lý nhiều conversations cùng lúc thay vì từng cái một.

### Implementation

**File:** `apps/api/src/integrations/jira/services/jira-batch.service.ts`

```typescript
@Injectable()
export class JiraBatchService {
  constructor(
    private conversationAnalysis: ConversationAnalysisService,
    private smartDuplicate: SmartDuplicateService,
    private jiraTicketService: JiraTicketService,
    private prisma: PrismaService,
    private auditLog: AuditLogService,
  ) {}

  /**
   * Process batch conversations và tạo tickets
   */
  async processBatch(
    organizationId: string,
    conversations: ConversationInput[],
    userId: string,
  ): Promise<{
    created: number;
    duplicates: number;
    errors: number;
  }> {
    const allIssues: ExtractedIssue[] = [];

    // 1. Analyze tất cả conversations
    for (const conv of conversations) {
      try {
        const metadata = await this.getConversationMetadata(conv);
        const issues = await this.conversationAnalysis.analyzeConversation(conv, metadata);
        allIssues.push(...issues);
      } catch (error) {
        this.logger.error(`Failed to analyze conversation ${conv.conversationId}:`, error);
      }
    }

    // 2. Filter duplicates (AI comparison)
    const { uniqueIssues, duplicates } = await this.smartDuplicate.filterDuplicates(
      allIssues,
      organizationId,
    );

    // 3. Create tickets cho unique issues
    const results = {
      created: 0,
      duplicates: duplicates.length,
      errors: 0,
    };

    for (const issue of uniqueIssues) {
      try {
        await this.jiraTicketService.create(
          organizationId,
          this.mapToCreateDto(issue),
          userId,
        );
        results.created++;
      } catch (error) {
        this.logger.error(`Failed to create ticket:`, error);
        results.errors++;
      }
    }

    return results;
  }

  private mapToCreateDto(issue: ExtractedIssue): CreateJiraTicketDto {
    return {
      customerName: issue.customerName,
      customerIdJira: issue.customerIdJira,
      summary: `[Autolog] [${issue.customerName}] [${issue.issue}]`,
      description: issue.issue,
      priority: issue.priority === '2' ? 'High' : 'Medium',
      picIdJira: issue.picIdJira,
      timeRaised: issue.timeRaise,
      timeResponse: issue.timeResponse,
    };
  }
}
```

### API Endpoint

**File:** `apps/api/src/integrations/jira/controllers/jira-batch.controller.ts`

```typescript
@ApiTags('Jira Batch')
@Controller('jira/batch')
@UseGuards(JwtAuthGuard, OrganizationGuard)
export class JiraBatchController {
  constructor(private batchService: JiraBatchService) {}

  @Post('process-conversations')
  @Roles('admin', 'agent')
  async processBatch(
    @GetOrganization() organizationId: string,
    @GetUser() user: User,
    @Body() dto: ProcessBatchDto,
  ) {
    return await this.batchService.processBatch(
      organizationId,
      dto.conversations,
      user.id,
    );
  }
}
```

---

## Phase 04: Custom Fields Mapping (1.5h)

### Goal
Support Jira custom fields như trong workflow n8n.

### Custom Fields Mapping

```typescript
interface JiraCustomFields {
  customfield_12129: string;  // Thời gian khách raise (ISO timestamp)
  customfield_12131: string;  // Thời gian nhận ticket (ISO timestamp)
  customfield_12130: string;  // Thời gian xử lý xong (ISO timestamp)
  customfield_12492: {        // Team PIC (dropdown)
    id: string;
  };
  customfield_10998: {        // Category (dropdown)
    id: string;
  };
  customfield_12360: {        // Phân loại Ticket (dropdown)
    id: string;               // 12997=Lỗi hệ thống, 12998=Lỗi người dùng, etc.
  };
  customfield_10823: string;  // Start date (YYYY-MM-DD)
  duedate: string;            // Due date (YYYY-MM-DD)
}
```

### Implementation

**File:** `apps/api/src/integrations/jira/jira-api.service.ts` (Update)

```typescript
// Thêm vào createIssue method
async createIssue(params: CreateJiraIssueParams): Promise<JiraIssueResponse> {
  const payload = {
    fields: {
      project: { key: params.projectKey },
      issuetype: { id: params.issueTypeId },
      summary: params.summary,
      description: this.formatDescription(params.description),
      priority: { id: this.mapPriority(params.priority) },
      assignee: { id: params.assigneeId },

      // Custom fields
      ...this.mapCustomFields(params.customFields),
    },
  };

  const response = await this.httpClient.post('/rest/api/3/issue', payload);
  return response.data;
}

private mapCustomFields(customFields?: CustomFieldsInput): any {
  if (!customFields) return {};

  return {
    customfield_12129: customFields.timeRaise?.toISOString(),
    customfield_12131: customFields.timeResponse?.toISOString(),
    customfield_12130: customFields.timeCompleted?.toISOString(),
    customfield_12492: customFields.teamPicId ? { id: customFields.teamPicId } : undefined,
    customfield_10998: customFields.categoryId ? { id: customFields.categoryId } : undefined,
    customfield_12360: customFields.ticketTypeId ? { id: customFields.ticketTypeId } : undefined,
    customfield_10823: customFields.startDate,
    duedate: customFields.dueDate,
  };
}
```

### Configuration

**File:** `.env` (Update)

```bash
# Jira Custom Fields Configuration
JIRA_CUSTOM_FIELD_TIME_RAISE=customfield_12129
JIRA_CUSTOM_FIELD_TIME_RESPONSE=customfield_12131
JIRA_CUSTOM_FIELD_TIME_COMPLETED=customfield_12130
JIRA_CUSTOM_FIELD_TEAM_PIC=customfield_12492
JIRA_CUSTOM_FIELD_CATEGORY=customfield_10998
JIRA_CUSTOM_FIELD_TICKET_TYPE=customfield_12360

# Default values
JIRA_DEFAULT_TEAM_PIC_ID=13097  # ASM_STM
JIRA_DEFAULT_TICKET_TYPE_ID=12997  # Lỗi hệ thống
```

---

## Phase 05: Schedule-based Auto-Creation (1h)

### Goal
Tự động chạy batch processing theo schedule (giống n8n workflow chạy mỗi 15 phút).

### Implementation

**File:** `apps/api/src/integrations/jira/jira-scheduler.service.ts`

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class JiraSchedulerService {
  private readonly logger = new Logger(JiraSchedulerService.name);

  constructor(
    private batchService: JiraBatchService,
    private prisma: PrismaService,
  ) {}

  /**
   * Chạy mỗi 15 phút (giống n8n workflow)
   */
  @Cron('*/15 * * * *')
  async processRecentConversations() {
    this.logger.log('Starting scheduled Jira ticket creation...');

    try {
      // 1. Lấy conversations trong 1 giờ qua chưa có ticket
      const conversations = await this.getRecentConversations();

      if (conversations.length === 0) {
        this.logger.log('No new conversations to process');
        return;
      }

      // 2. Group theo organization
      const grouped = this.groupByOrganization(conversations);

      // 3. Process từng organization
      for (const [orgId, convs] of Object.entries(grouped)) {
        const result = await this.batchService.processBatch(
          orgId,
          convs,
          'system', // System user
        );

        this.logger.log(
          `Org ${orgId}: Created ${result.created}, Duplicates ${result.duplicates}, Errors ${result.errors}`,
        );
      }
    } catch (error) {
      this.logger.error('Scheduled job failed:', error);
    }
  }

  private async getRecentConversations(): Promise<ConversationInput[]> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    // Query conversations với messages trong 1h qua
    // và chưa có jiraTicket linked
    const conversations = await this.prisma.conversation.findMany({
      where: {
        updatedAt: { gte: oneHourAgo },
        jiraTickets: { none: {} }, // Chưa có ticket
      },
      include: {
        messages: {
          where: { createdAt: { gte: oneHourAgo } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    return conversations.map(this.mapToConversationInput);
  }
}
```

### Module Registration

**File:** `apps/api/src/integrations/jira/jira.module.ts` (Update)

```typescript
import { ScheduleModule } from '@nestjs/schedule';

@Module({
  imports: [
    ConfigModule,
    ScheduleModule.forRoot(), // Enable scheduling
  ],
  controllers: [
    JiraTicketController,
    JiraWebhookController,
    JiraBatchController, // NEW
  ],
  providers: [
    JiraApiService,
    JiraTicketService,
    JiraTriggerService,
    JiraWebhookService,
    JiraSignatureGuard,
    ConversationAnalysisService, // NEW
    SmartDuplicateService,       // NEW
    JiraBatchService,            // NEW
    JiraSchedulerService,        // NEW
  ],
  exports: [
    JiraApiService,
    JiraTicketService,
    JiraTriggerService,
    JiraWebhookService,
    JiraBatchService, // NEW
  ],
})
export class JiraModule {}
```

---

## Testing Strategy

### Unit Tests
- `conversation-analysis.service.spec.ts` - Mock Gemini API responses
- `smart-duplicate.service.spec.ts` - Test matching logic
- `jira-batch.service.spec.ts` - Test batch processing flow

### Integration Tests
- Test với real Gemini API (use test API key)
- Test với real Jira API (use test project)
- Test scheduler với mock conversations

### Manual Testing
1. Prepare test conversations trong database
2. Trigger scheduler manually
3. Verify tickets created trong Jira
4. Check duplicate detection works

---

## Environment Variables

**File:** `.env` (Complete)

```bash
# Existing Jira Config
JIRA_DOMAIN=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@example.com
JIRA_API_TOKEN=your-api-token-here
JIRA_PROJECT_KEY=SUPPORT
JIRA_ISSUE_TYPE=Task

# Custom Fields
JIRA_CUSTOM_FIELD_TIME_RAISE=customfield_12129
JIRA_CUSTOM_FIELD_TIME_RESPONSE=customfield_12131
JIRA_CUSTOM_FIELD_TIME_COMPLETED=customfield_12130
JIRA_CUSTOM_FIELD_TEAM_PIC=customfield_12492
JIRA_CUSTOM_FIELD_CATEGORY=customfield_10998
JIRA_CUSTOM_FIELD_TICKET_TYPE=customfield_12360

# Default Values
JIRA_DEFAULT_TEAM_PIC_ID=13097
JIRA_DEFAULT_TICKET_TYPE_ID=12997

# Scheduler
JIRA_AUTO_CREATE_ENABLED=true
JIRA_AUTO_CREATE_INTERVAL=15  # minutes

# AI Analysis
GEMINI_API_KEY=your-gemini-api-key  # Already exists
```

---

## Dependencies

### New Dependencies
```json
{
  "@google/generative-ai": "^0.21.0",
  "@nestjs/schedule": "^4.0.0"
}
```

### Installation
```bash
cd apps/api
npm install @google/generative-ai @nestjs/schedule
```

---

## Success Criteria

- ✅ AI conversation analysis extracts issues correctly (>90% accuracy)
- ✅ Duplicate detection prevents duplicate tickets (>95% accuracy)
- ✅ Batch processing handles 100+ conversations per run
- ✅ Scheduler runs every 15 minutes without errors
- ✅ Custom fields mapped correctly trong Jira
- ✅ Time tracking (time_raise, time_response) accurate
- ✅ All unit tests passing (>80% coverage)
- ✅ Integration tests với real API passing

---

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|------------|
| Gemini API rate limits | Medium | Implement rate limiting, exponential backoff |
| AI parsing accuracy | Medium | Extensive testing, fallback to manual review |
| Scheduler performance | Low | Optimize queries, limit batch size |
| Custom fields mismatch | Medium | Configurable via env vars, validation |

---

## Next Steps

1. Review plan với team
2. Setup Gemini API credentials
3. Implement Phase 01 (AI Analysis Service)
4. Test với sample conversations
5. Implement remaining phases
6. Deploy to staging for testing
7. Monitor performance and accuracy
8. Adjust prompts based on results

---

## Related Files

- Base implementation: `apps/api/src/integrations/jira/`
- N8N workflow: `~/Downloads/LOG TICKET JIRA.json`
- Jira Integration Guide: `docs/integrations/jira-integration-guide.md`

---

**Estimated Total Effort:** 8 hours
**Implementation Priority:** After current Jira module stabilization

---

## Code Review Status (2026-05-18)

**Review report:** `plans/reports/260518-1044-code-review-ai-engine-scheduler-queue.md`
**Scope:** ConversationAnalyzerService + TicketSchedulerService + AiMessageProcessor + QueueModule

### Blocking Issues Found in Existing Implementation (Must Fix Before This Plan Proceeds)

| ID | Severity | File | Description |
|----|----------|------|-------------|
| C1 | CRITICAL | ticket-scheduler.service.ts:50 | `@Cron` decorator hardcoded - SCHEDULER_CRON env var never takes effect |
| C2 | CRITICAL | ticket-scheduler.service.ts:51 | No overlap lock - concurrent cron runs create duplicate Jira tickets |
| C3 | CRITICAL | conversation-analyzer.service.ts:84 | No timeout on LLM calls - one stall blocks entire scheduler batch |
| I1 | IMPORTANT | apps/api/.env.example | GROQ_API_KEY and LLM_PROVIDER missing - new devs get silent keyword fallback |
| I2 | IMPORTANT | ticket-scheduler.service.ts:215 | `conversationId` not passed to ticket DTO - JiraTicketService dedup is bypassed |
| I3 | IMPORTANT | ai-message.processor.ts:98 | `Date.now()` used as message ID - collision-prone under concurrency |
| I4 | IMPORTANT | bull-board.module.ts | Bull Board `/admin/queues` has no authentication wired up |
| I5 | IMPORTANT | ticket-scheduler.controller.ts:55 | `setEnabled` body has no DTO validation (`IsBoolean` missing) |

### Next Steps Before Implementing This Plan

1. Fix C1, C2, C3 (critical safety issues in current scheduler)
2. Fix I1 (add env var documentation)
3. Fix I2 (pass conversationId for proper dedup)
4. Implement Phase 01-05 of this plan after fixes above are verified
**Dependencies:** Existing Jira Integration Module (v1.0.0), Gemini API access
