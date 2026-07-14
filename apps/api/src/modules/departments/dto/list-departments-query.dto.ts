import { IsOptional, IsString, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class ListDepartmentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @IsOptional()
  @IsString()
  search?: string;
}
