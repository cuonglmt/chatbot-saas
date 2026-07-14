import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../modules/auth/guards/roles.guard';
import { Roles } from '../../../modules/auth/decorators/roles.decorator';
import { CurrentOrganization } from '../../../common/decorators/tenant.decorator';
import { PrismaService } from '@/common/services/prisma.service';
import { sanitizeZaloText } from '../../../modules/relearning/zalo-text.util';

@Controller('conversations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'agent', 'viewer')
export class ConversationsController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(
    @CurrentOrganization() orgId: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    const p = Math.max(1, parseInt(page));
    const ps = Math.min(100, Math.max(1, parseInt(pageSize)));

    const where: Record<string, unknown> = { organizationId: orgId };
    if (status && status !== 'all') where.status = status;
    if (search) {
      where.contact = {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { phoneNumber: { contains: search } },
        ],
      };
    }

    const [data, total] = await Promise.all([
      this.prisma.chatwootConversation.findMany({
        where: where as any,
        include: {
          contact: { select: { id: true, name: true, email: true, phoneNumber: true } },
        },
        orderBy: { lastMessageAt: 'desc' },
        skip: (p - 1) * ps,
        take: ps,
      }),
      this.prisma.chatwootConversation.count({ where: where as any }),
    ]);

    return {
      data,
      pagination: {
        page: p,
        pageSize: ps,
        total,
        totalPages: Math.max(1, Math.ceil(total / ps)),
      },
    };
  }

  @Get(':id')
  async getOne(@CurrentOrganization() orgId: string, @Param('id') id: string) {
    const conversation = await this.prisma.chatwootConversation.findFirst({
      where: { id, organizationId: orgId },
      include: {
        // externalId (Zalo reporter id) is used to pull this reporter's ASM/OA replies
        // out of zalo_group_messages — see mergeZaloAsmReplies below.
        contact: {
          select: { id: true, name: true, email: true, phoneNumber: true, externalId: true },
        },
      },
    });

    if (!conversation) {
      return { error: 'Not found', statusCode: 404 };
    }

    const messages = await this.prisma.chatwootMessage.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });

    // Zalo group conversations only carry the customer's incoming side in chatwoot_messages;
    // the ASM/OA answers are typed straight into the Zalo group app and never reach Chatwoot,
    // so they live only in zalo_group_messages. Merge the ones @-mentioning this reporter back
    // in as outgoing "agent" messages so the dashboard shows both sides of the conversation.
    const merged = await this.mergeZaloAsmReplies(orgId, conversation, messages);

    return { ...conversation, messages: merged };
  }

  /**
   * Fold this reporter's ASM/OA replies (from zalo_group_messages) into the message list.
   *
   * Attribution is precise-by-mention: ASM in a Zalo group answers a specific person by
   * tagging their Zalo id inline as "[@<zaloId>]", and that zaloId is stored as the contact's
   * externalId. So we pull is_oa rows whose text mentions this contact — no group mapping
   * needed (a group serves many reporters; the mention is what ties a reply to one person).
   *
   * Scoped to THIS conversation's active window: a contact can own several conversations over
   * time (reopened / multiple tickets) that all share externalId, so an unbounded query would
   * leak an old conversation's ASM answers into a newer one. We bound by the stored customer
   * messages' timestamps (+ a trailing buffer for a late reply) and keep the NEWEST matches.
   *
   * Read-only, best-effort: any failure returns the original messages untouched.
   */
  private async mergeZaloAsmReplies(
    orgId: string,
    conversation: { contact?: { externalId?: string | null } | null },
    messages: any[],
  ): Promise<any[]> {
    const externalId = conversation.contact?.externalId?.trim();
    // Zalo ids are long numeric strings; skip anything else (email/other channels) so the
    // scan never runs for non-Zalo conversations. Need at least one message to anchor the window.
    if (!externalId || !/^\d{5,}$/.test(externalId) || messages.length === 0) return messages;

    const HOUR = 60 * 60 * 1000;
    const times = messages.map((m) => new Date(m.createdAt).getTime());
    const gte = new Date(Math.min(...times) - HOUR); // small lead-in
    const lte = new Date(Math.max(...times) + 24 * HOUR); // ASM often answers after the last customer msg

    try {
      const asm = await this.prisma.zaloGroupMessage.findMany({
        where: {
          organizationId: orgId,
          isOa: true,
          text: { contains: `[@${externalId}]` },
          eventTs: { gte, lte },
        },
        orderBy: { eventTs: 'desc' }, // newest first, then cap — never drop the latest replies
        take: 200,
      });
      if (asm.length === 0) return messages;

      const synthetic = asm
        .map((m) => {
          const content = sanitizeZaloText(m.text);
          // Drop entries that sanitize to nothing and carry no image (pure mention/placeholder).
          if (!content && !m.imgUrl) return null;
          return {
            id: `zgm-${m.id}`,
            chatwootMessageId: null,
            conversationId: (conversation as any).id ?? null,
            content,
            messageType: 'outgoing',
            contentType: 'text',
            senderType: 'agent',
            senderId: m.senderZaloId,
            senderName: m.senderName || 'ASM/OA',
            private: false,
            createdAt: m.eventTs,
            source: 'zalo-group',
            attachments: m.imgUrl
              ? [{ id: `zgm-att-${m.id}`, fileType: 'image', fileUrl: m.imgUrl }]
              : [],
          };
        })
        .filter(Boolean);

      return [...messages, ...synthetic].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    } catch {
      // Never let the ASM merge break the conversation view.
      return messages;
    }
  }
}
