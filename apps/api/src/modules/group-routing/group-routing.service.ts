import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/services/prisma.service';
import { ZALO_GROUP_NAMES, parseSystemFromGroupName } from '../../integrations/zalo/zalo-groups.data';
import { CreateGroupRoutingDto, UpdateGroupRoutingDto } from './dto/group-routing.dto';

/**
 * Admin CRUD for Zalo-group → Jira-PIC/ASM routing, plus the resolver used at ticket creation.
 * Resolution order: explicit routing row (active) → per-system env fallback → JIRA_DEFAULT_PIC_ID.
 */
@Injectable()
export class GroupRoutingService {
  private readonly logger = new Logger(GroupRoutingService.name);
  private readonly asmSelect = { select: { id: true, fullName: true, email: true } };

  constructor(private readonly prisma: PrismaService) {}

  list(organizationId: string) {
    return this.prisma.groupRouting.findMany({
      where: { organizationId },
      orderBy: [{ groupName: 'asc' }, { zaloGroupId: 'asc' }],
      include: { asm: this.asmSelect },
    });
  }

  /** The static Zalo group directory (id → name → system), for the admin picker. */
  knownGroups() {
    return Object.entries(ZALO_GROUP_NAMES).map(([zaloGroupId, groupName]) => ({
      zaloGroupId,
      groupName,
      system: parseSystemFromGroupName(groupName),
    }));
  }

  async create(dto: CreateGroupRoutingDto, organizationId: string) {
    try {
      return await this.prisma.groupRouting.create({
        data: {
          organizationId,
          zaloGroupId: dto.zaloGroupId.trim(),
          groupName: dto.groupName ?? ZALO_GROUP_NAMES[dto.zaloGroupId.trim()] ?? null,
          system: dto.system ?? null,
          jiraPicId: dto.jiraPicId?.trim() || null,
          asmUserId: dto.asmUserId?.trim() || null,
          isActive: dto.isActive ?? true,
        },
        include: { asm: this.asmSelect },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === 'P2002') {
          throw new ConflictException(`A routing already exists for Zalo group ${dto.zaloGroupId}`);
        }
        if (err.code === 'P2003') {
          throw new BadRequestException(`asmUserId is not a valid user in this organization`);
        }
      }
      throw err;
    }
  }

  async update(id: string, dto: UpdateGroupRoutingDto, organizationId: string) {
    await this.getOwned(id, organizationId);
    try {
      return await this.prisma.groupRouting.update({
        where: { id },
        data: {
          ...(dto.groupName !== undefined && { groupName: dto.groupName || null }),
          ...(dto.system !== undefined && { system: dto.system || null }),
          ...(dto.jiraPicId !== undefined && { jiraPicId: dto.jiraPicId?.trim() || null }),
          ...(dto.asmUserId !== undefined && { asmUserId: dto.asmUserId?.trim() || null }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
        include: { asm: this.asmSelect },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new BadRequestException(`asmUserId is not a valid user in this organization`);
      }
      throw err;
    }
  }

  async delete(id: string, organizationId: string) {
    await this.getOwned(id, organizationId);
    await this.prisma.groupRouting.delete({ where: { id } });
  }

  private async getOwned(id: string, organizationId: string) {
    const row = await this.prisma.groupRouting.findFirst({ where: { id, organizationId } });
    if (!row) throw new NotFoundException(`Group routing ${id} not found`);
    return row;
  }
}
