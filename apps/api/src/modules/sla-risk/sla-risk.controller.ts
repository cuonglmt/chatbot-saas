import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { SlaRiskService } from './sla-risk.service';
import { SlaPauseService } from './sla-pause.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SlaRiskQueryDto } from './dto';

@Controller('sla-risk')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SlaRiskController {
  constructor(
    private readonly slaRiskService: SlaRiskService,
    private readonly slaPauseService: SlaPauseService,
  ) {}

  @Get('countdowns')
  @Roles('admin', 'agent', 'viewer')
  async getCountdowns(@CurrentOrganization() orgId: string, @Query() query: SlaRiskQueryDto) {
    return this.slaRiskService.getCountdowns(orgId, query);
  }

  @Get('pending-aging')
  @Roles('admin', 'agent', 'viewer')
  async getPendingAging(@CurrentOrganization() orgId: string) {
    return this.slaRiskService.getPendingAgingSummary(orgId);
  }

  @Get('counts')
  @Roles('admin', 'agent', 'viewer')
  async getRiskCounts(@CurrentOrganization() orgId: string) {
    return this.slaRiskService.getRiskCounts(orgId);
  }

  @Get('tier-targets')
  @Roles('admin', 'agent', 'viewer')
  getTierTargets() {
    return this.slaRiskService.getTierTargets();
  }

  // --- SLA Pause/Resume ---

  @Post('pause/:ticketId')
  @Roles('admin', 'agent')
  async pauseTicket(
    @CurrentOrganization() orgId: string,
    @Param('ticketId') ticketId: string,
    @Body() body: { reason?: string },
    @CurrentUser('id') userId: string,
  ) {
    await this.slaPauseService.pause(ticketId, body.reason ?? 'manual', userId, orgId);
    return { success: true };
  }

  @Post('resume/:ticketId')
  @Roles('admin', 'agent')
  async resumeTicket(
    @CurrentOrganization() orgId: string,
    @Param('ticketId') ticketId: string,
  ) {
    await this.slaPauseService.resume(ticketId, orgId);
    return { success: true };
  }

  @Get('pauses/:ticketId')
  @Roles('admin', 'agent', 'viewer')
  async getPauseHistory(
    @CurrentOrganization() orgId: string,
    @Param('ticketId') ticketId: string,
  ) {
    return this.slaPauseService.getHistory(ticketId, orgId);
  }
}
