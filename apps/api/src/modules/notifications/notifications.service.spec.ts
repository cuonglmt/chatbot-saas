import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsService } from './notifications.service';
import { PrismaService } from '../../common/services/prisma.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let prisma: any;
  const orgId = 'org-1';

  beforeEach(async () => {
    const mod: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        {
          provide: PrismaService,
          useValue: {
            notification: {
              findFirst: jest.fn(),
              create: jest.fn(),
              createMany: jest.fn(),
              count: jest.fn(),
              findMany: jest.fn(),
              updateMany: jest.fn(),
            },
          },
        },
      ],
    }).compile();
    service = mod.get(NotificationsService);
    prisma = mod.get(PrismaService);
  });

  it('creates a notification when none exists in the dedupe window', async () => {
    prisma.notification.findFirst.mockResolvedValue(null);
    await service.emit(orgId, {
      type: 'sla_breached',
      title: 'X',
      entityType: 'ticket',
      entityId: 't-1',
    });
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
  });

  it('skips creation when a recent duplicate exists (no spam)', async () => {
    prisma.notification.findFirst.mockResolvedValue({ id: 'existing' });
    await service.emit(orgId, {
      type: 'sla_breached',
      title: 'X',
      entityType: 'ticket',
      entityId: 't-1',
    });
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it('emitMany dedupes by (entityId, type, userId) and creates only the rest', async () => {
    // ticket t-1 already has an sla_at_risk for asm-1 → suppressed; t-2 is fresh → created.
    prisma.notification.findMany.mockResolvedValue([
      { entityId: 't-1', type: 'sla_at_risk', userId: 'asm-1' },
    ]);
    const res = await service.emitMany([
      { organizationId: orgId, userId: 'asm-1', type: 'sla_at_risk', title: 'A', entityType: 'ticket', entityId: 't-1' },
      { organizationId: orgId, userId: 'asm-2', type: 'sla_at_risk', title: 'B', entityType: 'ticket', entityId: 't-2' },
    ]);
    expect(res.created).toBe(1);
    const created = prisma.notification.createMany.mock.calls[0][0].data;
    expect(created).toHaveLength(1);
    expect(created[0].entityId).toBe('t-2');
  });

  it('emitMany suppresses a per-user dup but allows a different-user broadcast for same ticket+type', async () => {
    prisma.notification.findMany.mockResolvedValue([
      { entityId: 't-1', type: 'sla_breached', userId: 'asm-1' },
    ]);
    const res = await service.emitMany([
      { organizationId: orgId, userId: 'asm-1', type: 'sla_breached', title: 'dup', entityType: 'ticket', entityId: 't-1' },
      { organizationId: orgId, userId: null, type: 'sla_breached', title: 'broadcast', entityType: 'ticket', entityId: 't-1' },
    ]);
    expect(res.created).toBe(1); // the userId=null broadcast survives
  });

  it('lists own + broadcast notifications for a user', async () => {
    prisma.notification.findMany.mockResolvedValue([]);
    await service.list(orgId, 'user-1', { unread: true });
    const where = prisma.notification.findMany.mock.calls[0][0].where;
    expect(where.organizationId).toBe(orgId);
    expect(where.OR).toEqual([{ userId: 'user-1' }, { userId: null }]);
    expect(where.readAt).toBeNull();
  });
});
