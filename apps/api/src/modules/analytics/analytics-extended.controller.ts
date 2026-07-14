import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { AnalyticsAiService } from './analytics-ai.service';
import { AnalyticsExportService } from './analytics-export.service';
import { AnalyticsTicketsService } from './analytics-tickets.service';
import { AnalyticsQueryDto } from './dto';

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent', 'viewer')
export class AnalyticsExtendedController {
  constructor(
    private readonly aiService: AnalyticsAiService,
    private readonly exportService: AnalyticsExportService,
    private readonly ticketsService: AnalyticsTicketsService,
  ) {}

  @Get('ai/provider-stats')
  async getAiProviderStats(@CurrentOrganization() orgId: string, @Query() q: AnalyticsQueryDto) {
    return this.aiService.getProviderStats(orgId, q);
  }

  @Get('ai/confidence-distribution')
  async getAiConfidenceDist(@CurrentOrganization() orgId: string, @Query() q: AnalyticsQueryDto) {
    return this.aiService.getConfidenceDistribution(orgId, q);
  }

  @Get('ai/takeover-trend')
  async getAiTakeoverTrend(@CurrentOrganization() orgId: string, @Query() q: AnalyticsQueryDto) {
    return this.aiService.getTakeoverTrend(orgId, q);
  }

  @Get('tickets/recurring')
  async getRecurringTickets(@CurrentOrganization() orgId: string, @Query() q: AnalyticsQueryDto) {
    return this.ticketsService.getRecurringTickets(orgId, q);
  }

  @Get('tickets/hourly-volume')
  async getHourlyVolume(@CurrentOrganization() orgId: string, @Query() q: AnalyticsQueryDto) {
    return this.ticketsService.getHourlyVolume(orgId, q);
  }

  @Get('kb/usage')
  async getKbUsage(@CurrentOrganization() orgId: string, @Query() q: AnalyticsQueryDto) {
    return this.aiService.getKbUsage(orgId, q);
  }

  @Get('export/tickets')
  async exportTickets(
    @CurrentOrganization() orgId: string,
    @Query() q: AnalyticsQueryDto,
    @Res() res: Response,
  ) {
    const csv = await this.exportService.exportTicketsCsv(orgId, q);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="tickets.csv"');
    res.send(csv);
  }

  @Get('export/sla')
  async exportSla(
    @CurrentOrganization() orgId: string,
    @Query() q: AnalyticsQueryDto,
    @Res() res: Response,
  ) {
    const csv = await this.exportService.exportSlaCsv(orgId, q);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="sla-report.csv"');
    res.send(csv);
  }
}
