import { IsOptional, IsUUID, IsDateString } from 'class-validator';

export class WorkloadQueryDto {
  @IsOptional()
  @IsUUID()
  asmId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
