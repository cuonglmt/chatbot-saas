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
  ForbiddenException,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateUserDto, UpdateUserDto, ChangePasswordDto, ListUsersQueryDto } from './dto';
import { UserPayload } from './interfaces/user.interface';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(@CurrentOrganization() orgId: string, @Query() query: ListUsersQueryDto) {
    return this.usersService.list(orgId, query);
  }

  @Get('me')
  @Roles('admin', 'agent', 'viewer')
  async getProfile(@CurrentUser() user: UserPayload, @CurrentOrganization() orgId: string) {
    return this.usersService.findById(user.userId, orgId);
  }

  @Patch('me')
  @Roles('admin', 'agent', 'viewer')
  async updateProfile(
    @CurrentUser() user: UserPayload,
    @CurrentOrganization() orgId: string,
    @Body() dto: UpdateUserDto,
  ) {
    // Users can only update their own profile, not change role
    if (dto.role && user.role !== 'admin') {
      throw new ForbiddenException('Only admins can change roles');
    }

    return this.usersService.update(user.userId, dto, orgId, user.userId, user.role);
  }

  @Post('me/change-password')
  @Roles('admin', 'agent', 'viewer')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentUser() user: UserPayload,
    @CurrentOrganization() orgId: string,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.usersService.changePassword(user.userId, dto, orgId);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    return this.usersService.findById(id, orgId);
  }

  @Post()
  @Roles('admin')
  async create(
    @Body() dto: CreateUserDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.usersService.create(dto, orgId, user.userId);
  }

  @Patch(':id')
  @Roles('admin', 'agent')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.usersService.update(id, dto, orgId, user.userId, user.role);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    await this.usersService.delete(id, orgId, user.userId);
  }
}
