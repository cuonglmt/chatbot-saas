import { IsOptional, IsInt, Min, Max, IsUUID, IsString, IsArray, IsNumber } from 'class-validator';
import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';

export class VectorSearchQueryDto {
  @ApiProperty({
    description: 'Query text to search for (will be embedded)',
    example: 'How do I return a product?',
  })
  @IsString()
  query!: string;

  @ApiPropertyOptional({
    description: 'Number of results to return',
    example: 10,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  topK?: number;

  @ApiPropertyOptional({
    description: 'Minimum similarity score (0-1)',
    example: 0.7,
    minimum: 0,
    maximum: 1,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  minSimilarity?: number;

  @ApiPropertyOptional({
    description: 'Filter by department ID',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({
    description: 'Filter by category',
    example: 'return-policy',
  })
  @IsOptional()
  @IsString()
  category?: string;
}

export class EmbeddingSearchQueryDto {
  @ApiProperty({
    description: '1024-dimensional embedding vector',
    type: [Number],
    example: [0.1, 0.2, 0.3],
  })
  @IsArray()
  @IsNumber({}, { each: true })
  embedding!: number[];

  @ApiPropertyOptional({
    description: 'Number of results to return',
    example: 10,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  topK?: number;

  @ApiPropertyOptional({
    description: 'Minimum similarity score (0-1)',
    example: 0.7,
    minimum: 0,
    maximum: 1,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  minSimilarity?: number;

  @ApiPropertyOptional({
    description: 'Filter by department ID',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({
    description: 'Filter by category',
    example: 'return-policy',
  })
  @IsOptional()
  @IsString()
  category?: string;
}
