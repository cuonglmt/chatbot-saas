#!/usr/bin/env node
/**
 * Create ONE real Jira ticket through the real TicketAgent + buildSourceContext path, to prove
 * the image link + OCR text land in the Jira description. Boots a MINIMAL context (Config, Cls,
 * Prisma, JiraModule) — NO ChatwootModule (its MessageBufferProcessor would attach a 2nd consumer
 * to the live queue) and NO Problem-store dedup. Targets a conversation with an error screenshot.
 *   CONV=<dbId> npx ts-node -r tsconfig-paths/register apps/api/src/scripts/test-create-ticket-vision.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { AuditLogService } from '../common/services/audit-log.service';
import { JiraApiService } from '../integrations/jira/jira-api.service';
import { JiraTicketQueryService } from '../integrations/jira/jira-ticket-query.service';
import { JiraTicketService } from '../integrations/jira/jira-ticket.service';
import { TicketNotifierService } from '../integrations/jira/ticket-notifier.service';
import { SlaRiskService } from '../modules/sla-risk/sla-risk.service';
import { ChatwootInboxSystemService } from '../integrations/chatwoot/chatwoot-inbox-system.service';
import { ImageAgentService } from '../orchestrator/services/image-agent.service';
import { TicketAgentService } from '../orchestrator/services/ticket-agent.service';
import { ContextAgentService } from '../orchestrator/services/context-agent.service';

// Minimal context: only Config/Cls/Prisma. The Jira + ticket-agent services are wired by hand
// below (their constructors are shallow) so we avoid JiraModule → SlaRiskModule → ScheduleModule
// (which would register the live SLA cron) and ChatwootModule (live queue consumer).
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
  ],
  providers: [ImageAgentService],
})
class T {}

// Conversation with the "Số lượng có sẵn vượt quá 0" error screenshot (att f204e152).
const CONV = process.env.CONV || '7b24ee36-84b0-42ba-8012-7f5dc6827ad6';

async function main() {
  const app = await NestFactory.createApplicationContext(T, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const config = app.get(ConfigService);
  const imageAgent = app.get(ImageAgentService);

  // Hand-wire the Jira + ticket-agent chain (shallow constructors).
  const jiraApi = new JiraApiService(config);
  const auditLog = new AuditLogService(prisma);
  const queryService = new JiraTicketQueryService(prisma, jiraApi);
  const notifier = new TicketNotifierService(config);
  const slaRisk = new SlaRiskService(prisma);
  const jiraTicketService = new JiraTicketService(prisma, jiraApi, auditLog, queryService, notifier, slaRisk);
  const inboxSystem = new ChatwootInboxSystemService(config);
  const ticketAgent = new TicketAgentService(config, prisma, jiraTicketService, jiraApi, inboxSystem);

  const conv = await prisma.chatwootConversation.findUnique({
    where: { id: CONV },
    include: { contact: true },
  });
  if (!conv) { console.log(`Conversation ${CONV} not found`); await app.close(); return; }

  // Real context assembly (download → re-host → OCR → format) on this conv's contact messages.
  const ctxAgent = new ContextAgentService(config, prisma, imageAgent, null as any);
  const batch = await prisma.chatwootMessage.findMany({
    where: { conversationId: CONV, senderType: 'contact' },
    orderBy: { createdAt: 'asc' },
    take: 20,
    select: {
      id: true, content: true, senderType: true,
      attachments: { select: { id: true, fileUrl: true, fileType: true, fileName: true } },
    },
  });
  const sourceContext = await ctxAgent.build(batch);

  const ctx = {
    organizationId: conv.organizationId,
    customerName: conv.contact?.name || 'Khách hàng (test)',
    contactChatwootId: conv.contact?.chatwootContactId || null,
    customerId: conv.contact?.customerId ?? null,
    asmId: null,
    chatwootInboxId: Number(conv.chatwootInboxId),
    chatwootConversationId: Number(conv.chatwootConversationId),
    chatwootConversationDbId: conv.id,
    firstMessageAt: conv.firstMessageAt,
  };
  const issue: any = {
    summary: '[TEST vision] Lỗi khi cắt hàng — số lượng vượt quá',
    description:
      'Hệ thống: STM\nVấn đề: Lỗi khi cắt hàng\nMã tham chiếu: (xem ảnh)\nChi tiết: Khách báo lỗi khi thao tác cắt hàng (ticket TEST để kiểm tra đính kèm ảnh).',
    priority: 'high',
    category: 'bug',
    system: 'STM',
    customerIssue: 'Lỗi khi cắt hàng',
  };

  console.log('jira configured:', ticketAgent.isJiraConfigured());
  console.log('\n=== sourceContext to be embedded ===\n' + (sourceContext || '(none)'));

  const created = await ticketAgent.createTicket(ctx, issue, sourceContext);
  console.log('\n=== created ===');
  console.log(created);
  if (created.jiraIssueKey) {
    console.log(`Jira: https://gosmartlog.atlassian.net/browse/${created.jiraIssueKey}`);
  }

  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
