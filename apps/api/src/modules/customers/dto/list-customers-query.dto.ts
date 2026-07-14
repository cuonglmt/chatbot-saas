import { IsOptional, IsString, IsIn, IsUUID, IsBoolean, Min, Max } from 'class-validator';
import { Type, Transform } from 'class-transformer';

export class ListCustomersQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(['strategic', 'key', 'medium', 'small'])
  tier?: string;

  @IsOptional()
  @IsUUID()
  asmId?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true')
  @IsBoolean()
  isVip?: boolean;

  @IsOptional()
  @Type(() => Number)
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}
