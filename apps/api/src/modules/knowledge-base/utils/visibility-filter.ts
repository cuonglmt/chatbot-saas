import { Prisma } from '@prisma/client';

export interface VisibilityContext {
  userId: string;
  userRole: string;
  departmentId?: string;
  organizationId: string;
  customerId?: string;
}

export class VisibilityFilter {
  static buildWhere(context: VisibilityContext): Prisma.KnowledgeBaseWhereInput {
    const { userId, userRole, departmentId, organizationId, customerId } = context;

    const baseWhere: Prisma.KnowledgeBaseWhereInput = {
      organizationId,
      isActive: true,
    };

    // Admin has full access
    if (userRole === 'admin') {
      return baseWhere;
    }

    // Non-admin: apply visibility rules
    return {
      ...baseWhere,
      OR: [
        { visibility: 'organization' },
        ...(departmentId ? [{ visibility: 'department', departmentId }] : []),
        { visibility: 'private', createdBy: userId },
        ...(customerId ? [{ visibility: 'customer', customerId }] : []),
      ],
    };
  }

  static canAccess(
    document: {
      visibility: string;
      departmentId?: string | null;
      customerId?: string | null;
      createdBy?: string | null;
      organizationId: string;
    },
    context: VisibilityContext,
  ): boolean {
    if (document.organizationId !== context.organizationId) return false;
    if (context.userRole === 'admin') return true;
    if (document.visibility === 'organization') return true;
    if (
      document.visibility === 'department' &&
      context.departmentId &&
      document.departmentId === context.departmentId
    )
      return true;
    if (document.visibility === 'private' && document.createdBy === context.userId) return true;
    if (
      document.visibility === 'customer' &&
      context.customerId &&
      document.customerId === context.customerId
    )
      return true;
    return false;
  }

  static canUpdate(
    document: { visibility: string; createdBy?: string | null; organizationId: string },
    context: VisibilityContext,
  ): boolean {
    if (context.userRole === 'admin') return true;
    if (context.userRole === 'agent') {
      return this.canAccess(document as any, context) && document.createdBy === context.userId;
    }
    return false;
  }

  static canDelete(document: { createdBy?: string | null }, context: VisibilityContext): boolean {
    return context.userRole === 'admin' || document.createdBy === context.userId;
  }
}
