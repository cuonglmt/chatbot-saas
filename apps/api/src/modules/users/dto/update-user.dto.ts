import { IsOptional, IsString, IsEnum, IsEmail } from 'class-validator';

export class UpdateUserDto {
  // NOTE: Email updates allowed but should implement verification flow in future
  // TODO: Add email verification flow before actually changing email
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsEnum(['admin', 'agent', 'viewer'])
  role?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  chatwootAgentId?: string;
}
