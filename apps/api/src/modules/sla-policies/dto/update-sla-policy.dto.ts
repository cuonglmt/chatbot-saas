import { IsString, IsBoolean, IsInt, IsOptional, Min, IsObject, MinLength, IsIn } from 'class-validator';

export class UpdateSlaPolicyDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtCritical?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtHigh?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtMedium?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  frtLow?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtCritical?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtHigh?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtMedium?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  rtLow?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  agentResponseTime?: number;

  @IsOptional()
  @IsIn(['business', 'calendar'])
  clockMode?: string;

  @IsOptional()
  @IsObject()
  afterHoursTargets?: Record<string, any>;

  @IsOptional()
  @IsObject()
  businessHours?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  autoEscalateBeforeBreach?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  escalateBufferMinutes?: number;

  @IsOptional()
  @IsObject()
  alertConfig?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  alertsEnabled?: boolean;
}
