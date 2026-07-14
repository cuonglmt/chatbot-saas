import { Injectable, Logger } from '@nestjs/common';
import { JiraTicketService, CreateJiraTicketDto } from './jira-ticket.service';
import { BatchCreateResult } from './dto/batch-create-tickets.dto';

/**
 * Service for batch processing Jira tickets
 * Handles bulk ticket creation with error handling and reporting
 */
@Injectable()
export class JiraBatchService {
  private readonly logger = new Logger(JiraBatchService.name);

  constructor(private readonly jiraTicketService: JiraTicketService) {}

  /**
   * Create multiple tickets in batch
   * Processes each ticket individually to ensure partial success
   */
  async batchCreate(
    organizationId: string,
    tickets: CreateJiraTicketDto[],
    userId: string,
  ): Promise<BatchCreateResult> {
    this.logger.log(`Processing batch of ${tickets.length} tickets for org ${organizationId}`);

    const result: BatchCreateResult = {
      total: tickets.length,
      created: 0,
      failed: 0,
      errors: [],
      tickets: [],
    };

    // Process tickets sequentially to avoid rate limiting
    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];

      try {
        this.logger.debug(`Creating ticket ${i + 1}/${tickets.length}: ${ticket.summary}`);

        const created = await this.jiraTicketService.create(organizationId, ticket, userId);

        result.created++;
        result.tickets.push({
          index: i,
          jiraIssueKey: created.jiraIssueKey,
          ticketId: created.id,
        });

        this.logger.debug(`Ticket ${i + 1} created: ${created.jiraIssueKey}`);
      } catch (error: any) {
        this.logger.error(`Failed to create ticket ${i + 1}:`, error.message);

        result.failed++;
        result.errors.push({
          index: i,
          ticket: {
            summary: ticket.summary,
            customerName: ticket.customerName,
          },
          error: error.message || 'Unknown error',
        });
      }
    }

    this.logger.log(
      `Batch complete: ${result.created}/${result.total} created, ${result.failed} failed`,
    );

    return result;
  }

  /**
   * Get batch statistics
   */
  async getBatchStats(organizationId: string): Promise<{
    totalTickets: number;
    recentBatches: number;
    avgBatchSize: number;
  }> {
    // Placeholder for batch statistics
    // Can be enhanced to track batch metadata
    return {
      totalTickets: 0,
      recentBatches: 0,
      avgBatchSize: 0,
    };
  }
}
