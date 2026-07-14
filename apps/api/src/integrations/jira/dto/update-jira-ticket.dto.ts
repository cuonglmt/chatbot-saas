import { IsString, IsOptional, IsDateString, IsObject, IsUUID, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';

export class UpdateJiraTicketDto {
  @ApiPropertyOptional({
    description: 'Updated ticket summary',
    example: 'Customer inquiry about enterprise pricing - RESOLVED',
    maxLength: 255,
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Transform(({ value }) => value?.trim())
  summary?: string;

  @ApiPropertyOptional({
    description: 'Updated ticket description',
    example: 'Customer received pricing information via email. Issue resolved.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32767)
  @Transform(({ value }) => value?.trim())
  description?: string;

  @ApiPropertyOptional({
    description: 'Updated priority level',
    example: 'High',
    enum: ['Highest', 'High', 'Medium', 'Low', 'Lowest'],
  })
  @IsOptional()
  @IsString()
  priority?: string;

  @ApiPropertyOptional({
    description: 'Updated ticket status',
    example: 'in progress',
    enum: ['open', 'in progress', 'done', 'closed'],
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    description: 'Updated assignee user ID',
    example: 'user-uuid-999',
  })
  @IsOptional()
  @IsString()
  assigneeId?: string;

  @ApiPropertyOptional({
    description: 'Updated PIC Jira account ID',
    example: 'jira-agent-999xyz',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  picIdJira?: string;

  @ApiPropertyOptional({
    description: 'Timestamp when first response was sent',
    example: '2026-05-17T10:30:00Z',
  })
  @IsOptional()
  @IsDateString()
  timeResponse?: string;

  @ApiPropertyOptional({
    description: 'Timestamp when ticket was completed',
    example: '2026-05-17T15:00:00Z',
  })
  @IsOptional()
  @IsDateString()
  timeCompleted?: string;

  @ApiPropertyOptional({
    description: 'Additional metadata updates',
    example: { resolvedBy: 'agent-1', resolutionNotes: 'Sent pricing PDF' },
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;

  @ApiPropertyOptional({ description: 'Customer ID (internal)', example: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ description: 'ASM user ID', example: 'uuid' })
  @IsOptional()
  @IsUUID()
  asmId?: string;

  @ApiPropertyOptional({ description: 'System module', example: 'COS' })
  @IsOptional()
  @IsString()
  module?: string;

  @ApiPropertyOptional({ description: 'Issue category', example: 'Bug' })
  @IsOptional()
  @IsString()
  issueCategory?: string;

  @ApiPropertyOptional({ description: 'Issue sub-category', example: 'Sync' })
  @IsOptional()
  @IsString()
  issueSubCategory?: string;
}
