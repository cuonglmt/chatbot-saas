import { Controller, Post, Body, HttpCode, Logger, Query, UseGuards } from '@nestjs/common';
import { ChatwootSyncService } from './chatwoot-sync.service';
import { ChatwootSyncAllService } from './chatwoot-sync-all.service';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../modules/auth/guards/roles.guard';
import { Roles } from '../../modules/auth/decorators/roles.decorator';

@Controller('admin/chatwoot/sync')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class ChatwootSyncController {
  private readonly logger = new Logger(ChatwootSyncController.name);

  constructor(
    private syncService: ChatwootSyncService,
    private syncAllService: ChatwootSyncAllService,
  ) {}

  /**
   * Manual trigger to sync conversations from Chatwoot
   * POST /admin/chatwoot/sync
   */
  @Post()
  @HttpCode(200)
  async syncConversations(
    @Body()
    body: {
      inboxId?: number;
      limit?: number;
      status?: 'open' | 'resolved' | 'pending' | 'all';
    },
    @Query('all') syncAll?: string,
  ) {
    this.logger.log(
      `Sync triggered: ${syncAll === 'true' ? 'all inboxes' : `inbox ${body.inboxId}`}`,
    );

    try {
      if (syncAll === 'true') {
        // Sync all inboxes
        const result = await this.syncAllService.syncAllInboxes({
          limit: body.limit || 25,
          status: body.status || 'all',
        });
        return result;
      } else if (body.inboxId) {
        // Sync specific inbox
        const result = await this.syncService.syncConversations(body.inboxId, {
          limit: body.limit || 25,
          status: body.status || 'all',
        });
        return result;
      } else {
        return {
          success: false,
          error: 'Either provide inboxId in body or use ?all=true query param',
        };
      }
    } catch (error) {
      this.logger.error('Sync failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}
