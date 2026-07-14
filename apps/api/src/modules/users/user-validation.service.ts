import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';

@Injectable()
export class UserValidationService {
  constructor(private prisma: PrismaService) {}

  async findUserOrFail(userId: string, organizationId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async assertEmailAvailable(
    email: string,
    errorMessage = 'Email already registered',
  ): Promise<void> {
    const existing = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existing) {
      throw new ConflictException(errorMessage);
    }
  }

  async validateDepartment(departmentId: string, organizationId: string): Promise<void> {
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId },
    });

    if (!dept) {
      throw new BadRequestException('Invalid department');
    }
  }
}
