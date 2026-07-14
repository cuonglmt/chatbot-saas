import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { UserPasswordService } from './user-password.service';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';

/**
 * Tests that changePassword revokes all refresh tokens (so a password change kills
 * existing sessions) and validates the current password.
 */
describe('UserPasswordService.changePassword', () => {
  let service: UserPasswordService;
  let prisma: any;

  const userId = 'u-1';
  const orgId = 'org-1';
  let currentHash: string;

  beforeEach(async () => {
    currentHash = await bcrypt.hash('current-pass', 10);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserPasswordService,
        {
          provide: PrismaService,
          useValue: {
            user: { findFirst: jest.fn(), update: jest.fn() },
            refreshToken: { updateMany: jest.fn() },
          },
        },
        { provide: AuditLogService, useValue: { log: jest.fn() } },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('12') } },
      ],
    }).compile();

    service = module.get(UserPasswordService);
    prisma = module.get(PrismaService);
  });

  it('revokes all of the user’s refresh tokens after a successful change', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: userId, password: currentHash });

    await service.changePassword(
      userId,
      { currentPassword: 'current-pass', newPassword: 'new-pass-123' } as any,
      orgId,
    );

    expect(prisma.user.update).toHaveBeenCalled();
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId, revokedAt: null } }),
    );
  });

  it('rejects a wrong current password and does NOT revoke tokens', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: userId, password: currentHash });

    await expect(
      service.changePassword(
        userId,
        { currentPassword: 'wrong', newPassword: 'new-pass-123' } as any,
        orgId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled();
  });
});
