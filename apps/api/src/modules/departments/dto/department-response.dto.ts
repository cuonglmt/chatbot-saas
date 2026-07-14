export class DepartmentResponseDto {
  id!: string;
  name!: string;
  slug!: string;
  settings!: any;
  canAccessSharedKb!: boolean;
  organizationId!: string;
  createdAt!: Date;
}
