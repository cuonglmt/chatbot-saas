import { Controller, Post, Get, Body, Query, Req, HttpCode, Logger, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { Public } from '../../modules/auth/decorators/public.decorator';
import { Roles } from '../../modules/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../modules/auth/guards/roles.guard';
import { ZaloChatwootBridgeService } from './zalo-chatwoot-bridge.service';
import { ZaloTokenService } from './zalo-token.service';
import { ZaloGroupContextService } from './zalo-group-context.service';
import { ZaloGroupMessageStore } from './zalo-group-message-store.service';
import { ConfigService } from '@nestjs/config';

/**
 * Receives webhooks from Zalo OA and forwards messages to Chatwoot.
 * Also handles Chatwoot outgoing webhook (agent replies -> Zalo).
 *
 * Endpoints:
 *   POST /api/v1/zalo/webhook          - Zalo OA webhook (incoming messages)
 *   POST /api/v1/zalo/chatwoot-hook    - Chatwoot outgoing webhook (agent replies -> Zalo)
 *   POST /api/v1/zalo/init-token       - Initialize Zalo tokens manually
 *   GET  /api/v1/zalo/webhook          - Zalo webhook URL verification
 */
@Controller('zalo')
export class ZaloWebhookController {
  private readonly logger = new Logger(ZaloWebhookController.name);
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly oaSecret: string;

  constructor(
    private readonly bridge: ZaloChatwootBridgeService,
    private readonly tokenService: ZaloTokenService,
    private readonly config: ConfigService,
    private readonly groupContext: ZaloGroupContextService,
    private readonly groupMessageStore: ZaloGroupMessageStore,
  ) {
    this.appId = this.config.get('ZALO_APP_ID', '');
    this.appSecret = this.config.get('ZALO_APP_SECRET', '');
    this.oaSecret = this.config.get('ZALO_OA_SECRET', '');
  }

  /**
   * Zalo OA webhook - receives messages from Zalo users.
   *
   * Zalo event payload format:
   * {
   *   "app_id": "1146340769716635387",
   *   "oa_id": "4433...",
   *   "user_id": "238347498...",
   *   "event_name": "user_send_text",
   *   "timestamp": "1602560967477",
   *   "message_id": "unique_id",
   *   "message": { "text": "hello" },
   *   "sender": { "id": "...", "name": "...", "avatar": "..." },  // v2 compat
   *   "recipient": { "id": "..." }                                 // v2 compat
   * }
   */
  @Public()
  @Post('webhook')
  @HttpCode(200)
  async handleZaloWebhook(@Body() body: any, @Req() req: Request) {
    try {
      // Verify signature if secret is configured
      if (this.oaSecret) {
        const signature = req.headers['x-zevent-signature'] as string;
        const rawBody = (req as any).rawBody
          ? (req as any).rawBody.toString('utf8')
          : JSON.stringify(body);
        if (signature && !this.verifySignature(rawBody, body, signature)) {
          this.logger.warn('Invalid Zalo webhook signature');
          return { status: 'error', reason: 'invalid signature' };
        }
      }

      // Normalize event format (support both v2 and v3 formats)
      const eventName = body.event_name || body.event || '';
      const oaId = body.oa_id || body.recipient?.id || '';
      const userId = body.user_id || body.sender?.id || '';
      const userName = body.sender?.name || '';
      const userAvatar = body.sender?.avatar || '';
      const messageId = body.message_id || body.message?.msg_id || '';
      const message = body.message || {};

      this.logger.debug(`Zalo webhook: event=${eventName}, user=${userId}, oa=${oaId}`);

      // Record EVERY group message (customer + OA/ASM replies, @-mention or not) into the
      // per-group context buffer. Group id is in recipient.id; one OA serves many groups.
      // Best-effort, non-blocking, no bridge/trigger — feeds the ticket's "Bối cảnh nhóm".
      const groupId = eventName.includes('group') ? String(body.recipient?.id || '') : '';
      if (groupId) {
        const isOa = eventName.startsWith('oa_send');
        const rawText = String(message.text || message.caption || '');
        const hasMention = !!oaId && rawText.includes(oaId);
        const imgUrl = eventName.includes('image')
          ? String(message.url || message.attachments?.[0]?.payload?.url || '')
          : '';
        const gtext = String(
          message.text ||
            message.caption ||
            (eventName.includes('image') ? '[Hình ảnh]' : eventName.includes('file') ? '[File]' : ''),
        ).trim();
        if (gtext) {
          void this.groupContext.record(groupId, {
            t: Date.now(),
            oa: isOa,
            s: userId,
            name: userName || (isOa ? 'ASM/OA' : 'Khách'),
            text: gtext,
            // Rescue images sent WITHOUT @ (those aren't bridged): keep the url so the ticket can
            // still OCR + re-host them. @-images are bridged normally → handled by the batch.
            img: !isOa && !hasMention && imgUrl ? imgUrl : undefined,
          });
          // Durably persist the SAME message (esp. oa_send ASM replies, which never reach
          // Chatwoot) so the relearning loop can pair Q&A later. Best-effort; never blocks.
          const cfg = this.bridge.getConfigByOaId(oaId);
          if (cfg) {
            void this.groupMessageStore.persist({
              chatwootInboxId: cfg.chatwootInboxId,
              system: cfg.system,
              zaloGroupId: groupId,
              senderZaloId: userId,
              isOa,
              senderName: userName || (isOa ? 'ASM/OA' : 'Khách'),
              text: gtext,
              imgUrl: imgUrl || undefined,
              eventTs: new Date(Number(body.timestamp) || Date.now()),
            });
          }
        }
      }

      // Only handle user-sent messages
      if (!eventName.includes('user_send')) {
        return { status: 'ignored', reason: `event: ${eventName}` };
      }

      if (!oaId || !userId) {
        return { status: 'error', reason: 'missing user_id or oa_id' };
      }

      // Find which Chatwoot inbox this OA maps to
      const oaConfig = this.bridge.getConfigByOaId(oaId);
      if (!oaConfig) {
        this.logger.warn(`Unknown Zalo OA: ${oaId}`);
        return { status: 'error', reason: `unknown OA: ${oaId}` };
      }

      // GROUP messages: only act when the OA is @-mentioned. Zalo encodes a mention inline
      // as "[@<oaId>]" in the text. Group channels are full of operational chatter (booking
      // trucks/containers, phone numbers) that must NOT become tickets — only messages that
      // explicitly tag the OA are real support requests. 1-1 DMs to the OA are always handled.
      const requireMention = this.config.get('ZALO_REQUIRE_OA_MENTION', 'true') !== 'false';
      if (requireMention && eventName.includes('group')) {
        const text = String(message.text || message.caption || '');
        if (!oaId || !text.includes(oaId)) {
          this.logger.debug(`Zalo group message without @OA mention; ignoring`);
          return { status: 'ignored', reason: 'group message without @OA mention' };
        }
      }

      // Extract message content + real attachment (for image/file) based on event type.
      let content = '';
      let attachment: { url: string; name: string; type: string } | undefined;
      if (eventName.includes('text')) {
        content = message.text || '';
      } else if (eventName.includes('image')) {
        const url = message.url || message.attachments?.[0]?.payload?.url || '';
        if (url) {
          attachment = { url, name: 'image.jpg', type: 'image' };
          content = message.text || '';
        } else {
          content = '[Hinh anh]';
        }
      } else if (eventName.includes('file')) {
        const url = message.attachments?.[0]?.payload?.url || message.payload?.url || '';
        const name =
          message.payload?.name || message.attachments?.[0]?.payload?.name || 'attachment';
        if (url) {
          attachment = { url, name, type: 'file' };
        } else {
          content = `[File] ${name}`;
        }
      } else if (eventName.includes('sticker')) {
        content = '[Sticker]';
      } else if (eventName.includes('location')) {
        content = `[Vi tri] ${message.latitude || ''},${message.longitude || ''}`;
      } else {
        content = `[${eventName}]`;
      }

      if (!content && !attachment) {
        return { status: 'ignored', reason: 'empty message' };
      }

      // Fetch user info if name not in payload
      let senderName = userName;
      if (!senderName) {
        try {
          senderName = await this.fetchUserName(oaConfig.oaId, userId);
        } catch {
          senderName = `Zalo User ${userId.substring(0, 8)}`;
        }
      }

      // Push to Chatwoot
      const result = await this.bridge.pushMessageToChatwoot(
        oaConfig.inboxIdentifier,
        userId,
        senderName,
        userAvatar || undefined,
        content,
        messageId,
        attachment,
      );

      // Map this Chatwoot conversation to its Zalo group so the orchestrator can pull the
      // group thread (reporter + ASM) as context when building the ticket.
      if (groupId) {
        void this.groupContext.mapConversation(result.conversationId, groupId, userId);
      }

      this.logger.log(
        `Zalo->Chatwoot: ${senderName} [${oaConfig.system}] conv=${result.conversationId}`,
      );
      return { status: 'ok', ...result };
    } catch (error: any) {
      this.logger.error(`Zalo webhook error: ${error.message}`);
      return { status: 'error', message: error.message };
    }
  }

  /**
   * Chatwoot outgoing webhook - forwards agent replies to Zalo.
   * Point Chatwoot inbox webhook_url to this endpoint.
   */
  @Public()
  @Post('chatwoot-hook')
  @HttpCode(200)
  async handleChatwootOutgoing(@Body() body: any) {
    try {
      const { event, message_type, content, conversation, contact, inbox } = body;

      if (event !== 'message_created' || message_type !== 'outgoing') {
        return { status: 'ignored' };
      }

      // Skip bot messages to avoid loops
      if (body.sender?.type === 'agent_bot') {
        return { status: 'ignored', reason: 'bot message' };
      }

      const inboxId = inbox?.id || conversation?.inbox_id;
      const oaConfig = this.bridge.getConfigByInboxId(inboxId);
      if (!oaConfig) {
        return { status: 'ignored', reason: 'not a Zalo inbox' };
      }

      const zaloUserId = contact?.identifier;
      if (!zaloUserId || !content) {
        return { status: 'ignored', reason: !zaloUserId ? 'no zalo user id' : 'empty content' };
      }

      const accessToken = await this.tokenService.getAccessToken(oaConfig.oaId);
      const result = await this.bridge.sendZaloMessage(accessToken, zaloUserId, content);

      if (result.error !== 0) {
        this.logger.error(`Zalo send failed to ${zaloUserId}: ${result.message}`);
      }

      return { status: result.error === 0 ? 'ok' : 'error', zaloError: result.error };
    } catch (error: any) {
      this.logger.error(`Chatwoot hook error: ${error.message}`);
      return { status: 'error', message: error.message };
    }
  }

  /**
   * OAuth callback: Zalo redirects here with ?code=&oa_id= after the OA admin
   * grants permission. Exchanges the code for access+refresh tokens and stores
   * them. Use this as redirect_uri in the permission link:
   *   https://oauth.zaloapp.com/v4/oa/permission?app_id=<ZALO_APP_ID>
   *     &redirect_uri=https%3A%2F%2Fslg-chatbot.sahus.online%2Fapi%2Fv1%2Fzalo%2Foauth-callback
   * (Before this endpoint existed, the redirect landed on the SPA which dropped
   * the ?code and bounced to /users — the code was lost.)
   * Public by design: the code is single-use, expires in minutes, and can only
   * be minted by an OA admin consenting; exchanging requires our app secret.
   */
  @Public()
  @Get('oauth-callback')
  async oauthCallback(@Query('code') code?: string, @Query('oa_id') oaId?: string) {
    if (!code) {
      return { status: 'error', message: 'Thiếu ?code — hãy mở lại link cấp quyền và Accept.' };
    }
    if (!this.appSecret) {
      return { status: 'error', message: 'ZALO_APP_SECRET chưa cấu hình trên server.' };
    }
    try {
      const resp = await fetch('https://oauth.zaloapp.com/v4/oa/access_token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          secret_key: this.appSecret,
        },
        body: new URLSearchParams({
          app_id: this.appId,
          code,
          grant_type: 'authorization_code',
        }),
      });
      const data: any = await resp.json();
      if (data.error || !data.access_token) {
        this.logger.error(`Zalo code exchange failed: ${JSON.stringify(data).slice(0, 300)}`);
        return { status: 'error', message: 'Đổi code thất bại', zalo: data };
      }

      // The outbound send path resolves tokens by the inbox map's oaId — prod maps all
      // inboxes to 'auto' — so store under 'auto' AND the real oa_id when provided.
      await this.tokenService.initializeToken('auto', data.access_token, data.refresh_token);
      if (oaId && oaId !== 'auto') {
        await this.tokenService.initializeToken(oaId, data.access_token, data.refresh_token);
      }
      this.logger.log(`Zalo OA token obtained via oauth-callback (oa=${oaId ?? 'auto'})`);
      return {
        status: 'ok',
        message: 'Đã nạp token Zalo OA thành công — đường gửi tin ra Zalo đã sẵn sàng.',
        oaId: oaId ?? 'auto',
      };
    } catch (e: any) {
      this.logger.error(`oauth-callback error: ${e?.message}`);
      return { status: 'error', message: e?.message };
    }
  }

  /**
   * Initialize Zalo OA tokens manually. Requires admin JWT.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('init-token')
  @HttpCode(200)
  async initToken(@Body() body: { oaId: string; accessToken: string; refreshToken: string }) {
    if (!body.oaId || !body.refreshToken) {
      return { status: 'error', message: 'oaId and refreshToken required' };
    }
    await this.tokenService.initializeToken(body.oaId, body.accessToken || '', body.refreshToken);
    return { status: 'ok', message: `Tokens initialized for OA ${body.oaId}` };
  }

  /**
   * Zalo webhook URL verification (GET).
   */
  @Public()
  @Get('webhook')
  verifyWebhook(@Query('challenge') challenge: string) {
    return challenge || 'ok';
  }

  /**
   * Verify Zalo webhook signature.
   * Algorithm: SHA256(appId + rawBody + timestamp + oaSecretKey)
   */
  private verifySignature(rawBody: string, body: any, signature: string): boolean {
    try {
      const appId = body.app_id || this.appId;
      const ts = body.timestamp || '';
      // Zalo signs the RAW request body, not a re-serialized copy.
      const expected = createHash('sha256')
        .update(appId + rawBody + ts + this.oaSecret)
        .digest('hex');
      const got = (signature || '').replace(/^mac=/i, '').trim().toLowerCase();
      if (got.length !== expected.length) {
        this.logger.warn(
          `Zalo sig length mismatch: got=${got.length} expected=${expected.length} gotPfx=${got.slice(0, 12)}`,
        );
        return false;
      }
      const ok = timingSafeEqual(Buffer.from(got), Buffer.from(expected));
      if (!ok) {
        // Diagnostic: compare raw-body vs json-stringify hashing to localise the mismatch.
        const alt = createHash('sha256')
          .update(appId + JSON.stringify(body) + ts + this.oaSecret)
          .digest('hex');
        this.logger.warn(
          `Zalo sig mismatch: got=${got.slice(0, 12)} raw=${expected.slice(0, 12)} json=${alt.slice(0, 12)} appId=${appId}`,
        );
      }
      return ok;
    } catch (e: any) {
      this.logger.warn(`Zalo sig verify error: ${e?.message}`);
      return false;
    }
  }

  /**
   * Fetch Zalo user display name via OA API.
   */
  private async fetchUserName(oaId: string, userId: string): Promise<string> {
    const token = await this.tokenService.getAccessToken(oaId);
    const resp = await fetch(
      `https://openapi.zalo.me/v3.0/oa/user/detail?data=${encodeURIComponent(JSON.stringify({ user_id: userId }))}`,
      {
        headers: { access_token: token },
      },
    );
    const data = await resp.json();
    return data.data?.display_name || `Zalo User ${userId.substring(0, 8)}`;
  }
}
