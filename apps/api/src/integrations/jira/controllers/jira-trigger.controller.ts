import { Controller, Get, Post, Patch, Body, Param, Logger, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiParam } from '@nestjs/swagger';
import { JiraTriggerService } from '../jira-trigger.service';
import { JiraTriggerConfigService } from '../jira-trigger-config.service';
import { JwtAuthGuard } from '../../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../modules/auth/guards/roles.guard';
import { Roles } from '../../../modules/auth/decorators/roles.decorator';
import { CurrentUser } from '../../../modules/auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../../common/decorators/tenant.decorator';

@ApiTags('Jira Triggers')
@ApiBearerAuth()
@Controller('jira/tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class JiraTriggerController {
  private readonly logger = new Logger(JiraTriggerController.name);

  constructor(
    private readonly jiraTriggerService: JiraTriggerService,
    private readonly jiraTriggerConfigService: JiraTriggerConfigService,
  ) {}

  @Post('trigger/batch')
  @Roles('admin')
  @ApiOperation({ summary: 'Batch create tickets for qualifying conversations (admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Batch processing complete',
    schema: {
      example: {
        success: true,
        totalProcessed: 5,
        results: [
          { conversationId: 'conv-1', action: 'created', ticket: {} },
          { conversationId: 'conv-2', action: 'would_create', reason: 'Dry run mode' },
        ],
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Trigger disabled' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden - Admin only' })
  async batchTrigger(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
    @Body() options?: { dryRun?: boolean; limit?: number },
  ) {
    this.logger.log(`Starting batch ticket creation for org ${orgId}`);

    const results = await this.jiraTriggerService.batchCreateTickets(orgId, user.userId, options);

    return {
      success: true,
      totalProcessed: results.length,
      results,
    };
  }

  @Post('trigger/:conversationId')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Manually trigger ticket creation from conversation' })
  @ApiParam({ name: 'conversationId', description: 'Conversation UUID' })
  @ApiResponse({ status: 201, description: 'Ticket created or already exists' })
  @ApiResponse({ status: 400, description: 'Conversation not found or trigger disabled' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden - Viewer cannot trigger' })
  async triggerFromConversation(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: any,
    @Param('conversationId') conversationId: string,
    @Body() options?: { force?: boolean },
  ) {
    this.logger.debug(`Triggering ticket creation for conversation ${conversationId}`);

    const result = await this.jiraTriggerService.createFromConversation(
      orgId,
      conversationId,
      user.userId,
      options,
    );

    return result;
  }

  @Get('config/trigger')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Get auto-trigger configuration for organization' })
  @ApiResponse({
    status: 200,
    description: 'Configuration retrieved',
    schema: {
      example: {
        success: true,
        data: {
          enabled: true,
          conditions: {
            escalatedStatus: true,
            lowConfidence: { threshold: 0.5, enabled: false },
          },
          ticketDefaults: { priority: 'Medium', issueType: 'Task' },
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getTriggerConfig(@CurrentOrganization() orgId: string) {
    const config = await this.jiraTriggerConfigService.getTriggerConfig(orgId);

    return {
      success: true,
      data: config,
    };
  }

  @Patch('config/trigger')
  @Roles('admin')
  @ApiOperation({ summary: 'Update auto-trigger configuration (admin only)' })
  @ApiResponse({ status: 200, description: 'Configuration updated' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden - Admin only' })
  async updateTriggerConfig(@CurrentOrganization() orgId: string, @Body() config: any) {
    this.logger.log(`Updating trigger config for org ${orgId}`);

    const updated = await this.jiraTriggerConfigService.updateTriggerConfig(orgId, config);

    return {
      success: true,
      data: updated,
      message: 'Trigger configuration updated successfully',
    };
  }
}
