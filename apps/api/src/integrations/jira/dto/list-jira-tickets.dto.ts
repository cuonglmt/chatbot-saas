import { IsOptional, IsString, IsInt, Min, Max, IsIn } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ListJiraTicketsDto {
  @ApiPropertyOptional({
    description: 'Page number (1-indexed)',
    default: 1,
    minimum: 1,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Number of items per page',
    default: 20,
    minimum: 1,
    maximum: 100,
    example: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    description: 'Filter by ticket status',
    example: 'open',
    enum: ['open', 'in progress', 'done', 'closed'],
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    description: 'Filter by conversation ID',
    example: 'conv-uuid-123',
  })
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiPropertyOptional({
    description: 'Filter by customer name (partial match, case-insensitive)',
    example: 'John',
  })
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional({
    description: 'Field to sort by',
    enum: [
      'timeRaised',
      'timeResponse',
      'timeCompleted',
      'createdAt',
      'updatedAt',
      'priority',
      'customerName',
      'slaBreachAt',
    ],
    default: 'timeRaised',
    example: 'timeRaised',
  })
  @IsOptional()
  @IsIn([
    'timeRaised',
    'timeResponse',
    'timeCompleted',
    'createdAt',
    'updatedAt',
    'priority',
    'customerName',
    'slaBreachAt',
  ])
  sortBy?: string = 'timeRaised';

  @ApiPropertyOptional({
    description: 'Sort order',
    enum: ['asc', 'desc'],
    default: 'desc',
    example: 'desc',
  })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'desc';

  @ApiPropertyOptional({ description: 'Filter by module (COS, STM, SWM)', example: 'COS' })
  @IsOptional()
  @IsString()
  module?: string;

  @ApiPropertyOptional({
    description: 'Filter by priority (exact match)',
    enum: ['Highest', 'High', 'Medium', 'Low', 'Lowest'],
    example: 'High',
  })
  @IsOptional()
  @IsString()
  priority?: string;

  @ApiPropertyOptional({ description: 'Filter by issue category', example: 'Bug' })
  @IsOptional()
  @IsString()
  issueCategory?: string;

  @ApiPropertyOptional({ description: 'Filter by ASM user ID' })
  @IsOptional()
  @IsString()
  asmId?: string;

  @ApiPropertyOptional({ description: 'Filter by customer ID' })
  @IsOptional()
  @IsString()
  customerId?: string;

  @ApiPropertyOptional({
    description: 'Filter by SLA risk level',
    enum: ['on_track', 'at_risk', 'breached'],
  })
  @IsOptional()
  @IsIn(['on_track', 'at_risk', 'breached'])
  slaRisk?: string;

  @ApiPropertyOptional({ description: 'Search ticket key, summary, or customer name' })
  @IsOptional()
  @IsString()
  search?: string;
}
