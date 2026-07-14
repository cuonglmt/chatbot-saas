#!/usr/bin/env node
/**
 * Verify the ticket→Slack notification: sends ONE sample "new ticket" message to the configured
 * channel (SLACK_TICKET_WEBHOOK_URL or SLACK_WEBHOOK_URL). Run after setting the webhook on prod.
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/test-slack-ticket.ts
 */
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { TicketNotifierService } from '../integrations/jira/ticket-notifier.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true })],
  providers: [TicketNotifierService],
})
class T {}

async function main() {
  const app = await NestFactory.createApplicationContext(T, { logger: ['error', 'warn'] });
  const notifier = app.get(TicketNotifierService);
  console.log('slack ticket notifier enabled:', notifier.isEnabled());
  if (!notifier.isEnabled()) {
    console.log('→ Set SLACK_TICKET_WEBHOOK_URL (or SLACK_WEBHOOK_URL) in .env first.');
    await app.close();
    return;
  }
  await notifier.notifyCreated({
    ticketId: '00000000-0000-0000-0000-000000000000',
    jiraIssueKey: 'AM-0000',
    summary: '[TEST] Thông báo Slack khi tạo ticket mới',
    customerName: 'Khách Test',
    priority: 'High',
    module: 'STM',
    issueCategory: 'Bug',
    description:
      '--- Nội dung khách hàng (nguyên văn) ---\n• tạo đơn báo lỗi\n     ↳ Nội dung ảnh: Thông báo lỗi: Index out of range — màn hình Tạo đơn hàng.',
  });
  console.log('→ Sent sample notification. Check the Slack channel.');
  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
