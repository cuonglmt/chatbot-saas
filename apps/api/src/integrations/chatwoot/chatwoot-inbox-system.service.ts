import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Shared service to resolve Chatwoot inbox ID -> system tag (STM, SWM, COS).
 * Reads from CHATWOOT_INBOX_SYSTEM_MAP env var.
 */
@Injectable()
export class ChatwootInboxSystemService {
  private readonly logger = new Logger(ChatwootInboxSystemService.name);
  private readonly inboxSystemMap: Record<string, string>;

  constructor(private config: ConfigService) {
    try {
      this.inboxSystemMap = JSON.parse(
        this.config.get('CHATWOOT_INBOX_SYSTEM_MAP', '{}'),
      );
    } catch {
      this.logger.warn('Invalid CHATWOOT_INBOX_SYSTEM_MAP, using empty map');
      this.inboxSystemMap = {};
    }
    this.logger.log(
      `Inbox-System map: ${Object.entries(this.inboxSystemMap).map(([k, v]) => `${k}->${v}`).join(', ')}`,
    );
  }

  resolve(inboxId: string): string | undefined {
    const system = this.inboxSystemMap[inboxId];
    return system && system !== 'default' ? system : undefined;
  }

  getMap(): Record<string, string> {
    return { ...this.inboxSystemMap };
  }
}
