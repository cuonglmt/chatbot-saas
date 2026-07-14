import { PartialType } from '@nestjs/swagger';
import { IsOptional, IsEnum, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { CreateKnowledgeBaseDto } from './create-knowledge-base.dto';

export enum ProcessingStatus {
  DRAFT = 'draft',
  PROCESSING = 'processing',
  INDEXED = 'indexed',
  FAILED = 'failed',
}

export class UpdateKnowledgeBaseDto extends PartialType(CreateKnowledgeBaseDto) {
  @ApiPropertyOptional({ enum: ProcessingStatus, example: ProcessingStatus.INDEXED })
  @IsOptional()
  @IsEnum(ProcessingStatus)
  processingStatus?: ProcessingStatus;

  @ApiPropertyOptional({ example: 'Failed to process document: timeout' })
  @IsOptional()
  @IsString()
  errorMessage?: string;
}
