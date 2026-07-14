import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { ChatwootWebhookEventDto, ChatwootEventType } from './dto/chatwoot-webhook-event.dto';
import { ChatwootContactService } from './chatwoot-contact.service';
import { ChatwootConversationService } from './chatwoot-conversation.service';
import { ChatwootMessageService } from './chatwoot-message.service';
import { ChatwootInboxSystemService } from './chatwoot-inbox-system.service';
import { MessageBufferService } from './services/message-buffer.service';
import { PrismaService } from '../../common/services/prisma.service';
import { KnowledgeLearningService } from '../../modules/knowledge-base/knowledge-learning.service';

@Injectable()
export class ChatwootWebhookService {
  private readonly logger = new Logger(ChatwootWebhookService.name);

  // Mapping: inbox_id → organization_id
  private readonly inboxOrgMapping = new Map<string, string>();

  // Allowlist of Chatwoot inbox ids that trigger AI/buffering (fail-closed when empty).
  private readonly aiEnabledInboxes = new Set<string>();

  // Learning loop: capture human-agent answers to escalated questions as KB drafts.
  private readonly learningEnabled: boolean;
  // Legacy Chatwoot-outgoing capture. Real ASM answers arrive via Zalo oa_send group
  // events (handled by the relearning pipeline), NOT Chatwoot outgoing — this path
  // mostly captured mis-extracted group chatter, so it's OFF by default now.
  private readonly chatwootCaptureEnabled: boolean;

  // Agent name(s) belonging to the app's own Chatwoot API token (CSV, lowercased).
  // Their outgoing messages are OUR bot's sends (AI drafts / auto-replies echoed back
  // by the webhook), never a human answer → must never be captured as learned knowledge.
  private readonly appAgentNames = new Set<string>();

  constructor(
    private configService: ConfigService,
    private contactService: ChatwootContactService,
    private conversationService: ChatwootConversationService,
    private messageService: ChatwootMessageService,
    private inboxSystem: ChatwootInboxSystemService,
    private messageBuffer: MessageBufferService,
    private prisma: PrismaService,
    private learning: KnowledgeLearningService,
    @InjectQueue('ai-response') private aiQueue: Queue,
  ) {
    this.loadInboxMapping();
    this.loadAiEnabledInboxes();
    this.learningEnabled = this.configService.get('KB_LEARNING_ENABLED', 'false') === 'true';
    this.chatwootCaptureEnabled =
      this.configService.get('KB_LEARNING_CHATWOOT_CAPTURE', 'false') === 'true';
    (this.configService.get<string>('CHATWOOT_APP_AGENT_NAME', '') || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .forEach((n) => this.appAgentNames.add(n));
    if (this.learningEnabled) this.logger.log('KB learning loop: ENABLED');
  }

  /**
   * Load the AI-enabled inbox allowlist from config (CSV of Chatwoot inbox ids).
   * Empty => no inbox triggers AI (fail-closed).
   */
  private loadAiEnabledInboxes() {
    const raw = this.configService.get<string>('AI_ENABLED_INBOXES', '');
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((id) => this.aiEnabledInboxes.add(id));
    this.logger.log(`AI-enabled inboxes: ${this.aiEnabledInboxes.size || 'none'}`);
  }

  /**
   * Load inbox to organization mapping from config
   * Format: {"inbox_id": "org_uuid"}
   */
  private loadInboxMapping() {
    const mapping = this.configService.get('CHATWOOT_INBOX_ORG_MAPPING', '{}');

    try {
      const parsed = JSON.parse(mapping);
      Object.entries(parsed).forEach(([inboxId, orgId]) => {
        this.inboxOrgMapping.set(inboxId, orgId as string);
      });

      this.logger.log(`Loaded ${this.inboxOrgMapping.size} inbox-to-org mappings`);
    } catch (error) {
      this.logger.error('Failed to parse CHATWOOT_INBOX_ORG_MAPPING:', error);
    }
  }

  /**
   * Main webhook handler - routes to specific event handlers
   */
  async handleWebhook(event: ChatwootWebhookEventDto) {
    const startTime = Date.now();
    // Real Chatwoot payloads carry inbox_id under conversation.inbox_id (and an `inbox`
    // object), not at the top level. Normalize so downstream tenant/AI routing works.
    this.normalizeChatwootPayload(event as any);
    this.logger.log(`Received webhook: ${event.event} (inbox: ${event.inbox_id})`);

    try {
      // Extract tenant context
      const organizationId = this.extractOrganizationId(event);

      // Route to specific handler based on event type
      let result;
      switch (event.event) {
        case ChatwootEventType.MESSAGE_CREATED:
          result = await this.handleMessageCreated(organizationId, event);
          break;

        case ChatwootEventType.CONVERSATION_STATUS_CHANGED:
          result = await this.handleConversationStatusChanged(organizationId, event);
          break;

        case ChatwootEventType.CONVERSATION_UPDATED:
        case ChatwootEventType.CONVERSATION_CREATED:
          result = await this.handleConversationUpdated(organizationId, event);
          break;

        default:
          this.logger.debug(`Unhandled event type: ${event.event}`);
          result = { success: true, message: 'Event ignored' };
      }

      const duration = Date.now() - startTime;
      this.logger.log(`Webhook processed in ${duration}ms`);

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logger.error(`Webhook failed after ${duration}ms:`, error);
      throw error;
    }
  }

  /**
   * Normalize a real Chatwoot webhook payload to the shape our handlers expect.
   *
   * Chatwoot's `message_created` payload differs from our DTO in three places:
   *   - inbox_id lives under `conversation.inbox_id` / `inbox.id`, not top level;
   *   - the contact is `conversation.meta.sender` (or top-level `sender`), not `conversation.contact`;
   *   - the message fields are at the TOP level (+ `conversation.messages[]`), not under `message`,
   *     and message_type there is the string form ("incoming"/"outgoing").
   * We mutate the event in place (it arrives as `any`, validation is bypassed).
   */
  private normalizeChatwootPayload(event: any): void {
    const conv = event.conversation;

    if (event.inbox_id == null) {
      event.inbox_id = conv?.inbox_id ?? event.inbox?.id;
    }

    // account_id lives at top level (event.account.id), not on the conversation.
    if (conv && conv.account_id == null) {
      conv.account_id = event.account?.id ?? event.account_id;
    }

    // Contact: prefer meta.sender, fall back to the top-level sender object.
    if (conv && !conv.contact) {
      const c = conv.meta?.sender || event.sender;
      if (c) {
        conv.contact = {
          id: c.id,
          name: c.name,
          identifier: c.identifier,
          email: c.email ?? undefined,
          phone_number: c.phone_number ?? undefined,
          avatar_url: c.thumbnail || c.avatar || undefined,
        };
      }
    }

    // Message: synthesize from the top-level fields (+ latest conversation.messages entry).
    if (!event.message && (event.message_type != null || event.content != null)) {
      const msgs = Array.isArray(conv?.messages) ? conv.messages : [];
      const m0 = msgs.length ? msgs[msgs.length - 1] : null;
      const senderType = String(
        m0?.sender?.type || conv?.meta?.sender?.type || event.sender?.type || '',
      ).toLowerCase();
      const createdSec =
        typeof m0?.created_at === 'number'
          ? m0.created_at
          : Math.floor(Date.parse(event.created_at || '') / 1000) || undefined;
      event.message = {
        id: event.id ?? m0?.id,
        content: event.content ?? m0?.content ?? '',
        content_type: event.content_type ?? m0?.content_type,
        message_type: event.message_type ?? m0?.message_type,
        sender_type: senderType || (event.message_type === 'incoming' ? 'contact' : 'agent'),
        sender_id: event.sender?.id ?? m0?.sender_id,
        sender_name: event.sender?.name ?? m0?.sender?.name,
        created_at: createdSec,
        attachments: event.attachments ?? m0?.attachments,
        private: event.private ?? m0?.private,
      };
    }
  }

  /**
   * Extract organization ID from inbox ID mapping
   */
  private extractOrganizationId(event: ChatwootWebhookEventDto): string {
    const inboxId = event.inbox_id?.toString();
    if (!inboxId) {
      throw new BadRequestException('Missing inbox_id in webhook payload');
    }
    const orgId = this.inboxOrgMapping.get(inboxId);

    if (!orgId) {
      throw new BadRequestException(
        `Unknown inbox_id: ${inboxId}. Please configure CHATWOOT_INBOX_ORG_MAPPING.`,
      );
    }

    return orgId;
  }

  /**
   * Handle message_created event
   * - Store contact, conversation, message
   * - Queue AI processing job for incoming customer messages
   */
  private async handleMessageCreated(organizationId: string, event: ChatwootWebhookEventDto) {
    const { message, conversation } = event;

    if (!message) {
      throw new BadRequestException('Message data missing in webhook payload');
    }

    // Guard incomplete payloads (missing conversation/contact/inbox) — ignore gracefully (200)
    // instead of throwing, so we never crash on the variety of real Chatwoot payload shapes.
    if (!conversation?.contact || event.inbox_id == null) {
      this.logger.warn('message_created missing conversation/contact/inbox_id; ignoring');
      return { success: true, message: 'Incomplete payload ignored' };
    }

    // Learning loop: a human agent's reply on an escalated (needs-agent) conversation
    // becomes a pending KB draft. Runs before the incoming-only filter below.
    if (this.learningEnabled && this.chatwootCaptureEnabled && message.message_type === 'outgoing') {
      await this.maybeCaptureLearning(organizationId, event as any).catch((e) =>
        this.logger.warn(`KB learning capture failed: ${e?.message}`),
      );
    }

    // Store outgoing replies (human agent replies) so the dashboard shows both sides of the
    // conversation. Never runs AI — that path is incoming-only.
    if (message.message_type === 'outgoing') {
      if (message.private) {
        return { success: true, message: 'Private note skipped' };
      }
      const contact = await this.contactService.findOrCreate(
        organizationId,
        conversation.contact,
        event.inbox_id.toString(),
      );
      const conv = await this.conversationService.findOrCreate(
        organizationId,
        contact.id,
        conversation,
      );

      // Our own bot's auto-reply is echoed back here by Chatwoot as an outgoing message. But the
      // orchestrator already stored that reply locally (sender_type 'bot') the instant it sent it
      // (orchestrator.service.ts:639) — with a random uuid, so createMessage's chatwootMessageId
      // idempotency can't collapse the echo. Storing it again would (a) duplicate the AI reply in
      // the thread and (b) — when CHATWOOT_APP_AGENT_NAME is unset — mislabel the bot as a human
      // agent. Detect the echo by matching a just-stored outgoing message with identical content
      // in this conversation and skip it. Human agent replies never match (distinct content).
      const content = (message.content || '').trim();
      if (content) {
        const dup = await this.prisma.chatwootMessage.findFirst({
          where: {
            conversationId: conv.id,
            messageType: 'outgoing',
            content: message.content || '',
            createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
          },
          select: { id: true },
        });
        if (dup) {
          return { success: true, conversationId: conv.id, messageId: dup.id, ai: 'echo-skipped' };
        }
      }

      // Belt-and-suspenders: if the app's own agent name is configured and matches, label the
      // send agent_bot so the dashboard styles it as bot (covers the rare case where the
      // orchestrator's local store failed and this echo is the only copy).
      if (message.sender_name && this.appAgentNames.has(message.sender_name.toLowerCase())) {
        message.sender_type = 'agent_bot';
      }
      const storedMessage = await this.messageService.createMessage(conv.id, message);
      return {
        success: true,
        conversationId: conv.id,
        messageId: storedMessage.id,
        ai: 'skipped',
      };
    }

    // Only process incoming messages from customers (not outgoing from agents)
    if (message.message_type !== 'incoming' || message.sender_type !== 'contact') {
      this.logger.debug(
        `Skipping non-customer message: type=${message.message_type}, sender=${message.sender_type}`,
      );
      return { success: true, message: 'Message skipped (not from customer)' };
    }

    // 1. Find or create contact
    const contact = await this.contactService.findOrCreate(
      organizationId,
      conversation.contact,
      event.inbox_id.toString(),
    );

    // 2. Find or create conversation
    const conv = await this.conversationService.findOrCreate(
      organizationId,
      contact.id,
      conversation,
    );

    // 3. Store message
    const storedMessage = await this.messageService.createMessage(conv.id, message);

    // 4. AI gating: only allowlisted inboxes trigger AI processing.
    const inboxId = event.inbox_id.toString();
    if (!this.aiEnabledInboxes.has(inboxId)) {
      this.logger.debug(`Inbox ${inboxId} not AI-enabled; stored message only`);
      return {
        success: true,
        contactId: contact.id,
        conversationId: conv.id,
        messageId: storedMessage.id,
        ai: 'skipped',
      };
    }

    const priority = this.determinePriority(conversation);

    // 5. Hand off to the debounce buffer (groups rapid-fire messages into one
    //    batch). Fail-open: on any buffer/Redis error, fall back to enqueuing a
    //    single-message job directly so we never drop a message.
    try {
      if (!this.messageBuffer.isEnabled()) {
        throw new Error('buffer disabled');
      }
      await this.messageBuffer.addMessage({
        conversationId: conv.id,
        messageId: storedMessage.id,
        createdAt: storedMessage.createdAt.getTime(),
        orgId: organizationId,
        chatwootConvId: conversation.id,
        chatwootInboxId: event.inbox_id,
        priority,
        // Attachment present → extend the quiet window for a follow-up text describing the issue.
        hasAttachment: Array.isArray(message.attachments) && message.attachments.length > 0,
      });
      this.logger.log(`Buffered message ${storedMessage.id} (conversation ${conv.id})`);
    } catch (err: any) {
      this.logger.warn(
        `Buffer unavailable (${err?.message}); enqueuing single job for ${storedMessage.id}`,
      );
      await this.aiQueue.add(
        'process-message',
        {
          organizationId,
          conversationId: conv.id,
          messageId: storedMessage.id,
          chatwootConversationId: conversation.id,
          chatwootInboxId: event.inbox_id,
          priority,
        },
        {
          priority,
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 500 },
          // Same long timeout as the buffered path (message-buffer.processor.ts): the global
          // 30s default would kill the orchestrator mid-LLM-pipeline and retry it, duplicating
          // already-persisted ticket/Problem side effects.
          timeout: parseInt(process.env.ORCH_JOB_TIMEOUT_MS ?? '120000', 10),
        },
      );
    }

    return {
      success: true,
      contactId: contact.id,
      conversationId: conv.id,
      messageId: storedMessage.id,
    };
  }

  /**
   * Capture a human agent's reply to an escalated conversation as a pending KB draft.
   * Gated by KB_LEARNING_ENABLED and the 'needs-agent' label (set by the orchestrator
   * when it could not answer). The question is the latest stored customer message.
   */
  private async maybeCaptureLearning(organizationId: string, event: any): Promise<void> {
    // Never learn from internal PRIVATE notes. In particular, when auto-reply is off the
    // orchestrator posts its AI draft as a private note ("🤖 Đề xuất phản hồi (AI)…",
    // orchestrator.service.ts:443) via the app's API token — that is the bot's own
    // unverified guess, not a human answer, and must never become learned knowledge.
    if (event.message?.private ?? event.private) return;

    // Only human agents — skip bots/automation (our own escalation never replies).
    const senderType = String(event.sender?.type || '').toLowerCase();
    if (senderType === 'agent_bot' || senderType === 'bot') return;

    // Skip messages sent by the app's own Chatwoot account (auto-replies echoed back by
    // the webhook arrive as sender.type 'user', so the bot check above misses them).
    const senderName = String(event.sender?.name || event.sender?.available_name || '')
      .trim()
      .toLowerCase();
    if (senderName && this.appAgentNames.has(senderName)) return;

    const answer = String(event.message?.content || event.content || '').trim();
    if (answer.length < 5) return;

    const labels = Array.isArray(event.conversation?.labels) ? event.conversation.labels : [];
    if (!labels.includes('needs-agent')) return;

    const chatwootConvId = event.conversation?.id;
    if (!chatwootConvId) return;
    const ourConv = await this.conversationService.findByChatwootId(String(chatwootConvId));
    if (!ourConv) return;

    const lastIncoming = await this.prisma.chatwootMessage.findFirst({
      where: { conversationId: ourConv.id, senderType: 'contact' },
      orderBy: { createdAt: 'desc' },
      select: { content: true },
    });
    const question = (lastIncoming?.content || '').trim();
    if (question.length < 5) return;

    const system =
      event.inbox_id != null ? this.inboxSystem.resolve(String(event.inbox_id)) : null;

    const res = await this.learning.capture({
      organizationId,
      system,
      question,
      answer,
      chatwootConversationId: Number(chatwootConvId),
      conversationDbId: ourConv.id,
      agentName: event.sender?.name || event.sender?.available_name || null,
    });
    if (res.created) {
      this.logger.log(`KB learning: captured draft from conversation ${chatwootConvId}`);
    }
  }

  /**
   * Handle conversation_status_changed event
   */
  private async handleConversationStatusChanged(
    organizationId: string,
    event: ChatwootWebhookEventDto,
  ) {
    const { conversation } = event;
    if (!conversation?.id) {
      return { success: true, message: 'No conversation id in payload; ignored' };
    }
    const chatwootConvId = conversation.id.toString();

    // Find existing conversation
    const conv = await this.conversationService.findByChatwootId(chatwootConvId);

    if (conv) {
      await this.conversationService.updateStatus(
        conv.id,
        conversation.status,
        conversation.status === 'resolved' ? new Date() : undefined,
      );

      this.logger.log(`Updated conversation ${conv.id} status to: ${conversation.status}`);
    } else {
      this.logger.warn(`Conversation ${chatwootConvId} not found for status update`);
    }

    return { success: true };
  }

  /**
   * Handle conversation_updated/created events
   */
  private async handleConversationUpdated(organizationId: string, event: ChatwootWebhookEventDto) {
    const { conversation } = event;
    if (!conversation?.contact || event.inbox_id == null) {
      return { success: true, message: 'Incomplete payload ignored' };
    }

    // Ensure contact exists
    const contact = await this.contactService.findOrCreate(
      organizationId,
      conversation.contact,
      event.inbox_id.toString(),
    );

    // Update or create conversation
    await this.conversationService.findOrCreate(organizationId, contact.id, conversation);

    return { success: true };
  }

  /**
   * Determine job priority based on conversation attributes
   * Lower number = higher priority
   */
  private determinePriority(conversation: any): number {
    // Check if conversation has priority set
    if (conversation.priority) {
      switch (conversation.priority) {
        case 'critical':
          return 1;
        case 'high':
          return 2;
        case 'medium':
          return 3;
        case 'low':
          return 4;
        default:
          return 3;
      }
    }

    // Default to normal priority
    return 3;
  }
}
