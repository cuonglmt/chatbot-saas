import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Bridge between Zalo OA and Chatwoot Channel::Api.
 *
 * Simplified approach: Instead of mapping OA ID → inbox,
 * we use a DEFAULT inbox for all Zalo messages and let the system
 * detect SWM/STM/COS from the conversation content (via AI analyzer).
 *
 * If multiple OAs are configured, we support OA ID → inbox mapping.
 * If not, all messages go to the default Zalo inbox.
 */

interface ZaloOaInboxConfig {
  oaId: string;
  inboxIdentifier: string;
  chatwootInboxId: number;
  system: string;
}

@Injectable()
export class ZaloChatwootBridgeService {
  private readonly logger = new Logger(ZaloChatwootBridgeService.name);
  private readonly chatwootBaseUrl: string;
  // Agent-API creds: used to dedupe a Zalo user to ONE Chatwoot contact (by identifier)
  // and reuse its stable per-inbox source_id, so messages thread into one conversation.
  private readonly chatwootApiToken: string;
  private readonly chatwootAccountId: string;
  private readonly oaConfigs: ZaloOaInboxConfig[] = [];
  // Reverse map: inboxId → config (for outgoing)
  private readonly inboxIdMap = new Map<number, ZaloOaInboxConfig>();
  // OA ID → config (for incoming)
  private readonly oaIdMap = new Map<string, ZaloOaInboxConfig>();
  // Default inbox when OA ID is unknown
  private defaultConfig: ZaloOaInboxConfig | null = null;

  // Guards for downloading Zalo attachments before re-uploading to Chatwoot.
  private readonly attachmentMaxBytes: number;
  private readonly attachmentTimeoutMs: number;

  constructor(private readonly config: ConfigService) {
    this.chatwootBaseUrl = this.config.get('CHATWOOT_API_BASE_URL', '');
    this.chatwootApiToken = this.config.get('CHATWOOT_API_TOKEN', '');
    this.chatwootAccountId = this.config.get('CHATWOOT_ACCOUNT_ID', '');
    this.attachmentMaxBytes = parseInt(
      this.config.get('ZALO_ATTACHMENT_MAX_BYTES', '10485760'), // 10 MB
      10,
    );
    this.attachmentTimeoutMs = parseInt(
      this.config.get('ZALO_ATTACHMENT_TIMEOUT_MS', '15000'),
      10,
    );
    this.loadOaConfigs();
  }

  private loadOaConfigs() {
    const raw = this.config.get('ZALO_OA_INBOX_MAP', '');
    if (!raw) {
      this.logger.warn('ZALO_OA_INBOX_MAP not set - Zalo integration disabled');
      return;
    }

    try {
      const configs: ZaloOaInboxConfig[] = JSON.parse(raw);
      for (const cfg of configs) {
        this.oaConfigs.push(cfg);
        this.inboxIdMap.set(cfg.chatwootInboxId, cfg);
        if (cfg.oaId && cfg.oaId !== 'auto') {
          this.oaIdMap.set(cfg.oaId, cfg);
        }
      }
      // First config is default fallback
      this.defaultConfig = configs[0] || null;
      this.logger.log(`Loaded ${configs.length} Zalo OA-Inbox mappings`);
    } catch (e) {
      this.logger.warn(`Invalid ZALO_OA_INBOX_MAP: ${e}`);
    }
  }

  /**
   * Find inbox config by Zalo OA ID.
   * Falls back to default if OA ID not mapped (auto-learn mode).
   */
  getConfigByOaId(oaId: string): ZaloOaInboxConfig | undefined {
    return this.oaIdMap.get(oaId) || this.defaultConfig || undefined;
  }

  /**
   * Find inbox config by Chatwoot inbox ID (for outgoing messages).
   */
  getConfigByInboxId(inboxId: number): ZaloOaInboxConfig | undefined {
    return this.inboxIdMap.get(inboxId);
  }

  /**
   * Push an incoming Zalo message to Chatwoot via Channel::Api.
   */
  async pushMessageToChatwoot(
    inboxIdentifier: string,
    senderZaloId: string,
    senderName: string,
    senderAvatar: string | undefined,
    messageContent: string,
    echoId?: string,
    attachment?: { url: string; name: string; type: string },
  ): Promise<{ contactSourceId: string; conversationId: number; messageId: number }> {
    const baseUrl = `${this.chatwootBaseUrl}/public/api/v1/inboxes/${inboxIdentifier}`;
    const inboxId = this.inboxIdByIdentifier(inboxIdentifier);

    // Step 1: Resolve a STABLE contact source_id for this Zalo user.
    // The public POST /contacts mints a fresh contact_inbox/source_id on every call, which
    // scatters a user's messages across new conversations and defeats clustering. Use the
    // agent API to dedupe the contact by identifier and reuse its canonical per-inbox
    // source_id; only fall back to creating one (public API) for a brand-new contact.
    const contactSourceId = await this.resolveContactSourceId(
      baseUrl,
      inboxId,
      senderZaloId,
      senderName,
      senderAvatar,
    );

    // Step 2: Find or create conversation.
    // Chatwoot's POST .../conversations ALWAYS creates a new one, so posting per message
    // scattered each Zalo message into its own conversation — defeating the debounce buffer
    // (which groups by conversation) and producing one ticket per message instead of one per
    // cluster. Reuse the contact's latest still-open conversation; only create when none.
    let conversationId: number | undefined;
    try {
      const listResp = await fetch(`${baseUrl}/contacts/${contactSourceId}/conversations`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      if (listResp.ok) {
        const list = await listResp.json();
        const convs = Array.isArray(list) ? list : list?.payload || [];
        const reusable = convs
          .filter((c: any) => c && c.id && c.status !== 'resolved')
          .sort((a: any, b: any) => (b.id || 0) - (a.id || 0))[0];
        conversationId = reusable?.id;
      }
    } catch (e: any) {
      this.logger.warn(`List Chatwoot conversations failed (${e?.message}); creating a new one`);
    }

    if (!conversationId) {
      const convResp = await fetch(`${baseUrl}/contacts/${contactSourceId}/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const conversation = await convResp.json();
      conversationId = conversation.id;

      if (!conversationId) {
        throw new Error(`Failed to create Chatwoot conversation: ${JSON.stringify(conversation)}`);
      }
    }

    // Step 3: Create message. With an attachment, download from the Zalo URL and
    // upload to Chatwoot as a real file (multipart). On any failure, fall back to
    // a plain text message with a placeholder so the message is never dropped.
    const messagesUrl = `${baseUrl}/contacts/${contactSourceId}/conversations/${conversationId}/messages`;
    let message: any;

    if (attachment) {
      try {
        message = await this.createMessageWithAttachment(
          messagesUrl,
          messageContent,
          echoId,
          attachment,
        );
      } catch (e: any) {
        this.logger.warn(
          `Attachment upload failed (${e?.message}); falling back to text placeholder`,
        );
        const placeholder =
          messageContent ||
          (attachment.type === 'image' ? `[Hinh anh] ${attachment.url}` : `[File] ${attachment.name}`);
        message = await this.createTextMessage(messagesUrl, placeholder, echoId);
      }
    } else {
      message = await this.createTextMessage(messagesUrl, messageContent, echoId);
    }

    this.logger.debug(`Zalo->Chatwoot: user=${senderName}, conv=${conversationId}, msg=${message.id}`);
    return { contactSourceId, conversationId, messageId: message.id };
  }

  /** Map a public inbox identifier back to its numeric Chatwoot inbox id. */
  private inboxIdByIdentifier(inboxIdentifier: string): number | undefined {
    return this.oaConfigs.find((c) => c.inboxIdentifier === inboxIdentifier)?.chatwootInboxId;
  }

  /**
   * Resolve a stable per-inbox contact source_id for a Zalo user.
   * Prefers the agent API (dedupe by identifier → canonical source_id) so repeat messages
   * thread into the same contact/conversation. Falls back to creating a contact via the
   * public API for a brand-new user (or when agent creds / inbox id are unavailable).
   */
  private async resolveContactSourceId(
    publicBase: string,
    inboxId: number | undefined,
    senderZaloId: string,
    senderName: string,
    senderAvatar: string | undefined,
  ): Promise<string> {
    if (this.chatwootApiToken && this.chatwootAccountId && inboxId) {
      try {
        const acct = `${this.chatwootBaseUrl}/api/v1/accounts/${this.chatwootAccountId}`;
        const headers = { api_access_token: this.chatwootApiToken };
        const searchResp = await fetch(
          `${acct}/contacts/search?q=${encodeURIComponent(senderZaloId)}`,
          { headers },
        );
        if (searchResp.ok) {
          const data = await searchResp.json();
          const list: any[] = data?.payload || [];
          const contact =
            list.find((c) => c?.identifier === senderZaloId) || (list.length === 1 ? list[0] : null);
          if (contact?.id) {
            // Canonical per-inbox source_id (one stable value Chatwoot keeps for the contact).
            const ciResp = await fetch(`${acct}/contacts/${contact.id}/contactable_inboxes`, {
              headers,
            });
            if (ciResp.ok) {
              const ci = await ciResp.json();
              const match = (ci?.payload || []).find((x: any) => x?.inbox?.id === inboxId);
              if (match?.source_id) return match.source_id;
            }
            // Fallback: a source_id for this inbox from the search payload.
            const fromSearch = (contact.contact_inboxes || []).find(
              (x: any) => x?.inbox?.id === inboxId,
            );
            if (fromSearch?.source_id) return fromSearch.source_id;
          }
        }
      } catch (e: any) {
        this.logger.warn(
          `Agent-API contact lookup failed (${e?.message}); falling back to public create`,
        );
      }
    }

    // Brand-new contact (or no agent creds): create via the public API.
    const resp = await fetch(`${publicBase}/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: senderZaloId, name: senderName, avatar_url: senderAvatar }),
    });
    const contact = await resp.json();
    if (!contact.source_id) {
      throw new Error(
        `Failed to create Chatwoot contact for Zalo user ${senderZaloId}: ${JSON.stringify(contact)}`,
      );
    }
    return contact.source_id;
  }

  /** Create a plain text message in Chatwoot. */
  private async createTextMessage(messagesUrl: string, content: string, echoId?: string) {
    const resp = await fetch(messagesUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, echo_id: echoId }),
    });
    return resp.json();
  }

  /**
   * Download a file from a (Zalo) URL and upload it to Chatwoot as a real
   * attachment via multipart/form-data. Uses global fetch/FormData/Blob (Node 18+);
   * fetch sets the multipart boundary header automatically.
   */
  private async createMessageWithAttachment(
    messagesUrl: string,
    content: string,
    echoId: string | undefined,
    attachment: { url: string; name: string; type: string },
  ) {
    // Download with a timeout so a slow/hanging Zalo CDN can't pin the webhook.
    const fileResp = await fetch(attachment.url, {
      signal: AbortSignal.timeout(this.attachmentTimeoutMs),
    });
    if (!fileResp.ok) {
      throw new Error(`download ${fileResp.status}`);
    }
    // Reject oversized files up-front (when advertised) to avoid buffering a
    // huge payload into memory.
    const declared = Number(fileResp.headers.get('content-length') || 0);
    if (declared > this.attachmentMaxBytes) {
      throw new Error(`attachment too large: ${declared} > ${this.attachmentMaxBytes}`);
    }
    const arrayBuffer = await fileResp.arrayBuffer();
    if (arrayBuffer.byteLength > this.attachmentMaxBytes) {
      throw new Error(`attachment too large: ${arrayBuffer.byteLength} > ${this.attachmentMaxBytes}`);
    }
    const mimeType = fileResp.headers.get('content-type') || 'application/octet-stream';
    const blob = new Blob([arrayBuffer], { type: mimeType });

    const form = new FormData();
    if (content) form.append('content', content);
    if (echoId) form.append('echo_id', echoId);
    form.append('attachments[]', blob, attachment.name);

    const resp = await fetch(messagesUrl, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(this.attachmentTimeoutMs),
    });
    if (!resp.ok) {
      throw new Error(`upload ${resp.status}`);
    }
    return resp.json();
  }

  /**
   * Send a message to Zalo user via Zalo OA Send Message API.
   */
  async sendZaloMessage(
    accessToken: string,
    recipientZaloId: string,
    text: string,
  ): Promise<{ error: number; message: string }> {
    const resp = await fetch('https://openapi.zalo.me/v3.0/oa/message/cs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        access_token: accessToken,
      },
      body: JSON.stringify({
        recipient: { user_id: recipientZaloId },
        message: { text },
      }),
    });

    const data = await resp.json();
    if (data.error !== 0) {
      this.logger.error(`Zalo send failed: ${data.error} - ${data.message}`);
    }
    return data;
  }

  /**
   * Send a message INTO a Zalo group via the OA Group Message API. This is the
   * delivery path for group conversations (customer support groups) — distinct
   * from sendZaloMessage, which is a 1-1 CS message keyed by user_id and cannot
   * reach a group. Verified working against /v3.0/oa/group/message with
   * recipient.group_id (error:0). Requires the OA to have group messaging.
   */
  async sendZaloGroupMessage(
    accessToken: string,
    groupId: string,
    text: string,
  ): Promise<{ error: number; message: string }> {
    const resp = await fetch('https://openapi.zalo.me/v3.0/oa/group/message', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        access_token: accessToken,
      },
      body: JSON.stringify({
        recipient: { group_id: groupId },
        message: { text },
      }),
    });

    const data = await resp.json();
    if (data.error !== 0) {
      this.logger.error(`Zalo group send failed (group=${groupId}): ${data.error} - ${data.message}`);
    }
    return data;
  }
}
