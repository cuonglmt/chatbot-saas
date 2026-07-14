import { Controller, Post, Body, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { JiraBatchService } from '../jira-batch.service';
import { BatchCreateTicketsDto, BatchCreateResult } from '../dto/batch-create-tickets.dto';
import { JwtAuthGuard } from '../../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../modules/auth/guards/roles.guard';
import { Roles } from '../../../modules/auth/decorators/roles.decorator';
import { CurrentUser } from '../../../modules/auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../../common/decorators/tenant.decorator';

/**
 * Controller for batch Jira ticket operations
 * Handles bulk ticket creation
 */
@ApiTags('Jira Batch')
@ApiBearerAuth()
@Controller('jira/batch')
@UseGuards(JwtAuthGuard, RolesGuard)
export class JiraBatchController {
  constructor(private readonly batchService: JiraBatchService) {}

  /**
   * Batch create Jira tickets
   */
  @Post('create')
  @HttpCode(HttpStatus.OK)
  @Roles('admin', 'agent')
  @ApiOperation({
    summary: 'Batch create Jira tickets',
    description: 'Create multiple Jira tickets in one request (max 50 tickets per batch)',
  })
  @ApiResponse({
    status: 200,
    description: 'Batch processing completed',
    schema: {
      example: {
        total: 3,
        created: 2,
        failed: 1,
        errors: [
          {
            index: 2,
            ticket: { summary: 'Issue 3', customerName: 'Customer C' },
            error: 'Summary cannot exceed 255 characters',
          },
        ],
        tickets: [
          { index: 0, jiraIssueKey: 'PROJ-123', ticketId: 'uuid-1' },
          { index: 1, jiraIssueKey: 'PROJ-124', ticketId: 'uuid-2' },
        ],
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input data',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - insufficient permissions',
  })
  async batchCreate(
    @CurrentOrganization() organizationId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: BatchCreateTicketsDto,
  ): Promise<BatchCreateResult> {
    return await this.batchService.batchCreate(organizationId, dto.tickets, userId);
  }
}
