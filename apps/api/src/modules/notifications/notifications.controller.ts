import {
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { UserPayload } from '../users/interfaces/user.interface';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';

@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Roles('admin', 'agent', 'viewer')
  async list(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.notifications.list(orgId, user.userId, {
      unread: query.unread === 'true',
      limit: query.limit,
    });
  }

  @Get('unread-count')
  @Roles('admin', 'agent', 'viewer')
  async unreadCount(@CurrentOrganization() orgId: string, @CurrentUser() user: UserPayload) {
    return this.notifications.unreadCount(orgId, user.userId);
  }

  @Patch(':id/read')
  @Roles('admin', 'agent', 'viewer')
  @HttpCode(HttpStatus.NO_CONTENT)
  async markRead(
    @Param('id') id: string,
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
  ) {
    await this.notifications.markRead(orgId, user.userId, id);
  }

  @Post('read-all')
  @Roles('admin', 'agent', 'viewer')
  async markAllRead(@CurrentOrganization() orgId: string, @CurrentUser() user: UserPayload) {
    return this.notifications.markAllRead(orgId, user.userId);
  }
}
