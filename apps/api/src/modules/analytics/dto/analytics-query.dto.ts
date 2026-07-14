import { IsOptional, IsUUID, IsIn, IsInt, Min, Max, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class AnalyticsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;

  @IsOptional()
  @IsUUID()
  asmId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  module?: string;

  @IsOptional()
  @IsIn(['strategic', 'key', 'medium', 'small'])
  tier?: string;

  @IsOptional()
  @IsIn(['critical', 'high', 'medium', 'low'])
  priority?: string;
}
