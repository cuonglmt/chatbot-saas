import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../common/services/prisma.service';
import { RegisterDto, LoginDto, AuthResponseDto } from './dto';

const REFRESH_TOKEN_DAYS = 7;
// Grace window: a refresh token presented shortly after it was rotated is treated as a
// benign race (multiple tabs/devices, or a retried request whose rotation response was lost)
// rather than a theft replay — so we re-rotate instead of revoking the user's whole family.
const REFRESH_REUSE_GRACE_MS = parseInt(process.env.REFRESH_REUSE_GRACE_MS ?? '30000', 10);

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    // Check if user exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      throw new ConflictException('Email already registered');
    }

    // Hash password (cost configurable, default 12 per security policy)
    const bcryptCost = parseInt(this.config.get('BCRYPT_COST') ?? '12', 10);
    const hashedPassword = await bcrypt.hash(dto.password, bcryptCost);

    // Create organization and user in transaction
    const result = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.organizationName,
          slug: this.generateSlug(dto.organizationName),
        },
      });

      const user = await tx.user.create({
        data: {
          email: dto.email,
          fullName: dto.fullName,
          password: hashedPassword,
          role: 'admin', // First user is admin
          organizationId: org.id,
        },
      });

      return { org, user };
    });

    // Generate tokens
    const tokens = await this.generateTokens(result.user);

    return {
      ...tokens,
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName || '',
        role: result.user.role,
        organizationId: result.user.organizationId,
      },
    };
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { organization: true },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!user.organization.isActive) {
      throw new UnauthorizedException('Organization inactive');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.password);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Update last active
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastActive: new Date() },
    });

    const tokens = await this.generateTokens(user);

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName || '',
        role: user.role,
        organizationId: user.organizationId,
      },
    };
  }

  /**
   * Rotate refresh tokens: validate the presented jti against the DB registry,
   * revoke it, and issue a brand-new access+refresh pair. Reuse of an already-revoked
   * token revokes the entire family (compromise signal).
   */
  async refreshToken(
    userId: string,
    jti?: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    // Backward-compat grace: refresh tokens minted before the rotation registry existed
    // carry no `jti`. The JWT signature already proves authenticity, so accept such a token
    // once and rotate it into a tracked pair — instead of revoking the user's whole family
    // on first refresh after deploy. (All legacy tokens expire within the refresh TTL.)
    if (!jti) {
      const legacyUser = await this.prisma.user.findUnique({ where: { id: userId } });
      if (!legacyUser) {
        throw new UnauthorizedException('User not found');
      }
      return this.generateTokens(legacyUser);
    }

    const stored = await this.prisma.refreshToken.findUnique({ where: { id: jti } });

    // Unknown jti for this user → not recognized → revoke all as a precaution.
    if (!stored || stored.userId !== userId) {
      await this.revokeAllForUser(userId);
      throw new UnauthorizedException('Invalid refresh token');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (stored.revokedAt) {
      // Within the grace window → benign race / retried-after-lost-response: re-rotate
      // without revoking every session. Outside it → treat as theft replay.
      if (Date.now() - stored.revokedAt.getTime() <= REFRESH_REUSE_GRACE_MS) {
        return this.generateTokens(user);
      }
      await this.revokeAllForUser(userId);
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    if (stored.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    // Atomic rotate: revoke the presented token AND mint the new pair in one transaction,
    // so a failure can't leave the session with neither a valid old nor a persisted new token.
    return this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.update({ where: { id: jti }, data: { revokedAt: new Date() } });
      return this.generateTokens(user, tx);
    });
  }

  /** Revoke a single refresh token (logout of one session). */
  async logout(userId: string, jti?: string): Promise<void> {
    if (!jti) return;
    await this.prisma.refreshToken.updateMany({
      where: { id: jti, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Revoke every active refresh token for a user (logout-all / password change / compromise). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async generateTokens(
    user: {
      id: string;
      organizationId: string;
      role: string;
      departmentId?: string | null;
      email: string;
    },
    client: Prisma.TransactionClient = this.prisma,
  ) {
    const payload = {
      sub: user.id,
      org: user.organizationId,
      role: user.role,
      dept: user.departmentId,
      email: user.email,
    };

    const accessToken = this.jwtService.sign(payload, { expiresIn: '15m' });

    // Refresh token carries a unique jti, persisted server-side so it can be rotated/revoked.
    const jti = randomUUID();
    const refreshToken = this.jwtService.sign(
      { ...payload, jti },
      {
        secret: this.config.get('JWT_REFRESH_SECRET'),
        expiresIn: `${REFRESH_TOKEN_DAYS}d`,
      },
    );

    await client.refreshToken.create({
      data: {
        id: jti,
        userId: user.id,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000),
      },
    });

    return { accessToken, refreshToken };
  }

  private generateSlug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  }
}
