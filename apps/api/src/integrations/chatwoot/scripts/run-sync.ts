#!/usr/bin/env node

import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../../../app.module';
import { ChatwootSyncAllService } from '../chatwoot-sync-all.service';
import { SyncLockService } from '../services/sync-lock.service';
import { SyncHistoryService } from '../services/sync-history.service';
import { ConfigService } from '@nestjs/config';
import { IncomingWebhook } from '@slack/webhook';
import { randomUUID } from 'crypto';

async function runSync() {
  const logger = new Logger('SyncScript');
  let app;

  try {
    // Create NestJS application context
    app = await NestFactory.createApplicationContext(AppModule, {
      logger: ['error', 'warn', 'log'],
    });

    const syncService = app.get(ChatwootSyncAllService);
    const lockService = app.get(SyncLockService);
    const historyService = app.get(SyncHistoryService);
    const configService = app.get(ConfigService);

    const jobId = randomUUID();
    const orgId = configService.get('DEFAULT_ORG_ID');

    if (!orgId) {
      logger.error('DEFAULT_ORG_ID environment variable not set');
      process.exit(1);
    }

    logger.log(`Starting sync job: ${jobId}`);

    // Setup Slack webhook if configured
    const webhookUrl = configService.get('SLACK_WEBHOOK_URL');
    const webhook = webhookUrl ? new IncomingWebhook(webhookUrl) : null;

    // Acquire lock
    const lockAcquired = await lockService.acquireLock(jobId);
    if (!lockAcquired) {
      logger.warn('Another sync job is running. Skipping.');
      await app.close();
      process.exit(0);
    }

    let executionId: string | null = null;

    try {
      // Create sync execution record
      executionId = await historyService.createSyncExecution(orgId);

      // Run sync
      logger.log('Running sync for all inboxes...');
      const startTime = Date.now();
      const result = await syncService.syncAllInboxes();
      const durationMs = Date.now() - startTime;

      // Calculate totals from result
      const totalConversations = result.inboxes.reduce(
        (sum, inbox) => sum + (inbox.synced || 0),
        0,
      );
      const totalMessages = result.totalSynced || 0;

      // Mark as completed
      await historyService.completeSyncExecution(executionId, {
        conversationsSync: totalConversations,
        messagesSync: totalMessages,
      });

      // Send success notification
      if (webhook) {
        await webhook.send({
          text: 'Chatwoot Sync',
          attachments: [
            {
              color: 'good',
              text:
                `✅ Chatwoot sync completed\n` +
                `- Inboxes synced: ${result.inboxes.length}\n` +
                `- Total synced: ${result.totalSynced}\n` +
                `- Duration: ${(durationMs / 1000).toFixed(2)}s`,
              footer: 'Chatbot SaaS',
              ts: Math.floor(Date.now() / 1000).toString(),
            },
          ],
        });
      }

      logger.log('Sync completed successfully');
      process.exit(0);
    } catch (error: any) {
      logger.error('Sync failed', error);

      if (executionId) {
        await historyService.failSyncExecution(executionId, [error.message, error.stack]);
      }

      // Send failure notification
      if (webhook) {
        await webhook.send({
          text: 'Chatwoot Sync',
          attachments: [
            {
              color: 'danger',
              text: `❌ Chatwoot sync failed\nError: ${error.message}`,
              footer: 'Chatbot SaaS',
              ts: Math.floor(Date.now() / 1000).toString(),
            },
          ],
        });
      }

      // Release lock before exiting on error
      await lockService.releaseLock(jobId);
      process.exit(1);
    } finally {
      // Release lock (no-op if already released)
      await lockService.releaseLock(jobId);
    }
  } catch (error) {
    logger.error('Failed to initialize sync script', error);
    process.exit(1);
  } finally {
    if (app) {
      await app.close();
    }
  }
}

// Run sync
runSync();
