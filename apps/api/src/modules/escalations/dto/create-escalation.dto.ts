import { IsUUID, IsString, IsOptional, IsIn } from 'class-validator';
import { EscalationReason } from '../escalation-reason.enum';

export class CreateEscalationDto {
  @IsUUID()
  ticketId!: string;

  @IsIn(Object.values(EscalationReason))
  reason!: string;

  @IsOptional()
  @IsString()
  reasonDetail?: string;
}
