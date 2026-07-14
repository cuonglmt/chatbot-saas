import { Controller, Post, Body, UseGuards, HttpCode, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiExcludeEndpoint } from '@nestjs/swagger';
import { JiraSignatureGuard } from '../guards/jira-signature.guard';
import { JiraWebhookService, JiraWebhookEvent } from '../jira-webhook.service';
import { Public } from '../../../modules/auth/decorators/public.decorator';

/**
 * Controller for receiving Jira webhook events
 * Public endpoint with signature validation
 */
@ApiTags('Jira Webhooks')
@Controller('webhooks/jira')
export class JiraWebhookController {
  private readonly logger = new Logger(JiraWebhookController.name);

  constructor(private webhookService: JiraWebhookService) {}

  /**
   * Jira webhook endpoint
   * Validates signature and processes webhook events
   * Note: This endpoint is public but protected by signature validation
   */
  @Post()
  @Public() // skip the global JwtAuthGuard — this endpoint is authenticated by HMAC signature instead
  @HttpCode(200)
  @UseGuards(JiraSignatureGuard)
  @ApiOperation({ summary: 'Receive Jira webhook events (public with signature validation)' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  @ApiResponse({ status: 401, description: 'Invalid or missing signature' })
  @ApiExcludeEndpoint() // Hide from public Swagger docs for security
  async handleWebhook(@Body() event: JiraWebhookEvent) {
    this.logger.debug(`Received Jira webhook: ${event.webhookEvent}`);

    try {
      const result = await this.webhookService.handleWebhook(event);
      return result;
    } catch (error: any) {
      this.logger.error('Webhook processing failed:', error);
      // Still return 200 to prevent Jira from retrying
      return {
        success: false,
        error: error?.message || 'Unknown error',
      };
    }
  }
}
