import { DepartmentResponseDto } from '../dto/department-response.dto';

export interface PaginatedDepartments {
  data: DepartmentResponseDto[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}
