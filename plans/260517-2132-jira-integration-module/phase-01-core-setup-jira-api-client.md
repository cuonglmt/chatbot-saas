# Phase 01: Core Module Setup & Jira API Client

**Estimated Effort:** 2.5 hours
**Priority:** P1 (Blocking - Foundation)
**Status:** ✅ COMPLETED (2026-05-17)

---

## Context

Setup the foundational Jira integration module structure and implement a robust Jira REST API v3 client following the Chatwoot integration pattern.

**Reference Implementation:**
- `apps/api/src/integrations/chatwoot/chatwoot.module.ts`
- `apps/api/src/integrations/chatwoot/chatwoot-api.service.ts`

---

## Objectives

1. Create Jira module directory structure
2. Implement Jira API v3 client service
3. Configure environment variables
4. Register module in app.module.ts
5. Write unit tests for API client

---

## Implementation Steps

### Step 1: Create Directory Structure (15 min)

```bash
mkdir -p apps/api/src/integrations/jira/{controllers,dto,guards}
touch apps/api/src/integrations/jira/jira.module.ts
touch apps/api/src/integrations/jira/jira-api.service.ts
touch apps/api/src/integrations/jira/jira-ticket.service.ts
touch apps/api/src/integrations/jira/jira-trigger.service.ts
touch apps/api/src/integrations/jira/jira-webhook.service.ts
```

**Verify:**
```bash
tree apps/api/src/integrations/jira
```

---

### Step 2: Implement Jira API Service (1.5h)

**File:** `apps/api/src/integrations/jira/jira-api.service.ts`

**Requirements:**
- Use axios for HTTP client (same as Chatwoot)
- Basic Auth with email + API token
- TypeScript interfaces for Jira API responses
- Comprehensive error handling
- Logging for debugging

**Key Methods:**
```typescript
class JiraApiService {
  // Core CRUD
  async createIssue(params: CreateJiraIssueParams): Promise<JiraIssueResponse>
  async updateIssue(issueKey: string, updates: Partial<CreateJiraIssueParams>): Promise<void>
  async getIssue(issueKey: string): Promise<JiraIssueResponse>
  async searchIssues(jql: string): Promise<JiraIssueResponse[]>

  // Comments
  async addComment(issueKey: string, comment: string): Promise<void>

  // Transitions
  async getTransitions(issueKey: string): Promise<JiraTransition[]>
  async transitionIssue(issueKey: string, transitionId: string): Promise<void>
}
```

**Jira API v3 Endpoint Examples:**
```
POST   /rest/api/3/issue
GET    /rest/api/3/issue/{issueKey}
PUT    /rest/api/3/issue/{issueKey}
GET    /rest/api/3/search?jql=...
POST   /rest/api/3/issue/{issueKey}/comment
GET    /rest/api/3/issue/{issueKey}/transitions
POST   /rest/api/3/issue/{issueKey}/transitions
```

**Description Field Format (ADF - Atlassian Document Format):**
```typescript
{
  type: 'doc',
  version: 1,
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Your description here' }
      ]
    }
  ]
}
```

**Implementation Template:**

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance, AxiosError } from 'axios';

export interface CreateJiraIssueParams {
  projectKey: string;
  summary: string;
  description: string;
  issueType: string;
  priority: string;
  assigneeId?: string;
  labels?: string[];
  customFields?: Record<string, any>;
}

export interface JiraIssueResponse {
  id: string;
  key: string;
  self: string;
  fields: {
    summary: string;
    description: any;
    status: { name: string };
    assignee: { accountId: string; displayName: string } | null;
    priority: { name: string };
    created: string;
    updated: string;
  };
}

export interface JiraTransition {
  id: string;
  name: string;
  to: { id: string; name: string };
}

@Injectable()
export class JiraApiService {
  private readonly logger = new Logger(JiraApiService.name);
  private readonly httpClient: AxiosInstance;
  private readonly domain: string;
  private readonly email: string;
  private readonly apiToken: string;
  private readonly projectKey: string;
  private readonly defaultIssueType: string;

  constructor(private configService: ConfigService) {
    // Load config from environment
    this.domain = this.configService.get('JIRA_DOMAIN', '');
    this.email = this.configService.get('JIRA_EMAIL', '');
    this.apiToken = this.configService.get('JIRA_API_TOKEN', '');
    this.projectKey = this.configService.get('JIRA_PROJECT_KEY', '');
    this.defaultIssueType = this.configService.get('JIRA_ISSUE_TYPE', 'Task');

    // Validate configuration
    if (!this.domain || !this.email || !this.apiToken || !this.projectKey) {
      this.logger.warn('Jira API not configured. Set JIRA_DOMAIN, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEY');
    }

    // Create axios instance with Basic Auth
    const auth = Buffer.from(`${this.email}:${this.apiToken}`).toString('base64');

    this.httpClient = axios.create({
      baseURL: `${this.domain}/rest/api/3`,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      timeout: 30000, // 30s timeout
    });

    this.logger.log(`Jira API initialized: ${this.domain}, project: ${this.projectKey}`);
  }

  /**
   * Create Jira issue
   */
  async createIssue(params: CreateJiraIssueParams): Promise<JiraIssueResponse> {
    const {
      projectKey = this.projectKey,
      summary,
      description,
      issueType = this.defaultIssueType,
      priority = 'Medium',
      assigneeId,
      labels = [],
      customFields = {},
    } = params;

    try {
      this.logger.debug(`Creating Jira issue: ${summary}`);

      const payload = {
        fields: {
          project: { key: projectKey },
          summary,
          description: this.formatDescription(description),
          issuetype: { name: issueType },
          priority: { name: priority },
          ...(assigneeId && { assignee: { accountId: assigneeId } }),
          ...(labels.length > 0 && { labels }),
          ...customFields,
        },
      };

      const response = await this.httpClient.post<JiraIssueResponse>('/issue', payload);

      this.logger.log(`Jira issue created: ${response.data.key}`);
      return response.data;
    } catch (error) {
      this.handleApiError('Failed to create issue', error);
    }
  }

  /**
   * Get issue by key
   */
  async getIssue(issueKey: string): Promise<JiraIssueResponse> {
    try {
      this.logger.debug(`Fetching issue: ${issueKey}`);

      const response = await this.httpClient.get<JiraIssueResponse>(`/issue/${issueKey}`);

      return response.data;
    } catch (error) {
      this.handleApiError(`Failed to get issue ${issueKey}`, error);
    }
  }

  /**
   * Update issue
   */
  async updateIssue(issueKey: string, updates: Partial<CreateJiraIssueParams>): Promise<void> {
    try {
      this.logger.debug(`Updating issue: ${issueKey}`);

      const fields: any = {};

      if (updates.summary) fields.summary = updates.summary;
      if (updates.description) fields.description = this.formatDescription(updates.description);
      if (updates.priority) fields.priority = { name: updates.priority };
      if (updates.assigneeId !== undefined) {
        fields.assignee = updates.assigneeId ? { accountId: updates.assigneeId } : null;
      }
      if (updates.labels) fields.labels = updates.labels;

      await this.httpClient.put(`/issue/${issueKey}`, { fields: { ...fields, ...updates.customFields } });

      this.logger.log(`Issue updated: ${issueKey}`);
    } catch (error) {
      this.handleApiError(`Failed to update issue ${issueKey}`, error);
    }
  }

  /**
   * Search issues using JQL
   */
  async searchIssues(jql: string, fields: string[] = []): Promise<JiraIssueResponse[]> {
    try {
      this.logger.debug(`Searching issues: ${jql}`);

      const params = new URLSearchParams({
        jql,
        ...(fields.length > 0 && { fields: fields.join(',') }),
      });

      const response = await this.httpClient.get<{ issues: JiraIssueResponse[] }>(
        `/search?${params.toString()}`,
      );

      this.logger.log(`Found ${response.data.issues.length} issues`);
      return response.data.issues;
    } catch (error) {
      this.handleApiError('Failed to search issues', error);
    }
  }

  /**
   * Add comment to issue
   */
  async addComment(issueKey: string, comment: string): Promise<void> {
    try {
      this.logger.debug(`Adding comment to ${issueKey}`);

      await this.httpClient.post(`/issue/${issueKey}/comment`, {
        body: this.formatDescription(comment),
      });

      this.logger.log(`Comment added to ${issueKey}`);
    } catch (error) {
      this.handleApiError(`Failed to add comment to ${issueKey}`, error);
    }
  }

  /**
   * Get available transitions for issue
   */
  async getTransitions(issueKey: string): Promise<JiraTransition[]> {
    try {
      this.logger.debug(`Fetching transitions for ${issueKey}`);

      const response = await this.httpClient.get<{ transitions: JiraTransition[] }>(
        `/issue/${issueKey}/transitions`,
      );

      return response.data.transitions;
    } catch (error) {
      this.handleApiError(`Failed to get transitions for ${issueKey}`, error);
    }
  }

  /**
   * Transition issue to new status
   */
  async transitionIssue(issueKey: string, transitionId: string): Promise<void> {
    try {
      this.logger.debug(`Transitioning ${issueKey} to ${transitionId}`);

      await this.httpClient.post(`/issue/${issueKey}/transitions`, {
        transition: { id: transitionId },
      });

      this.logger.log(`Issue transitioned: ${issueKey}`);
    } catch (error) {
      this.handleApiError(`Failed to transition ${issueKey}`, error);
    }
  }

  /**
   * Format description to Atlassian Document Format (ADF)
   */
  private formatDescription(text: string): any {
    return {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text,
            },
          ],
        },
      ],
    };
  }

  /**
   * Handle API errors with proper logging
   */
  private handleApiError(message: string, error: any): never {
    const axiosError = error as AxiosError;

    if (axiosError.response) {
      const status = axiosError.response.status;
      const data = axiosError.response.data;

      this.logger.error(`${message} - Status: ${status}`, JSON.stringify(data));

      throw new Error(`${message}: ${JSON.stringify(data)}`);
    }

    this.logger.error(`${message}:`, error.message);
    throw new Error(`${message}: ${error.message}`);
  }
}
```

---

### Step 3: Create Module Definition (30 min)

**File:** `apps/api/src/integrations/jira/jira.module.ts`

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JiraApiService } from './jira-api.service';
import { JiraTicketService } from './jira-ticket.service';
import { JiraTriggerService } from './jira-trigger.service';
import { JiraWebhookService } from './jira-webhook.service';

@Module({
  imports: [ConfigModule],
  controllers: [
    // Will add in Phase 03
  ],
  providers: [
    JiraApiService,
    JiraTicketService,
    JiraTriggerService,
    JiraWebhookService,
  ],
  exports: [
    JiraApiService,
    JiraTicketService,
    JiraTriggerService,
  ],
})
export class JiraModule {}
```

---

### Step 4: Register in App Module (5 min)

**File:** `apps/api/src/app.module.ts`

Add to imports array:

```typescript
import { JiraModule } from './integrations/jira/jira.module';

@Module({
  imports: [
    // ... existing imports
    ChatwootModule,
    JiraModule, // Add here
    // ...
  ],
})
export class AppModule {}
```

---

### Step 5: Environment Configuration (10 min)

**File:** `apps/api/.env.example`

Add Jira configuration section:

```bash
# Jira Integration
JIRA_DOMAIN=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-jira-api-token
JIRA_PROJECT_KEY=PROJ
JIRA_ISSUE_TYPE=Task
JIRA_DEFAULT_PRIORITY=Medium
```

**File:** `apps/api/.env` (local only - do NOT commit)

Copy from `.env.example` and fill in real credentials for testing.

---

### Step 6: Write Unit Tests (30 min)

**File:** `apps/api/src/integrations/jira/jira-api.service.spec.ts`

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JiraApiService } from './jira-api.service';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('JiraApiService', () => {
  let service: JiraApiService;
  let configService: ConfigService;

  const mockConfig = {
    JIRA_DOMAIN: 'https://test.atlassian.net',
    JIRA_EMAIL: 'test@example.com',
    JIRA_API_TOKEN: 'test-token',
    JIRA_PROJECT_KEY: 'TEST',
    JIRA_ISSUE_TYPE: 'Task',
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JiraApiService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: string) => mockConfig[key] || defaultValue),
          },
        },
      ],
    }).compile();

    service = module.get<JiraApiService>(JiraApiService);
    configService = module.get<ConfigService>(ConfigService);

    // Mock axios.create
    mockedAxios.create.mockReturnValue({
      post: jest.fn(),
      get: jest.fn(),
      put: jest.fn(),
    } as any);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createIssue', () => {
    it('should create Jira issue successfully', async () => {
      const mockResponse = {
        data: {
          id: '10001',
          key: 'TEST-123',
          self: 'https://test.atlassian.net/rest/api/3/issue/10001',
        },
      };

      (service['httpClient'].post as jest.Mock).mockResolvedValue(mockResponse);

      const result = await service.createIssue({
        projectKey: 'TEST',
        summary: 'Test issue',
        description: 'Test description',
        issueType: 'Task',
        priority: 'Medium',
      });

      expect(result).toEqual(mockResponse.data);
      expect(service['httpClient'].post).toHaveBeenCalledWith('/issue', expect.any(Object));
    });

    it('should handle API errors', async () => {
      (service['httpClient'].post as jest.Mock).mockRejectedValue({
        response: {
          status: 400,
          data: { errors: { summary: 'Summary is required' } },
        },
      });

      await expect(
        service.createIssue({
          projectKey: 'TEST',
          summary: '',
          description: 'Test',
          issueType: 'Task',
          priority: 'Medium',
        }),
      ).rejects.toThrow();
    });
  });

  describe('getIssue', () => {
    it('should fetch issue by key', async () => {
      const mockIssue = {
        data: {
          id: '10001',
          key: 'TEST-123',
          fields: { summary: 'Test issue' },
        },
      };

      (service['httpClient'].get as jest.Mock).mockResolvedValue(mockIssue);

      const result = await service.getIssue('TEST-123');

      expect(result).toEqual(mockIssue.data);
      expect(service['httpClient'].get).toHaveBeenCalledWith('/issue/TEST-123');
    });
  });
});
```

---

## Todo Checklist

- [x] Create directory structure
- [x] Implement `JiraApiService` with all methods
- [x] Create `jira.module.ts` with providers
- [x] Register `JiraModule` in `app.module.ts`
- [x] Add environment variables to `.env.example`
- [x] Configure local `.env` for testing
- [x] Write unit tests for `JiraApiService`
- [x] Run tests: `npm test jira-api.service.spec` (11/11 PASS)
- [x] Verify TypeScript compilation: `npm run build` (PASS)
- [x] Test with real Jira API using `scripts/test-jira-integration.ts`

---

## Validation Steps

### 1. Compilation Check
```bash
cd apps/api
npm run build
```
Expected: No TypeScript errors

### 2. Unit Tests
```bash
npm test jira-api.service.spec
```
Expected: All tests passing

### 3. Manual API Test
```bash
npx ts-node scripts/test-jira-integration.ts
```
Expected: Ticket created in Jira, console shows ticket key

---

## Success Criteria

- ✅ `JiraApiService` compiles without errors
- ✅ All unit tests passing (>80% coverage)
- ✅ Module registered in `app.module.ts`
- ✅ Environment variables documented
- ✅ Manual test script creates real ticket
- ✅ Logger outputs show API calls
- ✅ Error handling works for invalid credentials
- ✅ Follows Chatwoot integration patterns

---

## Related Files

**Created:**
- `apps/api/src/integrations/jira/jira-api.service.ts`
- `apps/api/src/integrations/jira/jira.module.ts`
- `apps/api/src/integrations/jira/jira-api.service.spec.ts`

**Modified:**
- `apps/api/src/app.module.ts` (add JiraModule import)
- `apps/api/.env.example` (add Jira config section)

**Reference:**
- `apps/api/src/integrations/chatwoot/chatwoot-api.service.ts`
- `scripts/test-jira-integration.ts`

---

## Code Review

**Report:** [Code Review Phase 01](/Users/thuclesy/chatbot-saas/plans/260517-2132-jira-integration-module/reports/code-review-phase-01.md)
**Grade:** A- (85/100)
**Status:** ✅ APPROVED for merge

**Key Findings:**
- All success criteria met
- 11/11 unit tests passing
- TypeScript compilation clean
- High code quality following NestJS patterns

**Action Items for Phase 02:**
- Add multi-tenancy support (organizationId filtering)
- Add input validation with DTOs
- Sanitize error messages (security)
- Add rate limiting for Jira API calls
- Improve TypeScript typing (replace `any`)

---

## Next Phase

[Phase 02: Service Layer - CRUD Operations](phase-02-service-layer-crud.md)
