import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { Prisma } from '@prisma/client';
import { CreateCustomerDto, UpdateCustomerDto, ListCustomersQueryDto } from './dto';

@Injectable()
export class CustomersService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  async list(orgId: string, query: ListCustomersQueryDto) {
    const { page = 1, pageSize = 20, search, tier, asmId, isVip } = query;
    const skip = (page - 1) * pageSize;

    const where: Prisma.CustomerWhereInput = {
      organizationId: orgId,
      isActive: true,
    };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (tier) where.tier = tier;
    if (asmId) where.asmId = asmId;
    if (isVip !== undefined) where.isVip = isVip;

    const [data, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          code: true,
          email: true,
          phone: true,
          tier: true,
          isVip: true,
          notes: true,
          asmId: true,
          organizationId: true,
          createdAt: true,
          updatedAt: true,
          asm: { select: { id: true, fullName: true, email: true } },
        },
      }),
      this.prisma.customer.count({ where }),
    ]);

    return {
      data,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findById(id: string, orgId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId: orgId, isActive: true },
      select: {
        id: true,
        name: true,
        code: true,
        email: true,
        phone: true,
        tier: true,
        isVip: true,
        notes: true,
        metadata: true,
        asmId: true,
        organizationId: true,
        createdAt: true,
        updatedAt: true,
        asm: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const [totalTickets, openTickets, slaBreachedTickets] = await Promise.all([
      this.prisma.jiraTicket.count({ where: { customerId: id, organizationId: orgId } }),
      this.prisma.jiraTicket.count({
        where: { customerId: id, organizationId: orgId, status: { notIn: ['done', 'closed'] } },
      }),
      this.prisma.jiraTicket.count({
        where: { customerId: id, organizationId: orgId, slaRisk: 'breached' },
      }),
    ]);

    return { ...customer, stats: { totalTickets, openTickets, slaBreachedTickets } };
  }

  async create(dto: CreateCustomerDto, orgId: string, userId: string) {
    if (dto.asmId) {
      await this.validateAsmBelongsToOrg(dto.asmId, orgId);
    }

    const customer = await this.prisma.customer.create({
      data: {
        name: dto.name,
        code: dto.code,
        email: dto.email,
        phone: dto.phone,
        tier: dto.tier ?? 'medium',
        isVip: dto.isVip ?? false,
        notes: dto.notes,
        asmId: dto.asmId,
        organizationId: orgId,
      },
      select: {
        id: true,
        name: true,
        code: true,
        email: true,
        phone: true,
        tier: true,
        isVip: true,
        asmId: true,
        organizationId: true,
        createdAt: true,
      },
    });

    await this.auditLogService.log({
      userId,
      organizationId: orgId,
      action: 'CUSTOMER_CREATED',
      entityType: 'customer',
      entityId: customer.id,
      changes: { name: customer.name, tier: customer.tier },
    });

    return customer;
  }

  async update(id: string, dto: UpdateCustomerDto, orgId: string, userId: string) {
    const existing = await this.prisma.customer.findFirst({
      where: { id, organizationId: orgId, isActive: true },
    });
    if (!existing) {
      throw new NotFoundException('Customer not found');
    }

    if (dto.asmId) {
      await this.validateAsmBelongsToOrg(dto.asmId, orgId);
    }

    const updated = await this.prisma.customer.update({
      where: { id, organizationId: orgId },
      data: {
        name: dto.name,
        code: dto.code,
        email: dto.email,
        phone: dto.phone,
        tier: dto.tier,
        isVip: dto.isVip,
        notes: dto.notes,
        asmId: dto.asmId,
      },
      select: {
        id: true,
        name: true,
        code: true,
        email: true,
        phone: true,
        tier: true,
        isVip: true,
        asmId: true,
        organizationId: true,
        updatedAt: true,
      },
    });

    await this.auditLogService.log({
      userId,
      organizationId: orgId,
      action: 'CUSTOMER_UPDATED',
      entityType: 'customer',
      entityId: id,
      changes: dto as Record<string, unknown>,
    });

    return updated;
  }

  async delete(id: string, orgId: string, userId: string): Promise<void> {
    const existing = await this.prisma.customer.findFirst({
      where: { id, organizationId: orgId, isActive: true },
    });
    if (!existing) {
      throw new NotFoundException('Customer not found');
    }

    await this.prisma.customer.update({
      where: { id, organizationId: orgId },
      data: { isActive: false },
    });

    await this.auditLogService.log({
      userId,
      organizationId: orgId,
      action: 'CUSTOMER_DELETED',
      entityType: 'customer',
      entityId: id,
      changes: { name: existing.name },
    });
  }

  async assignAsm(customerId: string, asmId: string, orgId: string, userId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId: orgId, isActive: true },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    await this.validateAsmBelongsToOrg(asmId, orgId);

    await this.prisma.$transaction([
      this.prisma.customer.update({
        where: { id: customerId },
        data: { asmId },
      }),
      this.prisma.jiraTicket.updateMany({
        where: { customerId, organizationId: orgId, status: { notIn: ['done', 'closed'] } },
        data: { asmId },
      }),
    ]);

    await this.auditLogService.log({
      userId,
      organizationId: orgId,
      action: 'CUSTOMER_ASM_ASSIGNED',
      entityType: 'customer',
      entityId: customerId,
      changes: { asmId: { from: customer.asmId, to: asmId } },
    });

    return this.findById(customerId, orgId);
  }

  private async validateAsmBelongsToOrg(asmId: string, orgId: string): Promise<void> {
    const asm = await this.prisma.user.findFirst({
      where: { id: asmId, organizationId: orgId, role: { in: ['admin', 'agent'] } },
    });
    if (!asm) {
      throw new BadRequestException('ASM user not found or not eligible (must be admin/agent)');
    }
  }
}
