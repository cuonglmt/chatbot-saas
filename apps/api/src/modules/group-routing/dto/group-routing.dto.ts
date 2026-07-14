import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class CreateGroupRoutingDto {
  @IsString()
  zaloGroupId!: string;

  @IsOptional()
  @IsString()
  groupName?: string;

  @IsOptional()
  @IsString()
  system?: string;

  /** Jira accountId to assign as PIC for tickets from this group. */
  @IsOptional()
  @IsString()
  jiraPicId?: string;

  /** Internal ASM user id (empty string clears it). */
  @IsOptional()
  @IsString()
  asmUserId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateGroupRoutingDto {
  @IsOptional()
  @IsString()
  groupName?: string;

  @IsOptional()
  @IsString()
  system?: string;

  @IsOptional()
  @IsString()
  jiraPicId?: string;

  @IsOptional()
  @IsString()
  asmUserId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
