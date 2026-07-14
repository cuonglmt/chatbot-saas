import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IncomingWebhook } from '@slack/webhook';

export interface TicketCreatedPayload {
  ticketId: string; // DB id — for the in-system link (/tickets/<id>)
  jiraIssueKey: string;
  summary: string;
  customerName?: string | null;
  priority?: string | null;
  module?: string | null;
  issueCategory?: string | null;
  description?: string | null;
}

/**
 * Posts a Slack message whenever a Jira ticket is created. Best-effort and fire-safe: every
 * failure is swallowed so it can never block or fail ticket creation. Reads a dedicated channel
 * webhook `SLACK_TICKET_WEBHOOK_URL` (falls back to the shared `SLACK_WEBHOOK_URL`); disabled
 * when neither is set. NOT throttled — each new ticket is a distinct, wanted notification.
 */
@Injectable()
export class TicketNotifierService {
  private readonly logger = new Logger(TicketNotifierService.name);
  private readonly webhook?: IncomingWebhook;
  private readonly browseBase: string;
  private readonly appUrl: string;

  constructor(private readonly config: ConfigService) {
    const url =
      this.config.get<string>('SLACK_TICKET_WEBHOOK_URL') ||
      this.config.get<string>('SLACK_WEBHOOK_URL');
    if (url && url.startsWith('https://hooks.slack.com/')) {
      this.webhook = new IncomingWebhook(url);
    }
    const domain = (this.config.get<string>('JIRA_DOMAIN', '') || '').replace(/\/$/, '');
    this.browseBase = domain ? `${domain}/browse/` : '';
    this.appUrl = (this.config.get<string>('APP_URL', '') || '').replace(/\/$/, '');
    this.logger.log(`TicketNotifier: slack ${this.webhook ? 'enabled' : 'OFF'}`);
  }

  isEnabled(): boolean {
    return !!this.webhook;
  }

  /** Extract the "Nội dung ảnh" / first verbatim line from the description for a short preview. */
  private preview(description?: string | null): string | undefined {
    if (!description) return undefined;
    const ocr = description.match(/Nội dung ảnh:\s*(.+)/);
    if (ocr) return ocr[1].trim().slice(0, 280);
    const line = description
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('•'));
    return line ? line.replace(/^•\s*/, '').slice(0, 280) : undefined;
  }

  async notifyCreated(p: TicketCreatedPayload): Promise<void> {
    if (!this.webhook) return;
    try {
      const link = this.browseBase ? `${this.browseBase}${p.jiraIssueKey}` : p.jiraIssueKey;
      const meta = [
        p.customerName ? `*Khách:* ${p.customerName}` : null,
        p.priority ? `*Ưu tiên:* ${p.priority}` : null,
        p.module ? `*Hệ thống:* ${p.module}` : null,
        p.issueCategory ? `*Loại:* ${p.issueCategory}` : null,
      ]
        .filter(Boolean)
        .join('  ·  ');
      const prev = this.preview(p.description);
      // Link to the ticket inside OUR system (web app), plus the Jira link.
      const appLink = this.appUrl ? `${this.appUrl}/tickets/${p.ticketId}` : '';
      const links = [
        appLink ? `<${appLink}|:mag: Xem trong hệ thống>` : null,
        link !== p.jiraIssueKey ? `<${link}|:link: Mở Jira ${p.jiraIssueKey}>` : null,
      ]
        .filter(Boolean)
        .join('   ');

      // Slack Block Kit shapes; typed as any[] because @slack/types' Block union doesn't
      // narrow object literals (context.elements) — the webhook accepts the runtime JSON.
      const blocks: any[] = [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `:tickets: *Ticket mới* ${p.jiraIssueKey}\n*${p.summary}*`,
          },
        },
      ];
      if (meta) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: meta }] });
      if (prev) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `:memo: ${prev}` }] });
      if (links) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: links } });

      await this.webhook.send({
        text: `:tickets: *Ticket mới* ${p.jiraIssueKey}: ${p.summary}`,
        blocks,
      });
    } catch (err: any) {
      this.logger.warn(`Slack ticket notify failed for ${p.jiraIssueKey}: ${err?.message}`);
    }
  }
}
