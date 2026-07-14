import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards } from '@nestjs/common';
import { EscalationsService } from './escalations.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateEscalationDto, ResolveEscalationDto, ListEscalationsQueryDto } from './dto';
import { UserPayload } from '../users/interfaces/user.interface';

@Controller('escalations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class EscalationsController {
  constructor(private escalationsService: EscalationsService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(@CurrentOrganization() orgId: string, @Query() query: ListEscalationsQueryDto) {
    return this.escalationsService.list(orgId, query);
  }

  @Get('stats')
  @Roles('admin', 'agent', 'viewer')
  async stats(@CurrentOrganization() orgId: string) {
    return this.escalationsService.getStats(orgId);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    return this.escalationsService.findById(id, orgId);
  }

  @Post()
  @Roles('admin', 'agent')
  async create(
    @Body() dto: CreateEscalationDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.escalationsService.create(dto, orgId, user.userId);
  }

  @Patch(':id/resolve')
  @Roles('admin', 'agent')
  async resolve(
    @Param('id') id: string,
    @Body() dto: ResolveEscalationDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.escalationsService.resolve(id, dto, orgId, user.userId);
  }
}
