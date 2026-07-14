import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import * as bcrypt from 'bcrypt';
import { ChangePasswordDto } from './dto';

@Injectable()
export class UserPasswordService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
    private config: ConfigService,
  ) {}

  async hashPassword(password: string): Promise<string> {
    // Read via ConfigService (single source of truth, consistent with AuthService).
    const cost = parseInt(this.config.get('BCRYPT_COST') ?? '12', 10);
    return bcrypt.hash(password, cost);
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    organizationId: string,
  ): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
    });

    if (!user || !user.password) {
      throw new NotFoundException('User not found');
    }

    const valid = await bcrypt.compare(dto.currentPassword, user.password);
    if (!valid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const hashedPassword = await this.hashPassword(dto.newPassword);

    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    // Revoke all active refresh tokens so existing sessions can't survive a password change.
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.auditLogService.log({
      userId,
      organizationId,
      action: 'PASSWORD_CHANGED',
      entityType: 'user',
      entityId: userId,
    });
  }
}
