import {
  Controller,
  Get,
  Post,
  Body,
  Logger,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../modules/auth/guards/roles.guard';
import { Roles } from '../modules/auth/decorators/roles.decorator';
import { TicketSchedulerService } from './ticket-scheduler.service';
import { ChatwootSyncSchedulerService } from './chatwoot-sync-scheduler.service';

@ApiTags('Scheduler')
@ApiBearerAuth()
@Controller('scheduler')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TicketSchedulerController {
  private readonly logger = new Logger(TicketSchedulerController.name);

  constructor(
    private readonly schedulerService: TicketSchedulerService,
    private readonly syncScheduler: ChatwootSyncSchedulerService,
  ) {}

  @Get('status')
  @Roles('admin')
  @ApiOperation({ summary: 'Get scheduler status' })
  @ApiResponse({ status: 200, description: 'Scheduler status' })
  getStatus() {
    return {
      ticketScheduler: this.schedulerService.getStatus(),
      chatwootSync: this.syncScheduler.getStatus(),
    };
  }

  @Post('trigger')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Manually trigger ticket creation' })
  @ApiResponse({ status: 200, description: 'Trigger result' })
  async triggerManually() {
    this.logger.log('Manual scheduler trigger via API');
    const result = await this.schedulerService.triggerManually();
    return { success: true, result };
  }

  @Post('enable')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Enable/disable scheduler' })
  @ApiResponse({ status: 200, description: 'Scheduler updated' })
  async setEnabled(@Body() body: { enabled: boolean }) {
    this.schedulerService.setEnabled(body.enabled);
    return {
      success: true,
      enabled: body.enabled,
    };
  }
}
