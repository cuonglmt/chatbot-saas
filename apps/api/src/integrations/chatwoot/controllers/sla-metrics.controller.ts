import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../modules/auth/guards/roles.guard';
import { Roles } from '../../../modules/auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../../common/decorators/tenant.decorator';
import { PrismaService } from '@/common/services/prisma.service';

@Controller('sla-metrics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent', 'viewer')
export class SlaMetricsController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async getMetrics(
    @CurrentOrganization() orgId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('inboxId') inboxId?: string,
  ) {
    const fromDate = from ? new Date(from) : new Date(Date.now() - 30 * 86400000);
    const toDate = to ? new Date(to) : new Date();

    const inboxFilter = inboxId
      ? `AND cc.chatwoot_inbox_id = '${inboxId.replace(/[^0-9]/g, '')}'`
      : '';

    const query = `
      WITH conv_data AS (
        SELECT
          cc.id,
          cc.chatwoot_inbox_id,
          cc.status,
          (SELECT min(cm.created_at) FROM chatwoot_messages cm
           WHERE cm.conversation_id = cc.id AND cm.message_type = 'incoming') as first_incoming,
          (SELECT min(cm.created_at) FROM chatwoot_messages cm
           WHERE cm.conversation_id = cc.id AND cm.message_type = 'outgoing') as first_reply,
          (SELECT max(cm.created_at) FROM chatwoot_messages cm
           WHERE cm.conversation_id = cc.id) as last_msg,
          (SELECT count(*) FROM chatwoot_messages cm
           WHERE cm.conversation_id = cc.id) as msg_count
        FROM chatwoot_conversations cc
        WHERE cc.organization_id = $1::uuid
          AND cc.first_message_at >= $2
          AND cc.first_message_at <= $3
          ${inboxFilter}
      )
    `;

    const metrics = await this.prisma.$queryRawUnsafe<any[]>(
      `
      ${query}
      SELECT
        chatwoot_inbox_id as "inboxId",
        count(*)::int as "totalConversations",
        count(CASE WHEN status = 'resolved' THEN 1 END)::int as "resolvedCount",
        count(CASE WHEN status = 'open' THEN 1 END)::int as "openCount",
        count(CASE WHEN status = 'pending' THEN 1 END)::int as "pendingCount",
        count(CASE WHEN first_reply > first_incoming THEN 1 END)::int as "repliedCount",
        round(avg(EXTRACT(EPOCH FROM (first_reply - first_incoming)) / 60)
          FILTER (WHERE first_reply > first_incoming)::numeric, 1) as "avgFrtMin",
        round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_reply - first_incoming)) / 60)
          FILTER (WHERE first_reply > first_incoming)::numeric, 1) as "medianFrtMin",
        round(percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_reply - first_incoming)) / 60)
          FILTER (WHERE first_reply > first_incoming)::numeric, 1) as "p90FrtMin",
        round(avg(EXTRACT(EPOCH FROM (last_msg - first_incoming)) / 60)
          FILTER (WHERE status = 'resolved' AND first_incoming IS NOT NULL AND last_msg IS NOT NULL)::numeric, 1) as "avgResolutionMin",
        round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (last_msg - first_incoming)) / 60)
          FILTER (WHERE status = 'resolved' AND first_incoming IS NOT NULL AND last_msg IS NOT NULL)::numeric, 1) as "medianResolutionMin",
        round(avg(msg_count)::numeric, 1) as "avgMessages"
      FROM conv_data
      GROUP BY chatwoot_inbox_id
      ORDER BY count(*) DESC
    `,
      orgId,
      fromDate,
      toDate,
    );

    const summary = await this.prisma.$queryRawUnsafe<any[]>(
      `
      ${query}
      SELECT
        count(*)::int as "totalConversations",
        count(CASE WHEN status = 'resolved' THEN 1 END)::int as "resolvedCount",
        count(CASE WHEN status = 'open' THEN 1 END)::int as "openCount",
        count(CASE WHEN status = 'pending' THEN 1 END)::int as "pendingCount",
        count(CASE WHEN first_reply > first_incoming THEN 1 END)::int as "repliedCount",
        CASE WHEN count(*) > 0
          THEN round((count(CASE WHEN status = 'resolved' THEN 1 END)::numeric / count(*)::numeric) * 100, 1)
          ELSE 0 END as "resolutionRate",
        round(avg(EXTRACT(EPOCH FROM (first_reply - first_incoming)) / 60)
          FILTER (WHERE first_reply > first_incoming)::numeric, 1) as "avgFrtMin",
        round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_reply - first_incoming)) / 60)
          FILTER (WHERE first_reply > first_incoming)::numeric, 1) as "medianFrtMin",
        round(percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_reply - first_incoming)) / 60)
          FILTER (WHERE first_reply > first_incoming)::numeric, 1) as "p90FrtMin",
        round(avg(EXTRACT(EPOCH FROM (last_msg - first_incoming)) / 60)
          FILTER (WHERE status = 'resolved' AND first_incoming IS NOT NULL AND last_msg IS NOT NULL)::numeric, 1) as "avgResolutionMin",
        round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (last_msg - first_incoming)) / 60)
          FILTER (WHERE status = 'resolved' AND first_incoming IS NOT NULL AND last_msg IS NOT NULL)::numeric, 1) as "medianResolutionMin",
        round(avg(msg_count)::numeric, 1) as "avgMessages"
      FROM conv_data
    `,
      orgId,
      fromDate,
      toDate,
    );

    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      inboxId: inboxId || null,
      summary: summary[0] || {},
      byInbox: metrics,
    };
  }

  @Get('inboxes')
  async getInboxes(@CurrentOrganization() orgId: string) {
    const inboxes = await this.prisma.$queryRawUnsafe<any[]>(
      `
      SELECT DISTINCT chatwoot_inbox_id as "id", count(*)::int as "conversations"
      FROM chatwoot_conversations
      WHERE organization_id = $1::uuid
      GROUP BY chatwoot_inbox_id
      ORDER BY count(*) DESC
    `,
      orgId,
    );
    return inboxes;
  }
}
