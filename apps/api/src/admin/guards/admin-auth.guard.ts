import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';

/**
 * Simple API key authentication for admin endpoints
 * For MVP - replace with JWT/OAuth in production
 */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(private configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers['x-admin-api-key'];
    const validApiKey = this.configService.get('ADMIN_API_KEY');

    // Fail-closed: a key MUST be configured in every environment (set ADMIN_API_KEY in .env for dev).
    if (!validApiKey) {
      throw new UnauthorizedException('Admin API key not configured');
    }

    if (!apiKey || !this.safeEqual(String(apiKey), String(validApiKey))) {
      throw new UnauthorizedException('Invalid admin API key');
    }

    return true;
  }

  private safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  }
}
