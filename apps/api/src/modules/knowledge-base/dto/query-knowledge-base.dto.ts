import { IsOptional, IsEnum, IsString, IsInt, Min, Max, IsArray } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ProcessingStatus } from './update-knowledge-base.dto';
import { KnowledgeContentType, KnowledgeSourceType } from './create-knowledge-base.dto';

export class QueryKnowledgeBaseDto {
  @ApiPropertyOptional({ enum: ProcessingStatus, example: ProcessingStatus.INDEXED })
  @IsOptional()
  @IsEnum(ProcessingStatus)
  status?: ProcessingStatus;

  @ApiPropertyOptional({ enum: KnowledgeContentType, example: KnowledgeContentType.TEXT })
  @IsOptional()
  @IsEnum(KnowledgeContentType)
  contentType?: KnowledgeContentType;

  @ApiPropertyOptional({ enum: KnowledgeSourceType, example: KnowledgeSourceType.MANUAL })
  @IsOptional()
  @IsEnum(KnowledgeSourceType)
  sourceType?: KnowledgeSourceType;

  @ApiPropertyOptional({ example: 'customer-service' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ example: ['return', 'policy'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsString()
  departmentId?: string;

  @ApiPropertyOptional({ example: 25, minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number = 25;

  @ApiPropertyOptional({ example: 0, minimum: 0, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  offset?: number = 0;

  @ApiPropertyOptional({ example: 'return policy' })
  @IsOptional()
  @IsString()
  search?: string;
}
