import { Prisma } from '@prisma/client';

export const USER_RESPONSE_SELECT = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  organizationId: true,
  departmentId: true,
  chatwootAgentId: true,
  createdAt: true,
  lastActive: true,
} satisfies Prisma.UserSelect;
