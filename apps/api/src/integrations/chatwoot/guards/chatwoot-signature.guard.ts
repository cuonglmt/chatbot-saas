import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

@Injectable()
export class ChatwootSignatureGuard implements CanActivate {
  private readonly logger = new Logger(ChatwootSignatureGuard.name);
  private readonly isProduction: boolean;

  constructor(private configService: ConfigService) {
    this.isProduction = this.configService.get('NODE_ENV') === 'production';
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const signature = request.headers['x-chatwoot-signature'];
    const webhookSecret = this.configService.get<string>('CHATWOOT_WEBHOOK_SECRET');

    // Fail-closed in production when no secret configured
    if (!webhookSecret) {
      if (this.isProduction) {
        this.logger.error('CHATWOOT_WEBHOOK_SECRET not configured in production');
        throw new UnauthorizedException('Webhook secret not configured');
      }
      this.logger.warn('CHATWOOT_WEBHOOK_SECRET not configured - allowing request (dev only)');
      return true;
    }

    if (!signature) {
      this.logger.error('Missing webhook signature header');
      throw new UnauthorizedException('Missing webhook signature');
    }

    // Use raw body if available, otherwise fall back to re-serialized body
    const body = (request as any).rawBody
      ? (request as any).rawBody.toString('utf8')
      : JSON.stringify(request.body);
    const expectedSignature = createHmac('sha256', webhookSecret).update(body).digest('hex');

    // Use crypto.timingSafeEqual for proper timing-safe comparison
    const sigBuffer = Buffer.from(String(signature), 'utf8');
    const expectedBuffer = Buffer.from(expectedSignature, 'utf8');

    if (sigBuffer.length !== expectedBuffer.length || !timingSafeEqual(sigBuffer, expectedBuffer)) {
      this.logger.error('Invalid webhook signature');
      throw new UnauthorizedException('Invalid webhook signature');
    }

    this.logger.debug('Webhook signature validated successfully');
    return true;
  }
}
