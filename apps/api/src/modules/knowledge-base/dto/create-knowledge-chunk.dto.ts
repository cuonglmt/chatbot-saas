import { IsString, IsInt, IsUUID, IsOptional, Min, IsArray } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateKnowledgeChunkDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  knowledgeBaseId!: string;

  @ApiProperty({ example: 'Customers can return products within 30 days of purchase...' })
  @IsString()
  content!: string;

  @ApiProperty({ example: 0, minimum: 0 })
  @IsInt()
  @Min(0)
  chunkIndex!: number;

  @ApiProperty({ example: 0, minimum: 0 })
  @IsInt()
  @Min(0)
  startOffset!: number;

  @ApiProperty({ example: 500, minimum: 0 })
  @IsInt()
  @Min(0)
  endOffset!: number;

  @ApiPropertyOptional({ example: 120, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  tokenCount?: number;

  @ApiPropertyOptional({ example: { section: 'return-policy', page: 1 } })
  @IsOptional()
  metadata?: Record<string, any>;

  @ApiPropertyOptional({
    description: '1024-dimensional embedding vector',
    type: [Number],
    example: [0.1, 0.2, 0.3],
  })
  @IsOptional()
  @IsArray()
  embedding?: number[];
}
