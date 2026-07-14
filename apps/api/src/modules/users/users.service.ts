import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { Prisma } from '@prisma/client';
import { UserPasswordService } from './user-password.service';
import { UserValidationService } from './user-validation.service';
import {
  CreateUserDto,
  UpdateUserDto,
  ChangePasswordDto,
  ListUsersQueryDto,
  UserResponseDto,
} from './dto';
import { PaginatedResult } from './interfaces/user.interface';
import { USER_RESPONSE_SELECT } from './constants/user-select-fields';

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
    private userPasswordService: UserPasswordService,
    private userValidationService: UserValidationService,
  ) {}

  async list(
    organizationId: string,
    query: ListUsersQueryDto,
  ): Promise<PaginatedResult<UserResponseDto>> {
    const { page = 1, pageSize = 20, search, role, departmentId } = query;
    const skip = (page - 1) * pageSize;

    const where: Prisma.UserWhereInput = { organizationId };

    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { fullName: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (role) where.role = role;
    if (departmentId) where.departmentId = departmentId;

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        select: USER_RESPONSE_SELECT,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: users,
      pagination: { total, page, pageSize, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async findById(userId: string, organizationId: string): Promise<UserResponseDto> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
      select: USER_RESPONSE_SELECT,
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async create(
    dto: CreateUserDto,
    organizationId: string,
    createdBy?: string,
  ): Promise<UserResponseDto> {
    await this.userValidationService.assertEmailAvailable(dto.email);
    if (dto.departmentId) {
      await this.userValidationService.validateDepartment(dto.departmentId, organizationId);
    }
    const hashedPassword = await this.userPasswordService.hashPassword(dto.password);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        password: hashedPassword,
        fullName: dto.fullName,
        role: dto.role,
        organizationId,
        departmentId: dto.departmentId,
        chatwootAgentId: dto.chatwootAgentId,
      },
      select: USER_RESPONSE_SELECT,
    });

    if (createdBy && organizationId) {
      await this.auditLogService.log({
        userId: createdBy,
        organizationId,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: user.id,
        changes: {
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          departmentId: user.departmentId,
        },
      });
    }
    return user;
  }

  async update(
    userId: string,
    dto: UpdateUserDto,
    organizationId: string,
    currentUserId: string,
    currentUserRole: string,
  ): Promise<UserResponseDto> {
    const user = await this.userValidationService.findUserOrFail(userId, organizationId);
    if (userId !== currentUserId && currentUserRole !== 'admin') {
      throw new ForbiddenException('Insufficient permissions');
    }
    if (dto.role && currentUserRole !== 'admin') {
      throw new ForbiddenException('Only admins can change roles');
    }
    if (dto.email && dto.email !== user.email) {
      await this.userValidationService.assertEmailAvailable(dto.email, 'Email already in use');
    }
    if (dto.departmentId) {
      await this.userValidationService.validateDepartment(dto.departmentId, organizationId);
    }
    const changes = this.buildChangeLog(dto, user);
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: dto,
      select: USER_RESPONSE_SELECT,
    });
    if (Object.keys(changes).length > 0 && organizationId) {
      if (changes.role) {
        await this.auditLogService.log({
          userId: currentUserId,
          organizationId,
          action: 'ROLE_CHANGED',
          entityType: 'user',
          entityId: userId,
          changes: changes.role,
        });
      }
      await this.auditLogService.log({
        userId: currentUserId,
        organizationId,
        action: 'USER_UPDATED',
        entityType: 'user',
        entityId: userId,
        changes,
      });
    }
    return updated;
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    organizationId: string,
  ): Promise<void> {
    return this.userPasswordService.changePassword(userId, dto, organizationId);
  }

  async delete(userId: string, organizationId: string, currentUserId: string): Promise<void> {
    if (userId === currentUserId) {
      throw new BadRequestException('Cannot delete your own account');
    }
    const user = await this.userValidationService.findUserOrFail(userId, organizationId);
    await this.auditLogService.log({
      userId: currentUserId,
      organizationId,
      action: 'USER_DELETED',
      entityType: 'user',
      entityId: userId,
      changes: { email: user.email, fullName: user.fullName, role: user.role },
    });
    await this.prisma.user.delete({ where: { id: userId } });
  }

  private buildChangeLog(dto: UpdateUserDto, user: Record<string, any>): Record<string, any> {
    const changes: Record<string, any> = {};
    if (dto.email && dto.email !== user.email) {
      changes.email = { from: user.email, to: dto.email };
    }
    if (dto.fullName !== undefined && dto.fullName !== user.fullName) {
      changes.fullName = { from: user.fullName, to: dto.fullName };
    }
    if (dto.role && dto.role !== user.role) {
      changes.role = { from: user.role, to: dto.role };
    }
    if (dto.departmentId !== undefined && dto.departmentId !== user.departmentId) {
      changes.departmentId = { from: user.departmentId, to: dto.departmentId };
    }
    return changes;
  }
}
