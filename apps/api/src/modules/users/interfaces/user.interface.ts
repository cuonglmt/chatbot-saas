export interface UserPayload {
  userId: string;
  email: string;
  role: 'admin' | 'agent' | 'viewer';
  organizationId: string;
  departmentId?: string | null;
}

export interface PaginationMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: PaginationMeta;
}
