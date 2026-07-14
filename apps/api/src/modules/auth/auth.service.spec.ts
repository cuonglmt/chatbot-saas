import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { PrismaService } from '../../common/services/prisma.service';

/**
 * Tests for refresh-token rotation + reuse-detection + revocation (BUG-P1-04).
 */
describe('AuthService – refresh token rotation', () => {
  let service: AuthService;
  let prisma: any;

  const userId = 'u-1';
  const jti = 'jti-1';
  const userRow = {
    id: userId,
    organizationId: 'org-1',
    role: 'admin',
    departmentId: null,
    email: 'a@b.com',
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: {
            refreshToken: {
              findUnique: jest.fn(),
              update: jest.fn(),
              updateMany: jest.fn(),
              create: jest.fn(),
            },
            user: { findUnique: jest.fn() },
            // $transaction runs the callback with the same mock acting as the tx client.
            $transaction: jest.fn((cb: any) => cb(prisma)),
          },
        },
        { provide: JwtService, useValue: { sign: jest.fn().mockReturnValue('signed-token') } },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('secret') } },
      ],
    }).compile();

    service = module.get(AuthService);
    prisma = module.get(PrismaService);
  });

  it('rotates a valid token: revokes the old jti and issues a new pair', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: jti,
      userId,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prisma.user.findUnique.mockResolvedValue(userRow);

    const result = await service.refreshToken(userId, jti);

    expect(prisma.refreshToken.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: jti }, data: expect.objectContaining({ revokedAt: expect.any(Date) }) }),
    );
    expect(prisma.refreshToken.create).toHaveBeenCalled(); // new token persisted
    expect(result.accessToken).toBeDefined();
    expect(result.refreshToken).toBeDefined();
  });

  it('detects reuse of a long-revoked token (outside grace) and revokes the whole family', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: jti,
      userId,
      revokedAt: new Date(Date.now() - 5 * 60_000), // 5 min ago → well outside the grace window
      expiresAt: new Date(Date.now() + 60_000),
    });
    prisma.user.findUnique.mockResolvedValue(userRow);

    await expect(service.refreshToken(userId, jti)).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId, revokedAt: null } }),
    );
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('treats a just-revoked token (within grace) as a benign race: re-rotates without revoking the family', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: jti,
      userId,
      revokedAt: new Date(Date.now() - 1000), // 1s ago → within grace window
      expiresAt: new Date(Date.now() + 60_000),
    });
    prisma.user.findUnique.mockResolvedValue(userRow);

    const result = await service.refreshToken(userId, jti);

    expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled(); // family NOT revoked
    expect(prisma.refreshToken.create).toHaveBeenCalled(); // new pair issued
    expect(result.refreshToken).toBeDefined();
  });

  it('rejects an unknown jti and revokes all (precaution)', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue(null);

    await expect(service.refreshToken(userId, jti)).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
  });

  it('rejects a jti belonging to another user', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: jti,
      userId: 'someone-else',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(service.refreshToken(userId, jti)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects an expired token without rotating', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: jti,
      userId,
      revokedAt: null,
      expiresAt: new Date(Date.now() - 1000),
    });
    prisma.user.findUnique.mockResolvedValue(userRow);

    await expect(service.refreshToken(userId, jti)).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.update).not.toHaveBeenCalled();
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('accepts a legacy token without jti (grace) and rotates without revoking the family', async () => {
    prisma.user.findUnique.mockResolvedValue(userRow);

    const result = await service.refreshToken(userId, undefined);

    expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled(); // no family revocation
    expect(prisma.refreshToken.findUnique).not.toHaveBeenCalled(); // no jti lookup
    expect(prisma.refreshToken.create).toHaveBeenCalled(); // new tracked pair minted
    expect(result.accessToken).toBeDefined();
    expect(result.refreshToken).toBeDefined();
  });

  it('logout revokes the presented token only', async () => {
    await service.logout(userId, jti);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: jti, userId, revokedAt: null } }),
    );
  });
});
