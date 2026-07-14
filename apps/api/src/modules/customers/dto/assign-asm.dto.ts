import { IsUUID, IsNotEmpty } from 'class-validator';

export class AssignAsmDto {
  @IsUUID()
  @IsNotEmpty()
  asmId!: string;
}
