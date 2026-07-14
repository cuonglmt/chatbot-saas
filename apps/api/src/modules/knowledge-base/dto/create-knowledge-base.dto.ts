import { IsString, IsOptional, IsEnum, IsArray, IsUUID, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum KnowledgeContentType {
  TEXT = 'text',
  FILE = 'file',
  URL = 'url',
}

export enum KnowledgeSourceType {
  MANUAL = 'manual',
  NOTION = 'notion',
  LEARNED = 'learned',
  UPLOAD = 'upload',
}

export enum KnowledgeVisibility {
  ORGANIZATION = 'organization',
  DEPARTMENT = 'department',
  PRIVATE = 'private',
  CUSTOMER = 'customer',
}

export class CreateKnowledgeBaseDto {
  @ApiProperty({ example: 'Product Return Policy', maxLength: 500 })
  @IsString()
  @MaxLength(500)
  title!: string;

  @ApiProperty({ example: 'Customers can return products within 30 days...' })
  @IsString()
  content!: string;

  @ApiProperty({ enum: KnowledgeContentType, example: KnowledgeContentType.TEXT })
  @IsEnum(KnowledgeContentType)
  contentType!: KnowledgeContentType;

  @ApiPropertyOptional({ example: 'vi', maxLength: 10, default: 'vi' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string = 'vi';

  @ApiProperty({ enum: KnowledgeSourceType, example: KnowledgeSourceType.MANUAL })
  @IsEnum(KnowledgeSourceType)
  sourceType!: KnowledgeSourceType;

  @ApiPropertyOptional({ example: 'https://example.com/docs' })
  @IsOptional()
  @IsString()
  sourceUrl?: string;

  @ApiPropertyOptional({ example: '/uploads/docs/policy.pdf' })
  @IsOptional()
  @IsString()
  sourceFilePath?: string;

  @ApiPropertyOptional({ example: 'customer-service' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ example: ['return', 'policy', 'refund'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({
    enum: KnowledgeVisibility,
    example: KnowledgeVisibility.ORGANIZATION,
    default: KnowledgeVisibility.ORGANIZATION,
  })
  @IsOptional()
  @IsEnum(KnowledgeVisibility)
  visibility?: KnowledgeVisibility = KnowledgeVisibility.ORGANIZATION;

  @ApiPropertyOptional({ example: ['admin', 'agent'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedRoles?: string[];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Customer ID for customer-scoped KB entries',
  })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ example: { source: 'imported', version: '1.0' } })
  @IsOptional()
  metadata?: Record<string, any>;
}
