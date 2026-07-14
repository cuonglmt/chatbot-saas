import { IsOptional, IsEnum, IsString, IsInt, Min, Max, IsUUID } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ListKnowledgeBaseDto {
  @ApiPropertyOptional({ example: 1, minimum: 1, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  pageSize?: number = 20;

  @ApiPropertyOptional({ example: 'return policy' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: ['draft', 'processing', 'indexed', 'failed'], example: 'indexed' })
  @IsOptional()
  @IsEnum(['draft', 'processing', 'indexed', 'failed'])
  status?: string;

  @ApiPropertyOptional({ example: 'customer-service' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsString()
  departmentId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filter by customer ID (also enables customer-visibility KB)',
  })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}
