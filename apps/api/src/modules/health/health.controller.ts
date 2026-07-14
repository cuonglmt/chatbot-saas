import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../../common/services/prisma.service';

@Controller('health')
export class HealthDetailController {
  constructor(private prisma: PrismaService) {}

  @Get('detail')
  @Public()
  async getDetail() {
    const [dbOk, dbLatency] = await this.pingDb();
    return {
      uptime: Math.round(process.uptime()),
      db: { ok: dbOk, latencyMs: dbLatency },
    };
  }

  private async pingDb(): Promise<[boolean, number]> {
    const start = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return [true, Date.now() - start];
    } catch {
      return [false, -1];
    }
  }
}
