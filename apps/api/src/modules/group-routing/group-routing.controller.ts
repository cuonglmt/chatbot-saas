import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { GroupRoutingService } from './group-routing.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateGroupRoutingDto, UpdateGroupRoutingDto } from './dto/group-routing.dto';

@Controller('group-routings')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GroupRoutingController {
  constructor(private readonly service: GroupRoutingService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  list(@CurrentOrganization() orgId: string) {
    return this.service.list(orgId);
  }

  @Get('known-groups')
  @Roles('admin', 'agent', 'viewer')
  knownGroups() {
    return this.service.knownGroups();
  }

  @Post()
  @Roles('admin')
  create(@Body() dto: CreateGroupRoutingDto, @CurrentOrganization() orgId: string) {
    return this.service.create(dto, orgId);
  }

  @Patch(':id')
  @Roles('admin')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateGroupRoutingDto,
    @CurrentOrganization() orgId: string,
  ) {
    return this.service.update(id, dto, orgId);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    await this.service.delete(id, orgId);
  }
}
