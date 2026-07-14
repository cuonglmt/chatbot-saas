import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { AuditLogService } from '../../common/services/audit-log.service';
import { CreateEscalationDto, ResolveEscalationDto, ListEscalationsQueryDto } from './dto';
import { PaginatedResult } from '../users/interfaces/user.interface';
import { EscalationReason } from './escalation-reason.enum';

@Injectable()
export class EscalationsService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  async list(orgId: string, query: ListEscalationsQueryDto): Promise<PaginatedResult<any>> {
    const { page = 1, pageSize = 20, ticketId, asmId, reason, resolved } = query;
    const skip = (page - 1) * pageSize;

    const where: any = { organizationId: orgId };

    if (ticketId) where.ticketId = ticketId;
    if (reason) where.reason = reason;
    if (resolved === 'true') {
      where.resolvedAt = { not: null };
    } else if (resolved === 'false') {
      where.resolvedAt = null;
    }
    if (asmId) {
      where.ticket = { asmId };
    }

    const [data, total] = await Promise.all([
      this.prisma.escalation.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { escalatedAt: 'desc' },
        include: {
          ticket: {
            select: { id: true, jiraIssueKey: true, summary: true, status: true, asmId: true },
          },
          escalatedByUser: { select: { id: true, fullName: true, email: true } },
          resolvedByUser: { select: { id: true, fullName: true, email: true } },
        },
      }),
      this.prisma.escalation.count({ where }),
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
    const escalation = await this.prisma.escalation.findFirst({
      where: { id, organizationId: orgId },
      include: {
        ticket: { select: { id: true, jiraIssueKey: true, summary: true, status: true } },
        escalatedByUser: { select: { id: true, fullName: true, email: true } },
        resolvedByUser: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!escalation) throw new NotFoundException('Escalation not found');
    return escalation;
  }

  async create(dto: CreateEscalationDto, orgId: string, userId: string) {
    const ticket = await this.prisma.jiraTicket.findFirst({
      where: { id: dto.ticketId, organizationId: orgId },
    });

    if (!ticket) throw new NotFoundException('Ticket not found');

    const fromStatus = ticket.status;
    const isSystem = userId === 'system-auto';

    const escalation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.escalation.create({
        data: {
          organizationId: orgId,
          ticketId: dto.ticketId,
          escalatedBy: isSystem ? null : userId,
          reason: dto.reason,
          reasonDetail: dto.reasonDetail ?? null,
          fromStatus: fromStatus ?? 'unknown',
          toStatus: 'escalated',
        },
      });

      if (ticket.status !== 'escalated') {
        await tx.jiraTicket.update({
          where: { id: dto.ticketId },
          data: { status: 'escalated' },
        });
      }

      return created;
    });

    if (!isSystem) {
      await this.auditLogService.log({
        userId,
        organizationId: orgId,
        action: 'ESCALATION_CREATED',
        entityType: 'escalation',
        entityId: escalation.id,
        changes: { ticketId: dto.ticketId, reason: dto.reason },
      });
    }

    return escalation;
  }

  async resolve(id: string, dto: ResolveEscalationDto, orgId: string, userId: string) {
    const escalation = await this.prisma.escalation.findFirst({
      where: { id, organizationId: orgId },
    });

    if (!escalation) throw new NotFoundException('Escalation not found');

    const updated = await this.prisma.escalation.update({
      where: { id, organizationId: orgId },
      data: {
        resolvedAt: new Date(),
        resolvedBy: userId,
        reasonDetail: dto.resolutionNote
          ? `${escalation.reasonDetail ?? ''}\n[Resolved] ${dto.resolutionNote}`.trim()
          : escalation.reasonDetail,
      },
    });

    await this.auditLogService.log({
      userId,
      organizationId: orgId,
      action: 'ESCALATION_RESOLVED',
      entityType: 'escalation',
      entityId: id,
      changes: { resolutionNote: dto.resolutionNote },
    });

    return updated;
  }

  async getStats(orgId: string) {
    const [total, active, slaBreach, pendingTooLong, manual, aiLowConfidence] = await Promise.all([
      this.prisma.escalation.count({ where: { organizationId: orgId } }),
      this.prisma.escalation.count({ where: { organizationId: orgId, resolvedAt: null } }),
      this.prisma.escalation.count({
        where: { organizationId: orgId, reason: EscalationReason.SLA_BREACH, resolvedAt: null },
      }),
      this.prisma.escalation.count({
        where: {
          organizationId: orgId,
          reason: EscalationReason.PENDING_TOO_LONG,
          resolvedAt: null,
        },
      }),
      this.prisma.escalation.count({
        where: { organizationId: orgId, reason: EscalationReason.MANUAL, resolvedAt: null },
      }),
      this.prisma.escalation.count({
        where: {
          organizationId: orgId,
          reason: EscalationReason.AI_LOW_CONFIDENCE,
          resolvedAt: null,
        },
      }),
    ]);

    return {
      total,
      active,
      byReason: {
        sla_breach: slaBreach,
        pending_too_long: pendingTooLong,
        manual,
        ai_low_confidence: aiLowConfidence,
      },
    };
  }

  async autoEscalate(ticketId: string, orgId: string, reason: string, reasonDetail?: string) {
    const existing = await this.prisma.escalation.findFirst({
      where: { ticketId, organizationId: orgId, reason, resolvedAt: null },
    });

    if (existing) return null; // idempotent — already active

    return this.create({ ticketId, reason, reasonDetail }, orgId, 'system-auto');
  }
}
