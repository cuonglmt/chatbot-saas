import { Test, TestingModule } from '@nestjs/testing';
import { JiraTicketService } from './jira-ticket.service';
import { JiraTicketQueryService } from './jira-ticket-query.service';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { JiraApiService } from './jira-api.service';
import { TicketNotifierService } from './ticket-notifier.service';
import { SlaRiskService } from '../../modules/sla-risk/sla-risk.service';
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
        JiraTicketQueryService,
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
        {
          provide: TicketNotifierService,
          useValue: {
            notifyCreated: jest.fn(),
          },
        },
        {
          provide: SlaRiskService,
          useValue: {
            loadPolicy: jest.fn().mockResolvedValue({}),
            computeFrtDeadline: jest.fn().mockReturnValue(new Date('2026-07-01T13:00:00Z')),
          },
        },
      ],
    }).compile();

    service = module.get<JiraTicketService>(JiraTicketService);
    prisma = module.get(PrismaService) as jest.Mocked<PrismaService>;
    jiraApi = module.get(JiraApiService) as jest.Mocked<JiraApiService>;
    auditLog = module.get(AuditLogService) as jest.Mocked<AuditLogService>;

    jest.clearAllMocks();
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
        fields: {} as any,
      };

      const mockTicket = {
        id: mockTicketId,
        organizationId: mockOrgId,
        conversationId: createDto.conversationId,
        jiraIssueKey: mockJiraIssue.key,
        jiraIssueId: mockJiraIssue.id,
        customerName: createDto.customerName,
        customerIdJira: createDto.customerIdJira,
        summary: createDto.summary,
        description: createDto.description,
        priority: createDto.priority,
        issueType: 'Task',
        status: 'open',
        picIdJira: createDto.picIdJira,
        assigneeId: null,
        timeRaised: new Date(),
        timeResponse: null,
        timeCompleted: null,
        isDuplicate: false,
        duplicateOf: null,
        metadata: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(null);
      (jiraApi.createIssue as jest.Mock).mockResolvedValue(mockJiraIssue);
      (prisma.jiraTicket.create as jest.Mock).mockResolvedValue(mockTicket);

      const result = await service.create(mockOrgId, createDto, mockUserId);

      expect(result).toEqual(mockTicket);
      expect(jiraApi.createIssue).toHaveBeenCalledWith(
        expect.objectContaining({
          summary: createDto.summary,
          description: createDto.description,
          priority: createDto.priority,
        }),
      );
      expect(prisma.jiraTicket.create).toHaveBeenCalled();
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'JIRA_TICKET_CREATED',
          entityId: mockTicket.id,
        }),
      );
    });

    it('should throw ConflictException for duplicate conversation', async () => {
      const existingTicket = {
        id: 'existing-1',
        jiraIssueKey: 'TEST-100',
        organizationId: mockOrgId,
      } as any;

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(existingTicket);

      await expect(service.create(mockOrgId, createDto, mockUserId)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('list', () => {
    it('should return paginated tickets', async () => {
      const mockTickets = [
        {
          id: '1',
          summary: 'Ticket 1',
          organizationId: mockOrgId,
          conversation: { id: 'conv-1', status: 'open' },
          assignee: { id: 'user-1', fullName: 'User One', email: 'user1@test.com' },
        },
        {
          id: '2',
          summary: 'Ticket 2',
          organizationId: mockOrgId,
          conversation: null,
          assignee: null,
        },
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

    it('should apply filters correctly', async () => {
      (prisma.jiraTicket.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.jiraTicket.count as jest.Mock).mockResolvedValue(0);

      await service.list(mockOrgId, {
        status: 'open',
        conversationId: 'conv-123',
        customerName: 'John',
      });

      expect(prisma.jiraTicket.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: mockOrgId,
            // legacy "open" is normalized onto the canonical slug before querying
            status: 'to_do',
            conversationId: 'conv-123',
            customerName: { contains: 'John', mode: 'insensitive' },
          }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('should return ticket when found', async () => {
      const mockTicket = {
        id: mockTicketId,
        summary: 'Test',
        organizationId: mockOrgId,
        conversation: null,
        assignee: null,
      };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(mockTicket);

      const result = await service.findOne(mockOrgId, mockTicketId);

      expect(result).toEqual(mockTicket);
      expect(prisma.jiraTicket.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: mockTicketId, organizationId: mockOrgId },
        }),
      );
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
        status: 'open',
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

      expect(jiraApi.updateIssue).toHaveBeenCalledWith('TEST-123', expect.any(Object));
      expect(jiraApi.transitionIssue).toHaveBeenCalledWith('TEST-123', '31');
      expect(prisma.jiraTicket.update).toHaveBeenCalled();
      expect(auditLog.log).toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('should delete ticket from DB', async () => {
      const mockTicket = {
        id: mockTicketId,
        jiraIssueKey: 'TEST-123',
        organizationId: mockOrgId,
      };

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(mockTicket);
      (prisma.jiraTicket.delete as jest.Mock).mockResolvedValue(mockTicket);

      await service.delete(mockOrgId, mockTicketId, mockUserId);

      expect(prisma.jiraTicket.delete).toHaveBeenCalledWith({
        where: { id: mockTicketId, organizationId: mockOrgId },
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'JIRA_TICKET_DELETED',
        }),
      );
    });
  });

  describe('checkDuplicate', () => {
    it('should return existing ticket for conversation', async () => {
      const existingTicket = {
        id: 'existing-1',
        conversationId: 'conv-123',
        isDuplicate: false,
      } as any;

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(existingTicket);

      const result = await service.checkDuplicate(mockOrgId, 'conv-123');

      expect(result).toEqual(existingTicket);
    });

    it('should return null when no duplicate found', async () => {
      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(null);

      const result = await service.checkDuplicate(mockOrgId, 'conv-123');

      expect(result).toBeNull();
    });
  });

  describe('syncFromJira', () => {
    it('should sync ticket data from Jira', async () => {
      const mockTicket = {
        id: mockTicketId,
        jiraIssueKey: 'TEST-123',
        organizationId: mockOrgId,
      };

      const mockJiraIssue = {
        id: '10001',
        key: 'TEST-123',
        fields: {
          status: { name: 'In Progress' },
          assignee: { accountId: 'jira-user-1' },
        },
      } as any;

      (prisma.jiraTicket.findFirst as jest.Mock).mockResolvedValue(mockTicket);
      (jiraApi.getIssue as jest.Mock).mockResolvedValue(mockJiraIssue);
      (prisma.jiraTicket.update as jest.Mock).mockResolvedValue({
        ...mockTicket,
        status: 'in progress',
      });

      const result = await service.syncFromJira(mockOrgId, mockTicketId);

      expect(jiraApi.getIssue).toHaveBeenCalledWith('TEST-123');
      expect(prisma.jiraTicket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            // Jira's "In Progress" is folded onto the canonical slug
            status: 'in_progress',
          }),
        }),
      );
    });
  });

  describe('getStats', () => {
    it('should return ticket statistics', async () => {
      (prisma.jiraTicket.count as jest.Mock)
        .mockResolvedValueOnce(50) // total
        .mockResolvedValueOnce(10) // open
        .mockResolvedValueOnce(20) // in progress
        .mockResolvedValueOnce(20); // completed

      const result = await service.getStats(mockOrgId);

      expect(result).toEqual({
        total: 50,
        open: 10,
        inProgress: 20,
        completed: 20,
      });
    });
  });
});
