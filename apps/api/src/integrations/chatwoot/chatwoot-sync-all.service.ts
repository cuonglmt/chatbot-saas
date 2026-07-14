import { Injectable, Logger } from '@nestjs/common';
import { ChatwootApiQueryService } from './chatwoot-api-query.service';
import { ChatwootSyncService } from './chatwoot-sync.service';
import { SyncHistoryService } from './services/sync-history.service';

@Injectable()
export class ChatwootSyncAllService {
  private readonly logger = new Logger(ChatwootSyncAllService.name);

  constructor(
    private syncService: ChatwootSyncService,
    private apiQueryService: ChatwootApiQueryService,
    private historyService: SyncHistoryService,
  ) {}

  async syncAllInboxes(options?: {
    limit?: number;
    status?: 'open' | 'resolved' | 'pending' | 'all';
  }) {
    const allInboxes = await this.apiQueryService.listInboxes();
    this.logger.log(`Found ${allInboxes.length} total inboxes in Chatwoot`);

    const inboxOrgMapping = this.syncService.getInboxOrgMapping();
    const defaultOrgId = Object.values(inboxOrgMapping)[0];
    if (!defaultOrgId) {
      throw new Error('No organization mapping found. Please configure CHATWOOT_INBOX_ORG_MAPPING');
    }

    // Track sync execution per org
    const orgExecutions = new Map<string, string>();
    for (const orgId of new Set(Object.values(inboxOrgMapping))) {
      try {
        const execId = await this.historyService.createSyncExecution(orgId);
        orgExecutions.set(orgId, execId);
      } catch (e) {
        this.logger.warn(`Failed to create sync execution for org ${orgId}: ${e}`);
      }
    }

    const results: any[] = [];
    const unmappedInboxes: any[] = [];
    let totalConversations = 0;
    const totalMessages = 0;

    for (const inbox of allInboxes) {
      const inboxId = inbox.id;
      const mappedOrgId = inboxOrgMapping[inboxId.toString()];
      const organizationId = mappedOrgId || defaultOrgId;

      if (!mappedOrgId) {
        unmappedInboxes.push({
          id: inboxId,
          name: inbox.name,
          channel_type: inbox.channel_type,
        });
      }

      try {
        const result = await this.syncService.syncConversationsForOrg(
          inboxId,
          organizationId,
          options,
        );
        totalConversations += result.synced || 0;
        results.push({
          inboxId,
          inboxName: inbox.name,
          channelType: inbox.channel_type,
          organizationId,
          mapped: !!mappedOrgId,
          ...result,
        });
      } catch (error: any) {
        this.logger.error(`Failed to sync inbox ${inboxId} (${inbox.name}):`, error);
        results.push({
          inboxId,
          inboxName: inbox.name,
          channelType: inbox.channel_type,
          success: false,
          error: error.message,
          synced: 0,
          errors: 0,
        });
      }
    }

    // Complete sync executions
    for (const [orgId, execId] of orgExecutions) {
      try {
        const orgErrors = results.filter((r) => r.organizationId === orgId && !r.success);
        if (orgErrors.length > 0) {
          await this.historyService.failSyncExecution(
            execId,
            orgErrors.map((e) => e.error || 'Unknown'),
          );
        } else {
          await this.historyService.completeSyncExecution(execId, {
            conversationsSync: totalConversations,
            messagesSync: totalMessages,
          });
        }
      } catch (e) {
        this.logger.warn(`Failed to complete sync execution for org ${orgId}: ${e}`);
      }
    }

    return {
      success: true,
      totalInboxes: allInboxes.length,
      mappedInboxes: allInboxes.length - unmappedInboxes.length,
      unmappedInboxes: unmappedInboxes.length,
      unmappedInboxesList: unmappedInboxes,
      inboxes: results,
      totalSynced: results.reduce((sum, r) => sum + (r.synced || 0), 0),
      totalErrors: results.reduce((sum, r) => sum + (r.errors || 0), 0),
    };
  }
}
