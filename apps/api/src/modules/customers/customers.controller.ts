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
import { CustomersService } from './customers.service';
import { CustomerContactService } from './customer-contact.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { CreateCustomerDto, UpdateCustomerDto, ListCustomersQueryDto, AssignAsmDto } from './dto';
import { UserPayload } from '../users/interfaces/user.interface';

@Controller('customers')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CustomersController {
  constructor(
    private customersService: CustomersService,
    private customerContactService: CustomerContactService,
  ) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(@CurrentOrganization() orgId: string, @Query() query: ListCustomersQueryDto) {
    return this.customersService.list(orgId, query);
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  async findOne(@Param('id') id: string, @CurrentOrganization() orgId: string) {
    return this.customersService.findById(id, orgId);
  }

  @Post()
  @Roles('admin', 'agent')
  async create(
    @Body() dto: CreateCustomerDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.customersService.create(dto, orgId, user.userId);
  }

  @Patch(':id')
  @Roles('admin', 'agent')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.customersService.update(id, dto, orgId, user.userId);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    await this.customersService.delete(id, orgId, user.userId);
  }

  @Patch(':id/assign-asm')
  @Roles('admin')
  async assignAsm(
    @Param('id') id: string,
    @Body() dto: AssignAsmDto,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    return this.customersService.assignAsm(id, dto.asmId, orgId, user.userId);
  }

  @Post(':id/contacts/:contactId')
  @Roles('admin', 'agent')
  @HttpCode(HttpStatus.NO_CONTENT)
  async linkContact(
    @Param('id') id: string,
    @Param('contactId') contactId: string,
    @CurrentOrganization() orgId: string,
  ) {
    await this.customerContactService.linkContact(id, contactId, orgId);
  }

  @Delete(':id/contacts/:contactId')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unlinkContact(@Param('contactId') contactId: string, @CurrentOrganization() orgId: string) {
    await this.customerContactService.unlinkContact(contactId, orgId);
  }
}
