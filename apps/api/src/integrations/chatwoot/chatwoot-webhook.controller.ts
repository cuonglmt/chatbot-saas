import { Controller, Post, Body, UseGuards, HttpCode, Logger } from '@nestjs/common';
import { Public } from '../../modules/auth/decorators/public.decorator';
import { ChatwootSignatureGuard } from './guards/chatwoot-signature.guard';
import { ChatwootWebhookService } from './chatwoot-webhook.service';

@Controller('webhooks/chatwoot')
export class ChatwootWebhookController {
  private readonly logger = new Logger(ChatwootWebhookController.name);

  constructor(private webhookService: ChatwootWebhookService) {}

  /**
   * Chatwoot webhook endpoint
   * Validates signature and processes webhook events
   * Must respond < 100ms to avoid timeout
   */
  @Public()
  @Post()
  @HttpCode(200)
  @UseGuards(ChatwootSignatureGuard)
  // Accept the raw payload as `any` so NO ValidationPipe validates it. A route-level
  // lenient pipe does NOT help: the global strict pipe (whitelist + forbidNonWhitelisted,
  // see main.ts) runs first and 400s every real Chatwoot webhook — which carries dozens of
  // extra top-level fields (content, sender, account, created_at, id, ...) — BEFORE the
  // handler runs, dropping it silently. Typing the body as `any` makes the pipe skip
  // validation (no class metatype). The service manually guards the fields it needs.
  async handleWebhook(@Body() event: any) {
    this.logger.debug(`Received webhook: ${event.event}`);

    try {
      const result = await this.webhookService.handleWebhook(event);
      return result;
    } catch (error) {
      this.logger.error('Webhook processing failed:', error);
      // Still return 200 to prevent Chatwoot from retrying
      // Log error for investigation
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}
