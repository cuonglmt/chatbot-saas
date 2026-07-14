import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance, AxiosError } from 'axios';
import { JiraPriority } from './dto/jira-enums';
import {
  CreateJiraIssueParams,
  JiraIssueResponse,
  JiraTransition,
} from './interfaces/jira-api.interface';
import {
  validateCreateIssueParams,
  formatDescription,
  mapCustomFields,
  formatJiraDateTime,
  getUserFriendlyMessage,
} from './jira-field-mapper';

export { CreateJiraIssueParams, JiraIssueResponse, JiraTransition };

@Injectable()
export class JiraApiService {
  private readonly logger = new Logger(JiraApiService.name);
  private readonly httpClient: AxiosInstance;
  private readonly domain: string;
  private readonly email: string;
  private readonly apiToken: string;
  private readonly projectKey: string;
  private readonly defaultIssueType: string;
  /** Project keys whose Jira screens actually have the SLA datetime custom fields. */
  private readonly timeFieldProjects: Set<string>;

  private readonly customFieldConfig: {
    customFieldTimeRaise: string;
    customFieldTimeResponse: string;
    customFieldTimeCompleted: string;
    customFieldTeamPic: string;
    customFieldCategory: string;
    customFieldTicketType: string;
  };

  constructor(private configService: ConfigService) {
    this.domain = this.configService.get('JIRA_DOMAIN', '');
    this.email = this.configService.get('JIRA_EMAIL', '');
    this.apiToken = this.configService.get('JIRA_API_TOKEN', '');
    this.projectKey = this.configService.get('JIRA_PROJECT_KEY', '');
    this.defaultIssueType = this.configService.get('JIRA_ISSUE_TYPE', 'Task');
    this.customFieldConfig = {
      customFieldTimeRaise: this.configService.get(
        'JIRA_CUSTOM_FIELD_TIME_RAISE',
        'customfield_12129',
      ),
      customFieldTimeResponse: this.configService.get(
        'JIRA_CUSTOM_FIELD_TIME_RESPONSE',
        'customfield_12131',
      ),
      customFieldTimeCompleted: this.configService.get(
        'JIRA_CUSTOM_FIELD_TIME_COMPLETED',
        'customfield_12130',
      ),
      customFieldTeamPic: this.configService.get('JIRA_CUSTOM_FIELD_TEAM_PIC', 'customfield_12492'),
      customFieldCategory: this.configService.get(
        'JIRA_CUSTOM_FIELD_CATEGORY',
        'customfield_10998',
      ),
      customFieldTicketType: this.configService.get(
        'JIRA_CUSTOM_FIELD_TICKET_TYPE',
        'customfield_12360',
      ),
    };
    this.timeFieldProjects = new Set(
      (this.configService.get('JIRA_TIME_FIELD_PROJECTS', 'AM') as string)
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
    );

    if (!this.domain || !this.email || !this.apiToken || !this.projectKey) {
      this.logger.warn(
        'Jira API not configured. Set JIRA_DOMAIN, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEY',
      );
    }

    const auth = Buffer.from(`${this.email}:${this.apiToken}`).toString('base64');

    this.httpClient = axios.create({
      baseURL: `${this.domain}/rest/api/3`,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      timeout: 30000,
    });

    this.logger.log('Jira API client initialized successfully');
  }

  async createIssue(params: CreateJiraIssueParams): Promise<JiraIssueResponse> {
    validateCreateIssueParams(params);

    const {
      projectKey = this.projectKey,
      summary,
      description,
      issueType = this.defaultIssueType,
      priority = JiraPriority.MEDIUM,
      assigneeId,
      labels = [],
      customFields = {},
    } = params;

    try {
      this.logger.debug(`Creating Jira issue: ${summary.substring(0, 50)}...`);

      const mappedCustomFields = mapCustomFields(
        params,
        this.customFieldConfig,
        this.timeFieldProjects.has(projectKey.toUpperCase()),
      );

      const payload = {
        fields: {
          project: { key: projectKey },
          summary,
          description: formatDescription(description),
          issuetype: { name: issueType },
          priority: { name: priority },
          ...(assigneeId && { assignee: { accountId: assigneeId } }),
          ...(labels.length > 0 && { labels }),
          ...customFields,
          ...mappedCustomFields,
        },
      };

      const response = await this.httpClient.post<JiraIssueResponse>('/issue', payload);

      this.logger.log(`Jira issue created: ${response.data.key}`);
      return response.data;
    } catch (error) {
      this.handleApiError('Failed to create issue', error);
    }
  }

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
   * Fetch just the current status name + full changelog for a status reconciliation pass.
   * Errors propagate (the caller reconciles per-ticket and skips failures).
   */
  async getStatusWithChangelog(issueKey: string): Promise<{
    statusName: string | null;
    histories: Array<{ created: string; items: Array<{ field: string; toString: string | null }> }>;
  }> {
    const response = await this.httpClient.get(`/issue/${issueKey}`, {
      params: { fields: 'status', expand: 'changelog' },
    });
    return {
      statusName: response.data?.fields?.status?.name ?? null,
      histories: response.data?.changelog?.histories ?? [],
    };
  }

  async updateIssue(issueKey: string, updates: Partial<CreateJiraIssueParams>): Promise<void> {
    try {
      this.logger.debug(`Updating issue: ${issueKey}`);

      const fields: any = {};

      if (updates.summary) fields.summary = updates.summary;
      if (updates.description) fields.description = formatDescription(updates.description);
      if (updates.priority) fields.priority = { name: updates.priority };
      if (updates.assigneeId !== undefined) {
        fields.assignee = updates.assigneeId ? { accountId: updates.assigneeId } : null;
      }
      if (updates.labels) fields.labels = updates.labels;

      await this.httpClient.put(`/issue/${issueKey}`, {
        fields: { ...fields, ...updates.customFields },
      });

      this.logger.log(`Issue updated: ${issueKey}`);
    } catch (error) {
      this.handleApiError(`Failed to update issue ${issueKey}`, error);
    }
  }

  /**
   * Write the SLA-milestone datetime custom fields back to Jira. Used by the
   * webhook (ASM assign / completion) and the orchestrator (AI auto-reply) to
   * keep the issue's "Add date" fields in sync with our stamped milestones.
   * Only the fields provided are touched; empty patch is a no-op.
   */
  async updateTimeFields(
    issueKey: string,
    times: { timeRaised?: Date; timeResponse?: Date; timeCompleted?: Date },
  ): Promise<void> {
    // Skip projects whose screens don't have the datetime fields — a PUT would 400.
    const project = (issueKey.split('-')[0] || '').toUpperCase();
    if (!this.timeFieldProjects.has(project)) {
      this.logger.debug(`Skip time-field write-back for ${issueKey} (project ${project} has no SLA fields)`);
      return;
    }
    const customFields: Record<string, any> = {};
    if (times.timeRaised) {
      customFields[this.customFieldConfig.customFieldTimeRaise] = formatJiraDateTime(times.timeRaised);
    }
    if (times.timeResponse) {
      customFields[this.customFieldConfig.customFieldTimeResponse] = formatJiraDateTime(
        times.timeResponse,
      );
    }
    if (times.timeCompleted) {
      customFields[this.customFieldConfig.customFieldTimeCompleted] = formatJiraDateTime(
        times.timeCompleted,
      );
    }
    if (Object.keys(customFields).length === 0) return;
    await this.updateIssue(issueKey, { customFields });
  }

  /** The 3 SLA-milestone custom field ids, for the webhook's echo-loop guard. */
  get timeFieldIds(): string[] {
    return [
      this.customFieldConfig.customFieldTimeRaise,
      this.customFieldConfig.customFieldTimeResponse,
      this.customFieldConfig.customFieldTimeCompleted,
    ];
  }

  /** Jira native select custom-field ids mirrored to the ticket for display. */
  get classificationFieldIds(): { teamPic: string; category: string; ticketType: string } {
    return {
      teamPic: this.customFieldConfig.customFieldTeamPic,
      category: this.customFieldConfig.customFieldCategory,
      ticketType: this.customFieldConfig.customFieldTicketType,
    };
  }

  async searchIssues(jql: string, fields: string[] = []): Promise<JiraIssueResponse[]> {
    try {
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

  async addComment(issueKey: string, comment: string): Promise<void> {
    try {
      await this.httpClient.post(`/issue/${issueKey}/comment`, {
        body: formatDescription(comment),
      });
      this.logger.log(`Comment added to ${issueKey}`);
    } catch (error) {
      this.handleApiError(`Failed to add comment to ${issueKey}`, error);
    }
  }

  async getTransitions(issueKey: string): Promise<JiraTransition[]> {
    try {
      const response = await this.httpClient.get<{ transitions: JiraTransition[] }>(
        `/issue/${issueKey}/transitions`,
      );
      return response.data.transitions;
    } catch (error) {
      this.handleApiError(`Failed to get transitions for ${issueKey}`, error);
    }
  }

  async transitionIssue(issueKey: string, transitionId: string): Promise<void> {
    try {
      await this.httpClient.post(`/issue/${issueKey}/transitions`, {
        transition: { id: transitionId },
      });
      this.logger.log(`Issue transitioned: ${issueKey}`);
    } catch (error) {
      this.handleApiError(`Failed to transition ${issueKey}`, error);
    }
  }

  private handleApiError(message: string, error: any): never {
    const axiosError = error as AxiosError;

    if (axiosError.response) {
      const status = axiosError.response.status;
      const data = axiosError.response.data;

      this.logger.error(`${message} - Status: ${status}`, JSON.stringify(data));

      const userMessage = getUserFriendlyMessage(status, message);
      throw new Error(userMessage);
    }

    this.logger.error(`${message}:`, error.message);
    throw new Error(`${message}. Please check your Jira configuration and try again.`);
  }
}
