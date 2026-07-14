import { IsOptional, IsString } from 'class-validator';

export class ResolveEscalationDto {
  @IsOptional()
  @IsString()
  resolutionNote?: string;
}
