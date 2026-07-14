import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { AnalyticsTicketsService } from './analytics-tickets.service';
import { AnalyticsSlaService } from './analytics-sla.service';
import { AnalyticsQueryDto } from './dto';

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent', 'viewer')
export class AnalyticsController {
  constructor(
    private readonly ticketsService: AnalyticsTicketsService,
    private readonly slaService: AnalyticsSlaService,
  ) {}

  // --- Ticket endpoints ---

  @Get('tickets/kpi')
  async getTicketKpi(@CurrentOrganization() orgId: string, @Query() query: AnalyticsQueryDto) {
    return this.ticketsService.getTicketKpi(orgId, query);
  }

  @Get('tickets/distribution')
  async getTicketDistribution(
    @CurrentOrganization() orgId: string,
    @Query() query: AnalyticsQueryDto,
  ) {
    return this.ticketsService.getIssueDistribution(orgId, query);
  }

  @Get('tickets/ai-overview')
  async getAiOverview(@CurrentOrganization() orgId: string, @Query() query: AnalyticsQueryDto) {
    return this.ticketsService.getAiOverview(orgId, query);
  }

  @Get('tickets/frt-by-module')
  async getFrtByModule(@CurrentOrganization() orgId: string, @Query() query: AnalyticsQueryDto) {
    return this.ticketsService.getFrtByModule(orgId, query);
  }

  // --- SLA endpoints ---

  @Get('sla/kpi')
  async getSlaKpi(@CurrentOrganization() orgId: string, @Query() query: AnalyticsQueryDto) {
    return this.slaService.getSlaKpi(orgId, query);
  }

  @Get('sla/compliance-trend')
  async getComplianceTrend(
    @CurrentOrganization() orgId: string,
    @Query() query: AnalyticsQueryDto,
  ) {
    return this.slaService.getComplianceTrend(orgId, query);
  }

  @Get('sla/by-customer-group')
  async getSlaByCustomerGroup(
    @CurrentOrganization() orgId: string,
    @Query() query: AnalyticsQueryDto,
  ) {
    return this.slaService.getByCustomerGroup(orgId, query);
  }

  @Get('sla/by-asm')
  async getSlaByAsm(@CurrentOrganization() orgId: string, @Query() query: AnalyticsQueryDto) {
    return this.slaService.getByAsm(orgId, query);
  }

  @Get('sla/top-worst-customers')
  async getTopWorstCustomers(
    @CurrentOrganization() orgId: string,
    @Query() query: AnalyticsQueryDto,
  ) {
    return this.slaService.getTopWorstCustomers(orgId, query);
  }

  @Get('sla/heatmap')
  async getSlaHeatmap(@CurrentOrganization() orgId: string) {
    return this.slaService.getSlaHeatmap(orgId);
  }
}
