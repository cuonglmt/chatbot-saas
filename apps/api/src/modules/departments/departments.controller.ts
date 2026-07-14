import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { DepartmentsService } from './departments.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateDepartmentDto, UpdateDepartmentDto, ListDepartmentsQueryDto } from './dto';
import { UserPayload } from '../users/interfaces/user.interface';

@Controller('departments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DepartmentsController {
  constructor(private departmentsService: DepartmentsService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(@CurrentOrganization() orgId: string, @Query() query: ListDepartmentsQueryDto) {
    return this.departmentsService.list(orgId, query);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    return this.departmentsService.findById(id, orgId);
  }

  @Post()
  @Roles('admin')
  async create(
    @Body() dto: CreateDepartmentDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.departmentsService.create(dto, orgId, user.userId);
  }

  @Patch(':id')
  @Roles('admin')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.departmentsService.update(id, dto, orgId, user.userId);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    await this.departmentsService.delete(id, orgId, user.userId);
  }
}
