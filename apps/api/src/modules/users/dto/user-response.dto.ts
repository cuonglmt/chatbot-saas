export class UserResponseDto {
  id!: string;
  email!: string;
  fullName!: string | null;
  role!: string;
  organizationId!: string;
  departmentId?: string | null;
  chatwootAgentId?: string | null;
  createdAt!: Date;
  lastActive?: Date | null;
}
