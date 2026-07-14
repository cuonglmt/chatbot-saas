import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { Prisma } from '@prisma/client';
import {
  CreateDepartmentDto,
  UpdateDepartmentDto,
  ListDepartmentsQueryDto,
  DepartmentResponseDto,
} from './dto';
import { PaginatedDepartments } from './interfaces/department.interface';

@Injectable()
export class DepartmentsService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  async list(
    organizationId: string,
    query: ListDepartmentsQueryDto,
  ): Promise<PaginatedDepartments> {
    const { page = 1, pageSize = 20, search } = query;
    const skip = (page - 1) * pageSize;

    const where: Prisma.DepartmentWhereInput = {
      organizationId,
    };

    if (search) {
      where.name = { contains: search, mode: 'insensitive' };
    }

    const [departments, total] = await Promise.all([
      this.prisma.department.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          slug: true,
          settings: true,
          canAccessSharedKb: true,
          organizationId: true,
          createdAt: true,
        },
      }),
      this.prisma.department.count({ where }),
    ]);

    return {
      data: departments,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findById(departmentId: string, organizationId: string): Promise<DepartmentResponseDto> {
    const department = await this.prisma.department.findFirst({
      where: {
        id: departmentId,
        organizationId,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        settings: true,
        canAccessSharedKb: true,
        organizationId: true,
        createdAt: true,
      },
    });

    if (!department) {
      throw new NotFoundException('Department not found');
    }

    return department;
  }

  async create(
    dto: CreateDepartmentDto,
    organizationId: string,
    createdBy: string,
  ): Promise<DepartmentResponseDto> {
    const existing = await this.prisma.department.findFirst({
      where: {
        organizationId,
        name: dto.name,
      },
    });

    if (existing) {
      throw new ConflictException(`Department "${dto.name}" already exists in this organization`);
    }

    const department = await this.prisma.department.create({
      data: {
        name: dto.name,
        slug: dto.slug,
        settings: dto.settings || {},
        canAccessSharedKb: dto.canAccessSharedKb ?? true,
        organizationId,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        settings: true,
        canAccessSharedKb: true,
        organizationId: true,
        createdAt: true,
      },
    });

    await this.auditLogService.log({
      userId: createdBy,
      organizationId,
      action: 'DEPARTMENT_CREATED',
      entityType: 'department',
      entityId: department.id,
      changes: {
        name: department.name,
        slug: department.slug,
      },
    });

    return department;
  }

  async update(
    departmentId: string,
    dto: UpdateDepartmentDto,
    organizationId: string,
    currentUserId: string,
  ): Promise<DepartmentResponseDto> {
    const department = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId },
    });

    if (!department) {
      throw new NotFoundException('Department not found');
    }

    if (dto.name && dto.name !== department.name) {
      const existing = await this.prisma.department.findFirst({
        where: {
          organizationId,
          name: dto.name,
        },
      });

      if (existing) {
        throw new ConflictException(`Department "${dto.name}" already exists in this organization`);
      }
    }

    const changes: Record<string, any> = {};
    if (dto.name && dto.name !== department.name) {
      changes.name = { from: department.name, to: dto.name };
    }
    if (dto.slug && dto.slug !== department.slug) {
      changes.slug = { from: department.slug, to: dto.slug };
    }
    if (dto.settings !== undefined) {
      changes.settings = { from: department.settings, to: dto.settings };
    }
    if (
      dto.canAccessSharedKb !== undefined &&
      dto.canAccessSharedKb !== department.canAccessSharedKb
    ) {
      changes.canAccessSharedKb = { from: department.canAccessSharedKb, to: dto.canAccessSharedKb };
    }

    const updated = await this.prisma.department.update({
      where: { id: departmentId },
      data: dto,
      select: {
        id: true,
        name: true,
        slug: true,
        settings: true,
        canAccessSharedKb: true,
        organizationId: true,
        createdAt: true,
      },
    });

    if (Object.keys(changes).length > 0) {
      await this.auditLogService.log({
        userId: currentUserId,
        organizationId,
        action: 'DEPARTMENT_UPDATED',
        entityType: 'department',
        entityId: departmentId,
        changes,
      });
    }

    return updated;
  }

  async delete(departmentId: string, organizationId: string, currentUserId: string): Promise<void> {
    const department = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId },
    });

    if (!department) {
      throw new NotFoundException('Department not found');
    }

    await this.auditLogService.log({
      userId: currentUserId,
      organizationId,
      action: 'DEPARTMENT_DELETED',
      entityType: 'department',
      entityId: departmentId,
      changes: {
        name: department.name,
        slug: department.slug,
      },
    });

    await this.prisma.department.delete({
      where: { id: departmentId },
    });
  }
}
