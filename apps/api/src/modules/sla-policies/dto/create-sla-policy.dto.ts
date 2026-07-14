import { IsString, IsBoolean, IsInt, IsOptional, Min, IsObject, MinLength, IsIn } from 'class-validator';

export class CreateSlaPolicyDto {
  @IsString()
  @MinLength(3)
  name!: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  // FRT targets (minutes)
  @IsInt()
  @Min(1)
  frtCritical!: number;

  @IsInt()
  @Min(1)
  frtHigh!: number;

  @IsInt()
  @Min(1)
  frtMedium!: number;

  @IsInt()
  @Min(1)
  frtLow!: number;

  // RT targets (minutes)
  @IsInt()
  @Min(1)
  rtCritical!: number;

  @IsInt()
  @Min(1)
  rtHigh!: number;

  @IsInt()
  @Min(1)
  rtMedium!: number;

  @IsInt()
  @Min(1)
  rtLow!: number;

  @IsInt()
  @Min(1)
  agentResponseTime!: number;

  // 'business' (legacy business-minutes accrual) | 'calendar' (wall-clock 24/7)
  @IsOptional()
  @IsIn(['business', 'calendar'])
  clockMode?: string;

  // Per-priority { frt: number | 'next_business_day', rt: number } applied when the ticket
  // is raised outside business hours. Validated structurally via validateAfterHoursTargets().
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

  // Customizable per-priority alert thresholds + state presentation + channels.
  // Validated structurally in SlaPoliciesService via validateAlertConfig().
  @IsOptional()
  @IsObject()
  alertConfig?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  alertsEnabled?: boolean;
}
