import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/common/services/prisma.service';
import { TicketConfirmationService } from './ticket-confirmation.service';
import { ChatwootApiService } from '../../integrations/chatwoot/chatwoot-api.service';

/**
 * Follow-up lifecycle for a pending "tạo phiếu không?" ask the customer never answered:
 *   asked → (no reply for REMIND_MIN) → send ONE reminder → (no reply for CLOSE_MIN) → expire.
 *
 * The reminder/close messages are outgoing to the customer, so the whole thing is gated by
 * TICKET_CONFIRM_TIMEOUT_ENABLED (enable alongside the auto-reply pilot). Risk fields aside,
 * expiring only closes the ask (no ticket, no needs-agent) — a later customer message starts fresh.
 */
@Injectable()
export class TicketConfirmationTimeoutService {
  private readonly logger = new Logger(TicketConfirmationTimeoutService.name);
  private readonly enabled: boolean;
  private readonly remindMin: number;
  private readonly closeMin: number;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly confirmations: TicketConfirmationService,
    private readonly chatwootApi: ChatwootApiService,
  ) {
    this.enabled = this.config.get('TICKET_CONFIRM_TIMEOUT_ENABLED', 'false') === 'true';
    this.remindMin = parseInt(this.config.get('TICKET_CONFIRM_REMIND_MIN', '30'), 10) || 30;
    this.closeMin = parseInt(this.config.get('TICKET_CONFIRM_CLOSE_MIN', '15'), 10) || 15;
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'ticket-confirm-timeout' })
  async run(): Promise<void> {
    if (!this.enabled) return;
    await Promise.allSettled([this.remindStale(), this.closeStale()]);
  }

  private async chatwootIdOf(conversationDbId: string): Promise<number | null> {
    const conv = await this.prisma.chatwootConversation.findUnique({
      where: { id: conversationDbId },
      select: { chatwootConversationId: true },
    });
    const n = conv ? parseInt(conv.chatwootConversationId, 10) : NaN;
    return Number.isFinite(n) ? n : null;
  }

  /** One nudge for asks unanswered ≥ remindMin. Always stamps remindedAt (even if send fails
   *  or the conversation can't be resolved) so it advances to the close stage instead of looping. */
  private async remindStale(): Promise<void> {
    const rows = await this.confirmations.findRemindCandidates(this.remindMin);
    for (const r of rows) {
      const cwId = await this.chatwootIdOf(r.conversationId);
      if (cwId != null) {
        try {
          await this.chatwootApi.sendMessage({
            conversationId: cwId,
            content:
              'Bạn ơi, mình vẫn đang chờ phản hồi để hỗ trợ tiếp ạ. Bạn cho mình biết có cần mình tạo phiếu hỗ trợ không nhé? 🙏',
          });
          this.logger.log(`Reminded stale confirmation ${r.id} (conv ${cwId})`);
        } catch (e: any) {
          this.logger.warn(`Remind ${r.id} failed: ${e?.message}`);
        }
      }
      await this.confirmations.markReminded(r.id);
    }
  }

  /** Expire asks still unanswered ≥ closeMin after the reminder; send a polite close notice. */
  private async closeStale(): Promise<void> {
    const rows = await this.confirmations.findCloseCandidates(this.closeMin);
    for (const r of rows) {
      const cwId = await this.chatwootIdOf(r.conversationId);
      if (cwId != null) {
        try {
          await this.chatwootApi.sendMessage({
            conversationId: cwId,
            content:
              'Do chưa nhận được phản hồi, mình tạm đóng yêu cầu này nhé. Khi cần hỗ trợ bạn cứ nhắn lại, mình luôn sẵn sàng! 😊',
          });
        } catch (e: any) {
          this.logger.warn(`Close-notice ${r.id} failed: ${e?.message}`);
        }
      }
      await this.confirmations.resolve(r.id, 'expired');
      this.logger.log(`Expired stale confirmation ${r.id} (conv ${cwId ?? '?'})`);
    }
  }
}
