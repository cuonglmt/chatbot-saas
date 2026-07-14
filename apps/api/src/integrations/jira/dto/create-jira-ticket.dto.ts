import {
  IsString,
  IsOptional,
  IsNotEmpty,
  IsArray,
  IsObject,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { SYSTEM_SELECTORS } from '@/common/system-codes';

export class CreateJiraTicketDto {
  @ApiPropertyOptional({
    description: 'Jira project key to create ticket in',
    example: 'AM',
  })
  @IsOptional()
  @IsString()
  projectKey?: string;

  @ApiPropertyOptional({
    description: 'Conversation ID that triggered this ticket',
    example: 'conv-uuid-123',
  })
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiProperty({
    description: 'Customer name',
    example: 'John Doe',
    maxLength: 255,
  })
  @IsNotEmpty({ message: 'Customer name is required' })
  @IsString()
  @MaxLength(255)
  @Transform(({ value }) => value?.trim())
  customerName!: string;

  @ApiProperty({
    description: 'Customer Jira account ID',
    example: 'jira-user-123abc',
  })
  @IsNotEmpty({ message: 'Customer Jira ID is required' })
  @IsString()
  @MaxLength(100)
  customerIdJira!: string;

  @ApiProperty({
    description: 'Ticket summary/title',
    example: 'Customer inquiry about enterprise pricing',
    maxLength: 255,
  })
  @IsNotEmpty({ message: 'Summary is required' })
  @IsString()
  @MaxLength(255)
  @Transform(({ value }) => value?.trim())
  summary!: string;

  @ApiPropertyOptional({
    description: 'Detailed description of the issue',
    example: 'Customer asked about enterprise pricing options and volume discounts...',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32767)
  @Transform(({ value }) => value?.trim())
  description?: string;

  @ApiProperty({
    description: 'Priority level',
    example: 'Medium',
    enum: ['Highest', 'High', 'Medium', 'Low', 'Lowest'],
  })
  @IsNotEmpty({ message: 'Priority is required' })
  @IsString()
  priority!: string;

  @ApiPropertyOptional({
    description: 'Jira issue type',
    example: 'Task',
    default: 'Task',
  })
  @IsOptional()
  @IsString()
  issueType?: string;

  @ApiProperty({
    description: 'PIC (Person In Charge) Jira account ID',
    example: 'jira-agent-456xyz',
  })
  @IsNotEmpty({ message: 'PIC Jira ID is required' })
  @IsString()
  @MaxLength(100)
  picIdJira!: string;

  @ApiPropertyOptional({
    description: 'Assignee user ID from internal database',
    example: 'user-uuid-789',
  })
  @IsOptional()
  @IsString()
  assigneeId?: string;

  @ApiPropertyOptional({
    description: 'Jira labels for categorization',
    example: ['chatbot', 'support', 'urgent'],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  labels?: string[];

  @ApiPropertyOptional({
    description: 'Additional metadata in JSON format',
    example: { source: 'webchat', language: 'en', department: 'sales' },
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;

  // Custom Fields for Jira (from n8n workflow)
  @ApiPropertyOptional({
    description: 'Time when customer raised the issue',
    example: '2026-05-17T10:30:00Z',
  })
  @IsOptional()
  timeRaised?: Date;

  @ApiPropertyOptional({
    description: 'Time when agent/system responded',
    example: '2026-05-17T10:35:00Z',
  })
  @IsOptional()
  timeResponse?: Date;

  @ApiPropertyOptional({
    description: 'Time when issue was completed',
    example: '2026-05-17T11:00:00Z',
  })
  @IsOptional()
  timeCompleted?: Date;

  @ApiPropertyOptional({
    description: 'Team PIC ID (custom field)',
    example: '13097',
  })
  @IsOptional()
  @IsString()
  teamPicId?: string;

  @ApiPropertyOptional({
    description: 'Category ID (custom field)',
    example: '10998',
  })
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({
    description: 'Ticket type ID (custom field)',
    example: '12997',
  })
  @IsOptional()
  @IsString()
  ticketTypeId?: string;

  @ApiPropertyOptional({
    description: 'Start date (YYYY-MM-DD)',
    example: '2026-05-17',
  })
  @IsOptional()
  @IsString()
  startDate?: string;

  @ApiPropertyOptional({
    description: 'Due date (YYYY-MM-DD)',
    example: '2026-05-20',
  })
  @IsOptional()
  @IsString()
  dueDate?: string;

  @ApiPropertyOptional({ description: 'Customer ID (internal)', example: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ description: 'ASM (Account Service Manager) user ID', example: 'uuid' })
  @IsOptional()
  @IsUUID()
  asmId?: string;

  @ApiPropertyOptional({
    description: 'System module',
    example: 'COS',
    enum: [...SYSTEM_SELECTORS],
  })
  @IsOptional()
  @IsString()
  module?: string;

  @ApiPropertyOptional({
    description: 'Issue category',
    example: 'Bug',
    enum: ['Bug', 'Hướng dẫn', 'Yêu cầu', 'Khác'],
  })
  @IsOptional()
  @IsString()
  issueCategory?: string;

  @ApiPropertyOptional({
    description: 'Issue sub-category',
    example: 'Sync',
    enum: ['Logic', 'Sync', 'Data', 'Permission', 'Upload', 'API'],
  })
  @IsOptional()
  @IsString()
  issueSubCategory?: string;
}
