import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { KnowledgeLearningService } from './knowledge-learning.service';

/**
 * Review queue for KB entries learned from agent answers to escalated questions.
 * Pending drafts are invisible to RAG until an admin approves (which indexes them).
 */
@Controller('knowledge-learning')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent')
export class KnowledgeLearningController {
  constructor(private readonly learning: KnowledgeLearningService) {}

  @Get('pending')
  pending(@CurrentOrganization() orgId: string, @Query('limit') limit?: string) {
    return this.learning.listPending(orgId, limit ? parseInt(limit, 10) : 50);
  }

  @Post(':id/approve')
  @Roles('admin')
  approve(
    @CurrentOrganization() orgId: string,
    @Param('id') id: string,
    @Body() body: { title?: string; content?: string },
  ) {
    return this.learning.approve(orgId, id, body || {});
  }

  @Post(':id/reject')
  @Roles('admin')
  reject(@CurrentOrganization() orgId: string, @Param('id') id: string) {
    return this.learning.reject(orgId, id);
  }

  /** Bulk backlog hygiene: reject up to 200 selected drafts (recoverable, nothing deleted). */
  @Post('bulk-reject')
  @Roles('admin')
  bulkReject(@CurrentOrganization() orgId: string, @Body() body: { ids: string[] }) {
    return this.learning.rejectMany(orgId, body?.ids ?? []);
  }
}
