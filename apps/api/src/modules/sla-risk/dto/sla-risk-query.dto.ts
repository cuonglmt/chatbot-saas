import { IsOptional, IsUUID, IsIn, IsInt, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class SlaRiskQueryDto {
  @IsOptional()
  @IsUUID()
  asmId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsIn(['strategic', 'key', 'medium', 'small'])
  tier?: string;

  @IsOptional()
  @IsIn(['on_track', 'at_risk', 'breached'])
  riskLevel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
