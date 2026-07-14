import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';

export interface EmitNotificationParams {
  userId?: string | null; // null/undefined → broadcast to whole org
  type: string; // 'sla_at_risk' | 'sla_breached' | 'escalation'
  severity?: 'info' | 'warning' | 'critical';
  title: string;
  body?: string | null;
  entityType?: string | null; // 'ticket'
  entityId?: string | null;
  metadata?: Record<string, any>;
  /** Skip if a notification with the same (entityId, type) was created within this many hours. */
  dedupeWindowHours?: number;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Create an in-app notification. Idempotent within dedupeWindowHours for the same
   * (organization, entityId, type) so the 10-minute SLA cron does not spam — callers
   * normally only invoke this when a ticket's risk state actually changes, this is a
   * second line of defence (e.g. after a restart).
   */
  async emit(organizationId: string, params: EmitNotificationParams): Promise<void> {
    const window = params.dedupeWindowHours ?? 24;

    if (params.entityId && window > 0) {
      const since = new Date(Date.now() - window * 3600 * 1000);
      const existing = await this.prisma.notification.findFirst({
        where: {
          organizationId,
          entityId: params.entityId,
          type: params.type,
          // Dedupe per recipient: an ASM-targeted alert must not suppress a later
          // org-wide broadcast for the same ticket (P-review #8).
          userId: params.userId ?? null,
          createdAt: { gte: since },
        },
        select: { id: true },
      });
      if (existing) {
        this.logger.debug(`Notification deduped: ${params.type} for ${params.entityId}`);
        return;
      }
    }

    await this.prisma.notification.create({
      data: {
        organizationId,
        userId: params.userId ?? null,
        type: params.type,
        severity: params.severity ?? 'warning',
        title: params.title,
        body: params.body ?? null,
        entityType: params.entityType ?? null,
        entityId: params.entityId ?? null,
        metadata: params.metadata ?? {},
      },
    });
  }

  /**
   * Batched emit for the SLA cron: dedupes a whole batch with ONE findMany + ONE createMany
   * instead of a findFirst+create per ticket (P-review #6). Dedupe key is
   * (entityId, type, userId) within a 24h window, matching emit().
   */
  async emitMany(
    items: Array<EmitNotificationParams & { organizationId: string }>,
  ): Promise<{ created: number }> {
    if (items.length === 0) return { created: 0 };

    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const entityIds = [...new Set(items.map((i) => i.entityId).filter((x): x is string => !!x))];

    const key = (e?: string | null, t?: string, u?: string | null) => `${e}|${t}|${u ?? 'null'}`;

    const seen = new Set<string>();
    if (entityIds.length > 0) {
      const existing = await this.prisma.notification.findMany({
        where: { entityId: { in: entityIds }, createdAt: { gte: since } },
        select: { entityId: true, type: true, userId: true },
      });
      for (const e of existing) seen.add(key(e.entityId, e.type, e.userId));
    }

    const toCreate: Array<EmitNotificationParams & { organizationId: string }> = [];
    for (const i of items) {
      // entity-less notifications are never deduped; entity-bound ones dedupe by key.
      if (i.entityId) {
        const k = key(i.entityId, i.type, i.userId ?? null);
        if (seen.has(k)) continue;
        seen.add(k); // also dedupe duplicates within this same batch
      }
      toCreate.push(i);
    }

    if (toCreate.length === 0) return { created: 0 };

    await this.prisma.notification.createMany({
      data: toCreate.map((i) => ({
        organizationId: i.organizationId,
        userId: i.userId ?? null,
        type: i.type,
        severity: i.severity ?? 'warning',
        title: i.title,
        body: i.body ?? null,
        entityType: i.entityType ?? null,
        entityId: i.entityId ?? null,
        metadata: i.metadata ?? {},
      })),
    });
    return { created: toCreate.length };
  }

  /** Notifications visible to a user: their own + org-wide broadcasts (userId = null). */
  private visibilityWhere(organizationId: string, userId: string) {
    return {
      organizationId,
      OR: [{ userId }, { userId: null }],
    };
  }

  async list(
    organizationId: string,
    userId: string,
    opts: { unread?: boolean; limit?: number } = {},
  ) {
    const where: Record<string, any> = this.visibilityWhere(organizationId, userId);
    if (opts.unread) where.readAt = null;

    return this.prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(opts.limit ?? 20, 100),
    });
  }

  async unreadCount(organizationId: string, userId: string): Promise<{ count: number }> {
    const count = await this.prisma.notification.count({
      where: { ...this.visibilityWhere(organizationId, userId), readAt: null },
    });
    return { count };
  }

  /** Mark one notification read (only if it belongs to this user/org). */
  async markRead(organizationId: string, userId: string, id: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { id, ...this.visibilityWhere(organizationId, userId), readAt: null },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(organizationId: string, userId: string): Promise<{ updated: number }> {
    const res = await this.prisma.notification.updateMany({
      where: { ...this.visibilityWhere(organizationId, userId), readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: res.count };
  }
}
