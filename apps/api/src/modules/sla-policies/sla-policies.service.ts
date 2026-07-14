import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { SlaRiskService } from '../sla-risk/sla-risk.service';
import { validateAlertConfig } from '../sla-risk/alert-config.util';
import { validateAfterHoursTargets } from '../sla-risk/after-hours.util';
import { CreateSlaPolicyDto, UpdateSlaPolicyDto, SlaPolicyResponseDto } from './dto';

@Injectable()
export class SlaPoliciesService {
  constructor(
    private prisma: PrismaService,
    private readonly slaRisk: SlaRiskService,
  ) {}

  async list(organizationId: string): Promise<SlaPolicyResponseDto[]> {
    const policies = await this.prisma.slaPolicy.findMany({
      where: { organizationId },
      orderBy: { isDefault: 'desc' },
    });

    return policies as SlaPolicyResponseDto[];
  }

  async findById(id: string, organizationId: string): Promise<SlaPolicyResponseDto> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    return policy as SlaPolicyResponseDto;
  }

  async findDefault(organizationId: string): Promise<SlaPolicyResponseDto> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { organizationId, isDefault: true },
    });

    if (!policy) {
      throw new NotFoundException('No default SLA policy found');
    }

    return policy as SlaPolicyResponseDto;
  }

  async create(dto: CreateSlaPolicyDto, organizationId: string): Promise<SlaPolicyResponseDto> {
    // Validate FRT < RT for each priority
    this.validateTargets(dto);
    this.validateAlerts(dto.alertConfig);
    this.validateAfterHours(dto.afterHoursTargets);

    // Set default business hours if not provided
    const businessHours = dto.businessHours || this.getDefaultBusinessHours();

    // Use transaction for atomic default-setting
    const policy = await this.prisma.$transaction(async (tx) => {
      // If setting as default, unset other defaults atomically
      if (dto.isDefault) {
        await tx.slaPolicy.updateMany({
          where: { organizationId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.slaPolicy.create({
        data: {
          name: dto.name,
          organizationId,
          isDefault: dto.isDefault ?? false,
          frtCritical: dto.frtCritical,
          frtHigh: dto.frtHigh,
          frtMedium: dto.frtMedium,
          frtLow: dto.frtLow,
          rtCritical: dto.rtCritical,
          rtHigh: dto.rtHigh,
          rtMedium: dto.rtMedium,
          rtLow: dto.rtLow,
          agentResponseTime: dto.agentResponseTime,
          clockMode: dto.clockMode ?? 'business',
          afterHoursTargets: dto.afterHoursTargets,
          businessHours,
          autoEscalateBeforeBreach: dto.autoEscalateBeforeBreach ?? true,
          escalateBufferMinutes: dto.escalateBufferMinutes ?? 30,
          alertConfig: dto.alertConfig ?? {},
          alertsEnabled: dto.alertsEnabled ?? true,
        },
      });
    });

    this.slaRisk.invalidate(organizationId);
    return policy as SlaPolicyResponseDto;
  }

  async update(
    id: string,
    dto: UpdateSlaPolicyDto,
    organizationId: string,
  ): Promise<SlaPolicyResponseDto> {
    const existing = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
    });

    if (!existing) {
      throw new NotFoundException('SLA policy not found');
    }

    // Validate targets if any changed
    const mergedDto = { ...existing, ...dto };
    this.validateTargets(mergedDto);
    if (dto.alertConfig !== undefined) this.validateAlerts(dto.alertConfig);
    if (dto.afterHoursTargets !== undefined) this.validateAfterHours(dto.afterHoursTargets);

    // If setting as default, unset other defaults
    if (dto.isDefault) {
      await this.prisma.slaPolicy.updateMany({
        where: { organizationId, isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
    }

    const updated = await this.prisma.slaPolicy.update({
      where: { id, organizationId },
      data: dto,
    });

    this.slaRisk.invalidate(organizationId);
    return updated as SlaPolicyResponseDto;
  }

  async delete(id: string, organizationId: string): Promise<void> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
      include: {
        _count: {
          select: { slaTracking: true },
        },
      },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    // Prevent deletion of default policy
    if (policy.isDefault) {
      throw new BadRequestException('Cannot delete default SLA policy');
    }

    // Prevent deletion if actively used
    if (policy._count.slaTracking > 0) {
      throw new BadRequestException('Cannot delete SLA policy with active tracking records');
    }

    await this.prisma.slaPolicy.delete({
      where: { id, organizationId },
    });

    this.slaRisk.invalidate(organizationId);
  }

  async setDefault(id: string, organizationId: string): Promise<void> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { id, organizationId },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    // Unset all defaults
    await this.prisma.slaPolicy.updateMany({
      where: { organizationId, isDefault: true },
      data: { isDefault: false },
    });

    // Set this as default
    await this.prisma.slaPolicy.update({
      where: { id, organizationId },
      data: { isDefault: true },
    });

    this.slaRisk.invalidate(organizationId);
  }

  // Get SLA targets for specific priority
  async getTargets(
    organizationId: string,
    policyId: string,
    priority: 'critical' | 'high' | 'medium' | 'low',
  ): Promise<{ frt: number; rt: number }> {
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { id: policyId, organizationId },
    });

    if (!policy) {
      throw new NotFoundException('SLA policy not found');
    }

    const priorityMap = {
      critical: { frt: policy.frtCritical, rt: policy.rtCritical },
      high: { frt: policy.frtHigh, rt: policy.rtHigh },
      medium: { frt: policy.frtMedium, rt: policy.rtMedium },
      low: { frt: policy.frtLow, rt: policy.rtLow },
    };

    return priorityMap[priority];
  }

  // Helper: Validate FRT < RT
  private validateTargets(dto: any): void {
    const priorities = ['critical', 'high', 'medium', 'low'];

    for (const priority of priorities) {
      const frtKey = `frt${priority.charAt(0).toUpperCase()}${priority.slice(1)}`;
      const rtKey = `rt${priority.charAt(0).toUpperCase()}${priority.slice(1)}`;

      const frt = dto[frtKey];
      const rt = dto[rtKey];

      if (frt && rt && frt >= rt) {
        throw new BadRequestException(`FRT must be less than RT for ${priority} priority`);
      }
    }
  }

  // Helper: Validate the customizable alert config (thresholds / state colors)
  private validateAlerts(alertConfig: unknown): void {
    try {
      validateAlertConfig(alertConfig);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  // Helper: Validate after-hours targets ({ frt: minutes | 'next_business_day', rt: minutes })
  private validateAfterHours(afterHoursTargets: unknown): void {
    try {
      validateAfterHoursTargets(afterHoursTargets);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  // Helper: Default business hours — per SLA STM-STD: 08:30–18:00, Mon–Sat (T2→T7).
  private getDefaultBusinessHours(): Record<string, any> {
    return {
      timezone: 'Asia/Ho_Chi_Minh',
      schedule: {
        monday: { start: '08:30', end: '18:00', enabled: true },
        tuesday: { start: '08:30', end: '18:00', enabled: true },
        wednesday: { start: '08:30', end: '18:00', enabled: true },
        thursday: { start: '08:30', end: '18:00', enabled: true },
        friday: { start: '08:30', end: '18:00', enabled: true },
        saturday: { start: '08:30', end: '18:00', enabled: true },
        sunday: { enabled: false },
      },
      holidays: [],
    };
  }
}
