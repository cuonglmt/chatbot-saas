import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AsmWorkloadService } from './asm-workload.service';
import { AsmWorkloadSlaService } from './asm-workload-sla.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { WorkloadQueryDto } from './dto';

@Controller('asm-workload')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AsmWorkloadController {
  constructor(
    private readonly asmWorkloadService: AsmWorkloadService,
    private readonly asmWorkloadSlaService: AsmWorkloadSlaService,
  ) {}

  @Get('balance')
  @Roles('admin', 'agent', 'viewer')
  async getWorkloadBalance(@CurrentOrganization() orgId: string, @Query() query: WorkloadQueryDto) {
    return this.asmWorkloadService.getWorkloadBalance(orgId, query);
  }

  @Get('sla-performance')
  @Roles('admin', 'agent', 'viewer')
  async getSlaPerformance(@CurrentOrganization() orgId: string, @Query() query: WorkloadQueryDto) {
    return this.asmWorkloadSlaService.getSlaPerformance(orgId, query);
  }

  @Get(':asmId/detail')
  @Roles('admin', 'agent', 'viewer')
  async getAsmDetail(
    @Param('asmId') asmId: string,
    @CurrentOrganization() orgId: string,
    @Query() query: WorkloadQueryDto,
  ) {
    return this.asmWorkloadService.getAsmDetail(asmId, orgId, query);
  }

  @Get(':asmId/tickets')
  @Roles('admin', 'agent', 'viewer')
  async getAsmTickets(
    @Param('asmId') asmId: string,
    @CurrentOrganization() orgId: string,
    @Query() query: WorkloadQueryDto,
  ) {
    return this.asmWorkloadService.getAsmTickets(asmId, orgId, query);
  }
}
