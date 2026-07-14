import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { SlaPoliciesService } from './sla-policies.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateSlaPolicyDto, UpdateSlaPolicyDto } from './dto';

@Controller('sla-policies')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SlaPoliciesController {
  constructor(private slaPoliciesService: SlaPoliciesService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(@CurrentOrganization() orgId: string) {
    return this.slaPoliciesService.list(orgId);
  }

  @Get('default')
  @Roles('admin', 'agent', 'viewer')
  async getDefault(@CurrentOrganization() orgId: string) {
    return this.slaPoliciesService.findDefault(orgId);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    return this.slaPoliciesService.findById(id, orgId);
  }

  @Post()
  @Roles('admin')
  async create(@Body() dto: CreateSlaPolicyDto, @CurrentOrganization() orgId: string) {
    return this.slaPoliciesService.create(dto, orgId);
  }

  @Patch(':id')
  @Roles('admin')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateSlaPolicyDto,
    @CurrentOrganization() orgId: string,
  ) {
    return this.slaPoliciesService.update(id, dto, orgId);
  }

  @Patch(':id/set-default')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setDefault(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    await this.slaPoliciesService.setDefault(id, orgId);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    await this.slaPoliciesService.delete(id, orgId);
  }
}
