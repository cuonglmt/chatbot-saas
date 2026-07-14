# Phase 03: REST API Controllers & DTOs

**Estimated Effort:** 2.5 hours
**Priority:** P1 (API Interface)
**Status:** Pending
**Dependencies:** Phase 02 complete

---

## Context

Expose Jira ticket operations via REST API endpoints with proper authentication, authorization, validation, and Swagger documentation. Follow NestJS best practices and existing controller patterns.

**Reference Implementation:**
- `apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`
- `apps/api/src/modules/departments/departments.controller.ts`

---

## Objectives

1. Create DTOs with validation decorators
2. Implement JiraTicketController with CRUD endpoints
3. Add authentication guards (JWT + Organization)
4. Configure Swagger API documentation
5. Write integration tests (e2e)

---

## Implementation Steps

### Step 1: Create DTOs (45 min)

**File:** `apps/api/src/integrations/jira/dto/create-jira-ticket.dto.ts`

```typescript
import { IsString, IsOptional, IsNotEmpty, IsArray, IsObject } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateJiraTicketDto {
  @ApiPropertyOptional({ description: 'Conversation ID that triggered this ticket' })
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiProperty({ description: 'Customer name', example: 'John Doe' })
  @IsNotEmpty()
  @IsString()
  customerName: string;

  @ApiProperty({ description: 'Customer Jira account ID', example: 'jira-user-123' })
  @IsNotEmpty()
  @IsString()
  customerIdJira: string;

  @ApiProperty({ description: 'Ticket summary/title', example: 'Customer inquiry about pricing' })
  @IsNotEmpty()
  @IsString()
  summary: string;

  @ApiPropertyOptional({ description: 'Detailed description', example: 'Customer asked about enterprise pricing...' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ description: 'Priority level', example: 'Medium', enum: ['Highest', 'High', 'Medium', 'Low', 'Lowest'] })
  @IsNotEmpty()
  @IsString()
  priority: string;

  @ApiPropertyOptional({ description: 'Jira issue type', example: 'Task' })
  @IsOptional()
  @IsString()
  issueType?: string;

  @ApiProperty({ description: 'PIC (Person In Charge) Jira account ID', example: 'jira-agent-456' })
  @IsNotEmpty()
  @IsString()
  picIdJira: string;

  @ApiPropertyOptional({ description: 'Assignee user ID (internal DB)' })
  @IsOptional()
  @IsString()
  assigneeId?: string;

  @ApiPropertyOptional({ description: 'Jira labels', example: ['chatbot', 'support', 'urgent'] })
  @IsOptional()
  @IsArray()
  labels?: string[];

  @ApiPropertyOptional({ description: 'Additional metadata (JSON)' })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}
```

**File:** `apps/api/src/integrations/jira/dto/update-jira-ticket.dto.ts`

```typescript
import { IsString, IsOptional, IsDateString, IsObject } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateJiraTicketDto {
  @ApiPropertyOptional({ description: 'Updated summary' })
  @IsOptional()
  @IsString()
  summary?: string;

  @ApiPropertyOptional({ description: 'Updated description' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Updated priority', enum: ['Highest', 'High', 'Medium', 'Low', 'Lowest'] })
  @IsOptional()
  @IsString()
  priority?: string;

  @ApiPropertyOptional({ description: 'Updated status', example: 'in progress' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ description: 'Updated assignee ID' })
  @IsOptional()
  @IsString()
  assigneeId?: string;

  @ApiPropertyOptional({ description: 'Updated PIC Jira ID' })
  @IsOptional()
  @IsString()
  picIdJira?: string;

  @ApiPropertyOptional({ description: 'Time of first response', example: '2026-05-17T10:30:00Z' })
  @IsOptional()
  @IsDateString()
  timeResponse?: string;

  @ApiPropertyOptional({ description: 'Time of completion', example: '2026-05-17T15:00:00Z' })
  @IsOptional()
  @IsDateString()
  timeCompleted?: string;

  @ApiPropertyOptional({ description: 'Additional metadata' })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}
```

**File:** `apps/api/src/integrations/jira/dto/list-jira-tickets.dto.ts`

```typescript
import { IsOptional, IsString, IsInt, Min, Max, IsIn } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ListJiraTicketsDto {
  @ApiPropertyOptional({ description: 'Page number', default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ description: 'Items per page', default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Filter by status', example: 'open' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ description: 'Filter by conversation ID' })
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiPropertyOptional({ description: 'Filter by customer name (partial match)' })
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional({ description: 'Sort field', enum: ['timeRaised', 'timeResponse', 'timeCompleted', 'createdAt'], default: 'timeRaised' })
  @IsOptional()
  @IsIn(['timeRaised', 'timeResponse', 'timeCompleted', 'createdAt'])
  sortBy?: 'timeRaised' | 'timeResponse' | 'timeCompleted' | 'createdAt' = 'timeRaised';

  @ApiPropertyOptional({ description: 'Sort order', enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'desc';
}
```

**File:** `apps/api/src/integrations/jira/dto/index.ts`

```typescript
export * from './create-jira-ticket.dto';
export * from './update-jira-ticket.dto';
export * from './list-jira-tickets.dto';
```

---

### Step 2: Implement JiraTicketController (1h)

**File:** `apps/api/src/integrations/jira/controllers/jira-ticket.controller.ts`

```typescript
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Logger,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
} from '@nestjs/swagger';
import { JiraTicketService } from '../jira-ticket.service';
import {
  CreateJiraTicketDto,
  UpdateJiraTicketDto,
  ListJiraTicketsDto,
} from '../dto';
import { JwtAuthGuard } from '../../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../modules/auth/guards/roles.guard';
import { Roles } from '../../../modules/auth/decorators/roles.decorator';
import { CurrentUser } from '../../../modules/auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../../common/decorators/tenant.decorator';
import { UserPayload } from '../../../modules/users/interfaces/user.interface';

@ApiTags('Jira Tickets')
@ApiBearerAuth()
@Controller('jira/tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class JiraTicketController {
  private readonly logger = new Logger(JiraTicketController.name);

  constructor(private readonly jiraTicketService: JiraTicketService) {}

  @Post()
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Create Jira ticket' })
  @ApiResponse({ status: 201, description: 'Ticket created successfully' })
  @ApiResponse({ status: 400, description: 'Invalid input' })
  @ApiResponse({ status: 409, description: 'Duplicate ticket for conversation' })
  async create(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Body() createDto: CreateJiraTicketDto,
  ) {
    this.logger.debug(`Creating Jira ticket for org ${orgId}: ${createDto.summary}`);

    const ticket = await this.jiraTicketService.create(orgId, createDto, user.userId);

    return {
      success: true,
      data: ticket,
    };
  }

  @Get()
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'List Jira tickets' })
  @ApiResponse({ status: 200, description: 'Tickets retrieved successfully' })
  async list(
    @CurrentOrganization() orgId: string,
    @Query() filters: ListJiraTicketsDto,
  ) {
    this.logger.debug(`Listing Jira tickets for org ${orgId}`);

    const result = await this.jiraTicketService.list(orgId, filters);

    return {
      success: true,
      ...result,
    };
  }

  @Get('stats')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Get ticket statistics' })
  @ApiResponse({ status: 200, description: 'Statistics retrieved' })
  async getStats(@CurrentOrganization() orgId: string) {
    const stats = await this.jiraTicketService.getStats(orgId);

    return {
      success: true,
      data: stats,
    };
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Get ticket by ID' })
  @ApiParam({ name: 'id', description: 'Ticket UUID' })
  @ApiResponse({ status: 200, description: 'Ticket retrieved' })
  @ApiResponse({ status: 404, description: 'Ticket not found' })
  async findOne(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
  ) {
    const ticket = await this.jiraTicketService.findOne(orgId, id);

    return {
      success: true,
      data: ticket,
    };
  }

  @Patch(':id')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Update Jira ticket' })
  @ApiParam({ name: 'id', description: 'Ticket UUID' })
  @ApiResponse({ status: 200, description: 'Ticket updated' })
  @ApiResponse({ status: 404, description: 'Ticket not found' })
  async update(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body() updateDto: UpdateJiraTicketDto,
  ) {
    this.logger.debug(`Updating Jira ticket ${id}`);

    const ticket = await this.jiraTicketService.update(orgId, id, updateDto, user.userId);

    return {
      success: true,
      data: ticket,
    };
  }

  @Patch(':id/sync')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Sync ticket from Jira' })
  @ApiParam({ name: 'id', description: 'Ticket UUID' })
  @ApiResponse({ status: 200, description: 'Ticket synced from Jira' })
  async sync(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
  ) {
    this.logger.debug(`Syncing ticket ${id} from Jira`);

    const ticket = await this.jiraTicketService.syncFromJira(orgId, id);

    return {
      success: true,
      data: ticket,
      message: 'Ticket synced from Jira',
    };
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete ticket (admin only)' })
  @ApiParam({ name: 'id', description: 'Ticket UUID' })
  @ApiResponse({ status: 204, description: 'Ticket deleted' })
  @ApiResponse({ status: 404, description: 'Ticket not found' })
  async delete(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    await this.jiraTicketService.delete(orgId, id, user.userId);
  }
}
```

---

### Step 3: Register Controller in Module (5 min)

**File:** `apps/api/src/integrations/jira/jira.module.ts`

Update to include controller:

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JiraApiService } from './jira-api.service';
import { JiraTicketService } from './jira-ticket.service';
import { JiraTriggerService } from './jira-trigger.service';
import { JiraWebhookService } from './jira-webhook.service';
import { JiraTicketController } from './controllers/jira-ticket.controller';

@Module({
  imports: [ConfigModule],
  controllers: [JiraTicketController], // Add controller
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

### Step 4: Write E2E Tests (45 min)

**File:** `apps/api/test/jira-ticket.e2e-spec.ts`

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/services/prisma.service';

describe('JiraTicketController (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authToken: string;
  let orgId: string;
  let userId: string;
  let ticketId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();

    prisma = app.get(PrismaService);

    // Setup test organization and user
    const org = await prisma.organization.create({
      data: { name: 'Test Org', domain: 'test.com' },
    });
    orgId = org.id;

    const user = await prisma.user.create({
      data: {
        email: 'test@test.com',
        firstName: 'Test',
        lastName: 'User',
        passwordHash: 'hash',
        role: 'admin',
        organizationId: orgId,
      },
    });
    userId = user.id;

    // Get auth token
    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'test@test.com', password: 'password' });

    authToken = loginResponse.body.accessToken;
  });

  afterAll(async () => {
    // Cleanup
    await prisma.jiraTicket.deleteMany({ where: { organizationId: orgId } });
    await prisma.user.deleteMany({ where: { organizationId: orgId } });
    await prisma.organization.delete({ where: { id: orgId } });

    await app.close();
  });

  describe('POST /jira/tickets', () => {
    it('should create Jira ticket', async () => {
      const createDto = {
        customerName: 'John Doe',
        customerIdJira: 'jira-user-1',
        summary: 'Test ticket',
        description: 'Test description',
        priority: 'Medium',
        picIdJira: 'jira-pic-1',
        labels: ['test', 'e2e'],
      };

      const response = await request(app.getHttpServer())
        .post('/jira/tickets')
        .set('Authorization', `Bearer ${authToken}`)
        .send(createDto)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('id');
      expect(response.body.data.jiraIssueKey).toMatch(/^[A-Z]+-\d+$/);

      ticketId = response.body.data.id;
    });

    it('should return 400 for invalid input', async () => {
      await request(app.getHttpServer())
        .post('/jira/tickets')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ summary: 'Missing required fields' })
        .expect(400);
    });
  });

  describe('GET /jira/tickets', () => {
    it('should list tickets with pagination', async () => {
      const response = await request(app.getHttpServer())
        .get('/jira/tickets?page=1&limit=10')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toBeInstanceOf(Array);
      expect(response.body).toHaveProperty('total');
      expect(response.body).toHaveProperty('page');
    });

    it('should filter by status', async () => {
      const response = await request(app.getHttpServer())
        .get('/jira/tickets?status=open')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.every((t) => t.status === 'open')).toBe(true);
    });
  });

  describe('GET /jira/tickets/:id', () => {
    it('should get ticket by ID', async () => {
      const response = await request(app.getHttpServer())
        .get(`/jira/tickets/${ticketId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.id).toBe(ticketId);
    });

    it('should return 404 for non-existent ticket', async () => {
      await request(app.getHttpServer())
        .get('/jira/tickets/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);
    });
  });

  describe('PATCH /jira/tickets/:id', () => {
    it('should update ticket', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/jira/tickets/${ticketId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ summary: 'Updated summary', status: 'in progress' })
        .expect(200);

      expect(response.body.data.summary).toBe('Updated summary');
    });
  });

  describe('GET /jira/tickets/stats', () => {
    it('should return ticket statistics', async () => {
      const response = await request(app.getHttpServer())
        .get('/jira/tickets/stats')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data).toHaveProperty('total');
      expect(response.body.data).toHaveProperty('open');
      expect(response.body.data).toHaveProperty('completed');
    });
  });

  describe('DELETE /jira/tickets/:id', () => {
    it('should delete ticket (admin only)', async () => {
      await request(app.getHttpServer())
        .delete(`/jira/tickets/${ticketId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(204);
    });
  });
});
```

---

## Todo Checklist

- [ ] Create DTOs with validation decorators
- [ ] Implement `JiraTicketController` with all endpoints
- [ ] Add Swagger documentation (ApiTags, ApiOperation)
- [ ] Configure guards (JWT + Roles)
- [ ] Register controller in `JiraModule`
- [ ] Write E2E integration tests
- [ ] Run tests: `npm run test:e2e jira-ticket.e2e-spec`
- [ ] Test endpoints manually with Postman/cURL
- [ ] Verify Swagger docs: `http://localhost:3000/api`
- [ ] Check authorization (viewer cannot create tickets)

---

## Success Criteria

- ✅ All DTOs validate input correctly
- ✅ Controller endpoints return proper status codes
- ✅ Authentication guard blocks unauthorized access
- ✅ Role-based access control works (admin/agent/viewer)
- ✅ Multi-tenant isolation enforced (organization guard)
- ✅ E2E tests passing
- ✅ Swagger documentation complete and accurate
- ✅ Pagination works correctly
- ✅ Error responses follow consistent format

---

## Related Files

**Created:**
- `apps/api/src/integrations/jira/dto/create-jira-ticket.dto.ts`
- `apps/api/src/integrations/jira/dto/update-jira-ticket.dto.ts`
- `apps/api/src/integrations/jira/dto/list-jira-tickets.dto.ts`
- `apps/api/src/integrations/jira/dto/index.ts`
- `apps/api/src/integrations/jira/controllers/jira-ticket.controller.ts`
- `apps/api/test/jira-ticket.e2e-spec.ts`

**Modified:**
- `apps/api/src/integrations/jira/jira.module.ts`

---

## Next Phase

[Phase 04: Auto-Creation Trigger System](phase-04-auto-creation-triggers.md)
