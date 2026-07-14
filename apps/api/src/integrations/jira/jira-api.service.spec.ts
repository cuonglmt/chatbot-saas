import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JiraApiService } from './jira-api.service';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('JiraApiService', () => {
  let service: JiraApiService;
  let configService: ConfigService;

  const mockConfig: Record<string, string> = {
    JIRA_DOMAIN: 'https://test.atlassian.net',
    JIRA_EMAIL: 'test@example.com',
    JIRA_API_TOKEN: 'test-token',
    JIRA_PROJECT_KEY: 'TEST',
    JIRA_ISSUE_TYPE: 'Task',
  };

  beforeEach(async () => {
    const mockConfigService = {
      get: jest.fn((key: string, defaultValue?: string) => {
        return mockConfig[key] || defaultValue;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JiraApiService,
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<JiraApiService>(JiraApiService);
    configService = module.get<ConfigService>(ConfigService);

    // Reset mocks
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createIssue', () => {
    it('should create a Jira issue successfully', async () => {
      const mockResponse = {
        data: {
          id: '10001',
          key: 'TEST-123',
          self: 'https://test.atlassian.net/rest/api/3/issue/10001',
          fields: {
            summary: 'Test Issue',
            description: { type: 'doc', version: 1, content: [] },
            status: { name: 'To Do' },
            assignee: null,
            priority: { name: 'Medium' },
            created: '2024-01-01T00:00:00.000Z',
            updated: '2024-01-01T00:00:00.000Z',
          },
        },
      };

      const mockHttpClient = {
        post: jest.fn().mockResolvedValue(mockResponse),
        get: jest.fn(),
        put: jest.fn(),
      };

      (service as any).httpClient = mockHttpClient;

      const result = await service.createIssue({
        projectKey: 'TEST',
        summary: 'Test Issue',
        description: 'Test description',
        issueType: 'Task',
        priority: 'Medium',
      });

      expect(result).toEqual(mockResponse.data);
      expect(mockHttpClient.post).toHaveBeenCalledWith(
        '/issue',
        expect.objectContaining({
          fields: expect.objectContaining({
            project: { key: 'TEST' },
            summary: 'Test Issue',
            issuetype: { name: 'Task' },
            priority: { name: 'Medium' },
          }),
        }),
      );
    });

    it('should include assignee when provided', async () => {
      const mockResponse = {
        data: {
          id: '10001',
          key: 'TEST-123',
          self: 'https://test.atlassian.net/rest/api/3/issue/10001',
          fields: {} as any,
        },
      };

      const mockHttpClient = {
        post: jest.fn().mockResolvedValue(mockResponse),
      };

      (service as any).httpClient = mockHttpClient;

      await service.createIssue({
        projectKey: 'TEST',
        summary: 'Test',
        description: 'Test',
        issueType: 'Task',
        priority: 'High',
        assigneeId: 'user-123',
      });

      expect(mockHttpClient.post).toHaveBeenCalledWith(
        '/issue',
        expect.objectContaining({
          fields: expect.objectContaining({
            assignee: { accountId: 'user-123' },
          }),
        }),
      );
    });

    it('should include labels when provided', async () => {
      const mockResponse = {
        data: {
          id: '10001',
          key: 'TEST-123',
          self: 'https://test.atlassian.net/rest/api/3/issue/10001',
          fields: {} as any,
        },
      };

      const mockHttpClient = {
        post: jest.fn().mockResolvedValue(mockResponse),
      };

      (service as any).httpClient = mockHttpClient;

      await service.createIssue({
        projectKey: 'TEST',
        summary: 'Test',
        description: 'Test',
        issueType: 'Task',
        priority: 'Medium',
        labels: ['urgent', 'customer-support'],
      });

      expect(mockHttpClient.post).toHaveBeenCalledWith(
        '/issue',
        expect.objectContaining({
          fields: expect.objectContaining({
            labels: ['urgent', 'customer-support'],
          }),
        }),
      );
    });

    it('should handle API errors', async () => {
      const mockError = {
        response: {
          status: 400,
          data: { errorMessages: ['Project does not exist'] },
        },
      };

      const mockHttpClient = {
        post: jest.fn().mockRejectedValue(mockError),
      };

      (service as any).httpClient = mockHttpClient;

      await expect(
        service.createIssue({
          projectKey: 'INVALID',
          summary: 'Test',
          description: 'Test',
          issueType: 'Task',
          priority: 'Medium',
        }),
      ).rejects.toThrow();
    });
  });

  describe('getIssue', () => {
    it('should fetch issue by key', async () => {
      const mockResponse = {
        data: {
          id: '10001',
          key: 'TEST-123',
          self: 'https://test.atlassian.net/rest/api/3/issue/10001',
          fields: {
            summary: 'Test Issue',
            description: { type: 'doc', version: 1, content: [] },
            status: { name: 'In Progress' },
            assignee: null,
            priority: { name: 'High' },
            created: '2024-01-01T00:00:00.000Z',
            updated: '2024-01-01T00:00:00.000Z',
          },
        },
      };

      const mockHttpClient = {
        get: jest.fn().mockResolvedValue(mockResponse),
      };

      (service as any).httpClient = mockHttpClient;

      const result = await service.getIssue('TEST-123');

      expect(result).toEqual(mockResponse.data);
      expect(mockHttpClient.get).toHaveBeenCalledWith('/issue/TEST-123');
    });
  });

  describe('updateIssue', () => {
    it('should update issue fields', async () => {
      const mockHttpClient = {
        put: jest.fn().mockResolvedValue({}),
      };

      (service as any).httpClient = mockHttpClient;

      await service.updateIssue('TEST-123', {
        summary: 'Updated summary',
        priority: 'High',
      });

      expect(mockHttpClient.put).toHaveBeenCalledWith(
        '/issue/TEST-123',
        expect.objectContaining({
          fields: expect.objectContaining({
            summary: 'Updated summary',
            priority: { name: 'High' },
          }),
        }),
      );
    });
  });

  describe('searchIssues', () => {
    it('should search issues with JQL', async () => {
      const mockResponse = {
        data: {
          issues: [
            {
              id: '10001',
              key: 'TEST-123',
              self: 'https://test.atlassian.net/rest/api/3/issue/10001',
              fields: {} as any,
            },
          ],
        },
      };

      const mockHttpClient = {
        get: jest.fn().mockResolvedValue(mockResponse),
      };

      (service as any).httpClient = mockHttpClient;

      const result = await service.searchIssues('project = TEST');

      expect(result).toEqual(mockResponse.data.issues);
      expect(mockHttpClient.get).toHaveBeenCalledWith(
        expect.stringContaining('/search?jql=project+%3D+TEST'),
      );
    });
  });

  describe('addComment', () => {
    it('should add comment to issue', async () => {
      const mockHttpClient = {
        post: jest.fn().mockResolvedValue({}),
      };

      (service as any).httpClient = mockHttpClient;

      await service.addComment('TEST-123', 'This is a comment');

      expect(mockHttpClient.post).toHaveBeenCalledWith(
        '/issue/TEST-123/comment',
        expect.objectContaining({
          body: expect.objectContaining({
            type: 'doc',
            version: 1,
          }),
        }),
      );
    });
  });

  describe('transitionIssue', () => {
    it('should transition issue to new status', async () => {
      const mockHttpClient = {
        post: jest.fn().mockResolvedValue({}),
      };

      (service as any).httpClient = mockHttpClient;

      await service.transitionIssue('TEST-123', '31');

      expect(mockHttpClient.post).toHaveBeenCalledWith('/issue/TEST-123/transitions', {
        transition: { id: '31' },
      });
    });
  });

  describe('getTransitions', () => {
    it('should fetch available transitions', async () => {
      const mockResponse = {
        data: {
          transitions: [
            { id: '21', name: 'In Progress', to: { id: '3', name: 'In Progress' } },
            { id: '31', name: 'Done', to: { id: '4', name: 'Done' } },
          ],
        },
      };

      const mockHttpClient = {
        get: jest.fn().mockResolvedValue(mockResponse),
      };

      (service as any).httpClient = mockHttpClient;

      const result = await service.getTransitions('TEST-123');

      expect(result).toEqual(mockResponse.data.transitions);
      expect(mockHttpClient.get).toHaveBeenCalledWith('/issue/TEST-123/transitions');
    });
  });
});
