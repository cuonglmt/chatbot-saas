import { IsOptional, IsUUID, IsIn, IsString, Min, Max } from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { EscalationReason } from '../escalation-reason.enum';

export class ListEscalationsQueryDto {
  @IsOptional()
  @IsUUID()
  ticketId?: string;

  @IsOptional()
  @IsUUID()
  asmId?: string;

  @IsOptional()
  @IsIn(Object.values(EscalationReason))
  reason?: string;

  @IsOptional()
  @IsString()
  resolved?: string; // 'true' or 'false'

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
