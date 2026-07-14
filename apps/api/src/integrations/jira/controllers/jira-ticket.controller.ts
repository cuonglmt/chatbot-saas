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
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiParam } from '@nestjs/swagger';
import { JiraTicketService } from '../jira-ticket.service';
import { CreateJiraTicketDto, UpdateJiraTicketDto, ListJiraTicketsDto } from '../dto';
import { JwtAuthGuard } from '../../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../modules/auth/guards/roles.guard';
import { Roles } from '../../../modules/auth/decorators/roles.decorator';
import { CurrentUser } from '../../../modules/auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../../common/decorators/tenant.decorator';

@ApiTags('Jira Tickets')
@ApiBearerAuth()
@Controller('jira/tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class JiraTicketController {
  private readonly logger = new Logger(JiraTicketController.name);

  constructor(private readonly jiraTicketService: JiraTicketService) {}

  @Post()
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Create Jira ticket from conversation or manual input' })
  @ApiResponse({ status: 201, description: 'Ticket created successfully in Jira and database' })
  @ApiResponse({ status: 400, description: 'Invalid input or validation error' })
  @ApiResponse({
    status: 409,
    description: 'Duplicate ticket already exists for this conversation',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized - JWT token missing or invalid' })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - User role not allowed (viewer cannot create)',
  })
  async create(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
    @Body() createDto: CreateJiraTicketDto,
  ) {
    this.logger.debug(`Creating Jira ticket for org ${orgId}: ${createDto.summary}`);

    const ticket = await this.jiraTicketService.create(orgId, createDto, user.userId);

    return {
      success: true,
      data: ticket,
      message: `Jira ticket created: ${ticket.jiraIssueKey}`,
    };
  }

  @Get()
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'List Jira tickets with pagination and filters' })
  @ApiResponse({ status: 200, description: 'Tickets retrieved successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async list(@CurrentOrganization() orgId: string, @Query() filters: ListJiraTicketsDto) {
    this.logger.debug(`Listing Jira tickets for org ${orgId}`);

    const result = await this.jiraTicketService.list(orgId, filters);

    return {
      success: true,
      ...result,
    };
  }

  @Get('stats')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Get ticket statistics by status' })
  @ApiResponse({
    status: 200,
    description: 'Statistics retrieved',
    schema: {
      example: {
        success: true,
        data: { total: 150, open: 45, inProgress: 30, completed: 75 },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getStats(@CurrentOrganization() orgId: string) {
    const stats = await this.jiraTicketService.getStats(orgId);

    return {
      success: true,
      data: stats,
    };
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Get single ticket by ID with full details' })
  @ApiParam({ name: 'id', description: 'Ticket UUID', example: 'uuid-123-456' })
  @ApiResponse({
    status: 200,
    description: 'Ticket retrieved with conversation and assignee details',
  })
  @ApiResponse({ status: 404, description: 'Ticket not found or does not belong to organization' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async findOne(@CurrentOrganization() orgId: string, @Param('id') id: string) {
    const ticket = await this.jiraTicketService.findOne(orgId, id);

    return {
      success: true,
      data: ticket,
    };
  }

  @Patch(':id')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Update Jira ticket (syncs with Jira)' })
  @ApiParam({ name: 'id', description: 'Ticket UUID' })
  @ApiResponse({ status: 200, description: 'Ticket updated in both Jira and database' })
  @ApiResponse({ status: 404, description: 'Ticket not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden - Viewer role cannot update tickets' })
  async update(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() updateDto: UpdateJiraTicketDto,
  ) {
    this.logger.debug(`Updating Jira ticket ${id}`);

    const ticket = await this.jiraTicketService.update(orgId, id, updateDto, user.userId);

    return {
      success: true,
      data: ticket,
      message: `Ticket ${ticket.jiraIssueKey} updated successfully`,
    };
  }

  @Patch(':id/sync')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Sync ticket data from Jira (pull latest status/assignee)' })
  @ApiParam({ name: 'id', description: 'Ticket UUID' })
  @ApiResponse({ status: 200, description: 'Ticket synced successfully from Jira' })
  @ApiResponse({ status: 404, description: 'Ticket not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden - Viewer cannot sync tickets' })
  async sync(@CurrentOrganization() orgId: string, @Param('id') id: string) {
    this.logger.debug(`Syncing ticket ${id} from Jira`);

    const ticket = await this.jiraTicketService.syncFromJira(orgId, id);

    return {
      success: true,
      data: ticket,
      message: `Ticket ${ticket.jiraIssueKey} synced from Jira`,
    };
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete ticket from database (admin only, keeps in Jira)' })
  @ApiParam({ name: 'id', description: 'Ticket UUID' })
  @ApiResponse({ status: 204, description: 'Ticket deleted from database (still exists in Jira)' })
  @ApiResponse({ status: 404, description: 'Ticket not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden - Only admin can delete tickets' })
  async delete(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    this.logger.debug(`Deleting Jira ticket ${id}`);

    await this.jiraTicketService.delete(orgId, id, user.userId);
  }
}
