import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

export interface AuditLogEntry {
  userId: string;
  organizationId: string;
  action:
    | 'USER_CREATED'
    | 'USER_UPDATED'
    | 'USER_DELETED'
    | 'ROLE_CHANGED'
    | 'PASSWORD_CHANGED'
    | 'DEPARTMENT_CREATED'
    | 'DEPARTMENT_UPDATED'
    | 'DEPARTMENT_DELETED'
    | 'KB_CREATED'
    | 'KB_UPDATED'
    | 'KB_DELETED'
    | 'KB_STATUS_CHANGED'
    | 'KB_VISIBILITY_CHANGED'
    | 'JIRA_TICKET_CREATED'
    | 'JIRA_TICKET_UPDATED'
    | 'JIRA_TICKET_DELETED'
    | 'JIRA_SYNC_PERFORMED'
    | 'CUSTOMER_CREATED'
    | 'CUSTOMER_UPDATED'
    | 'CUSTOMER_DELETED'
    | 'CUSTOMER_ASM_ASSIGNED'
    | 'ESCALATION_CREATED'
    | 'ESCALATION_RESOLVED';
  entityType: string;
  entityId: string;
  changes?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class AuditLogService {
  constructor(private prisma: PrismaService) {}

  async log(entry: AuditLogEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        userId: entry.userId,
        organizationId: entry.organizationId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        changes: entry.changes || undefined,
        ipAddress: entry.ipAddress || undefined,
        userAgent: entry.userAgent || undefined,
      },
    });
  }

  async getEntityLogs(organizationId: string, entityType: string, entityId: string, limit = 50) {
    return this.prisma.auditLog.findMany({
      where: {
        organizationId,
        entityType,
        entityId,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async getUserLogs(organizationId: string, userId: string, limit = 50) {
    return this.prisma.auditLog.findMany({
      where: {
        organizationId,
        userId,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
