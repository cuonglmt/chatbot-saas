import { IsArray, ValidateNested, ArrayMinSize, ArrayMaxSize } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { CreateJiraTicketDto } from './create-jira-ticket.dto';

export class BatchCreateTicketsDto {
  @ApiProperty({
    description: 'Array of tickets to create (max 50 per batch)',
    type: [CreateJiraTicketDto],
    example: [
      {
        customerName: 'Customer A',
        customerIdJira: 'jira-customer-1',
        summary: 'Issue 1',
        description: 'Description 1',
        priority: 'High',
        picIdJira: 'jira-agent-1',
      },
      {
        customerName: 'Customer B',
        customerIdJira: 'jira-customer-2',
        summary: 'Issue 2',
        description: 'Description 2',
        priority: 'Medium',
        picIdJira: 'jira-agent-2',
      },
    ],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateJiraTicketDto)
  @ArrayMinSize(1, { message: 'At least one ticket is required' })
  @ArrayMaxSize(50, { message: 'Maximum 50 tickets per batch' })
  tickets!: CreateJiraTicketDto[];
}

export interface BatchCreateResult {
  total: number;
  created: number;
  failed: number;
  errors: Array<{
    index: number;
    ticket: Partial<CreateJiraTicketDto>;
    error: string;
  }>;
  tickets: Array<{
    index: number;
    jiraIssueKey: string;
    ticketId: string;
  }>;
}
