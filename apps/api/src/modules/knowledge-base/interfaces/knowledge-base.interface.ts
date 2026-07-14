import { KnowledgeBase } from '@prisma/client';

export interface PaginatedKnowledgeBase {
  data: KnowledgeBase[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}

export interface VisibilityContext {
  userId: string;
  userRole: string;
  departmentId?: string;
  organizationId: string;
  customerId?: string;
}
