import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../modules/auth/guards/roles.guard';
import { Roles } from '../modules/auth/decorators/roles.decorator';
import { CurrentOrganization } from '../common/decorators/tenant.decorator';
import { CurrentUser } from '../modules/auth/decorators/current-user.decorator';
import { ChatService, ChatMessage } from './chat.service';
import { SystemSelector } from '../common/system-codes';

@Controller('chat')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent', 'viewer')
export class ChatController {
  constructor(private chatService: ChatService) {}

  @Post('playground')
  async playground(
    @CurrentOrganization() orgId: string,
    @CurrentUser('id') userId: string,
    @Body()
    body: {
      message: string;
      system?: SystemSelector;
      conversationId?: string;
      history?: ChatMessage[];
      customerName?: string;
    },
  ) {
    return this.chatService.chat(orgId, {
      message: body.message,
      system: body.system || 'default',
      conversationId: body.conversationId,
      history: body.history,
      customerName: body.customerName || 'Test User',
    });
  }
}
