import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Guard to validate Jira webhook signatures
 * Ensures webhooks are genuinely from Jira using HMAC-SHA256
 */
@Injectable()
export class JiraSignatureGuard implements CanActivate {
  private readonly logger = new Logger(JiraSignatureGuard.name);
  private readonly webhookSecret: string;
  private readonly webhookToken: string;
  private readonly isProduction: boolean;

  constructor(private configService: ConfigService) {
    this.webhookSecret = this.configService.get('JIRA_WEBHOOK_SECRET', '');
    // Shared static token for callers that cannot HMAC-sign the body (Jira Automation
    // "Send web request"). Sent as the `X-Webhook-Token` header. Accepted as an alternative
    // to the HMAC `x-hub-signature` (classic system webhooks).
    this.webhookToken = this.configService.get('JIRA_WEBHOOK_TOKEN', '');
    this.isProduction = this.configService.get('NODE_ENV') === 'production';
  }

  /** Constant-time string compare (length-safe). */
  private safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    return ab.length === bb.length && timingSafeEqual(ab, bb);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    // (1) Static token path (Jira Automation). If a token is configured and the header matches,
    // accept. If it doesn't match, fall through to the HMAC path (a classic webhook may still be
    // in use) rather than rejecting outright.
    if (this.webhookToken) {
      const provided = request.headers['x-webhook-token'];
      if (typeof provided === 'string' && this.safeEqual(provided, this.webhookToken)) {
        return true;
      }
    }

    // (2) HMAC signature path. Fail-closed in production when no secret configured.
    if (!this.webhookSecret) {
      if (this.isProduction) {
        this.logger.error('JIRA_WEBHOOK_SECRET not configured in production');
        throw new UnauthorizedException('Webhook secret not configured');
      }
      this.logger.warn('JIRA_WEBHOOK_SECRET not set - skipping validation (dev only)');
      return true;
    }

    // Get HMAC signature from header. NOTE: `x-atlassian-webhook-identifier` is only a
    // delivery UUID (NOT an HMAC of the payload) and must never be treated as a signature.
    const rawSignature = request.headers['x-hub-signature'];

    if (!rawSignature) {
      this.logger.error('Missing webhook signature header');
      throw new UnauthorizedException('Missing webhook signature');
    }

    // Strip algorithm prefix (e.g., "sha256=abc123" -> "abc123")
    const signature =
      typeof rawSignature === 'string' && rawSignature.includes('=')
        ? rawSignature.split('=').slice(1).join('=')
        : rawSignature;

    // Use raw body if available, otherwise fall back to re-serialized body
    const body = (request as any).rawBody
      ? (request as any).rawBody.toString('utf8')
      : JSON.stringify(request.body);

    // Compute expected signature
    const expectedSignature = createHmac('sha256', this.webhookSecret).update(body).digest('hex');

    // Timing-safe comparison
    const sigBuffer = Buffer.from(String(signature), 'hex');
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');

    if (sigBuffer.length !== expectedBuffer.length || !timingSafeEqual(sigBuffer, expectedBuffer)) {
      this.logger.error('Invalid webhook signature');
      throw new UnauthorizedException('Invalid webhook signature');
    }

    this.logger.debug('Webhook signature validated successfully');
    return true;
  }
}
