import { Controller, Get, Param, Res, NotFoundException, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { Public } from '../modules/auth/decorators/public.decorator';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentOrganization } from '../common/decorators/tenant.decorator';
import { PrismaService } from '../common/services/prisma.service';
import { ImageAgentService } from './services/image-agent.service';

const IMG_NAME_RE = /\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i;

/**
 * Serves attachment bytes re-hosted on our domain + lists a ticket's image attachments for the
 * web UI. The orchestrator stores customer error screenshots in attachments.file_data; this
 * exposes a stable public link (no Chatwoot auth) that we embed in Jira tickets AND show in the
 * realtime ticket list. raw() self-heals: if file_data is missing it downloads from the original
 * Chatwoot url once and caches it, so older attachments become viewable too.
 */
@Controller('attachments')
export class AttachmentController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly imageAgent: ImageAgentService,
  ) {}

  @Public()
  @Get(':id/raw')
  async raw(@Param('id') id: string, @Res() res: Response) {
    const a = await this.prisma.attachment.findUnique({
      where: { id },
      select: { fileData: true, mimeType: true, fileName: true, fileUrl: true },
    });
    if (!a) throw new NotFoundException('Attachment not found');

    let data = a.fileData as unknown as Buffer | null;
    let mime = a.mimeType;

    // Self-heal: never re-hosted yet → fetch from the original url once and cache.
    if (!data && a.fileUrl) {
      const img = await this.imageAgent.fetchImage(a.fileUrl);
      if (img) {
        data = img.bytes;
        mime = img.mime;
        await this.prisma.attachment
          .update({ where: { id }, data: { fileData: img.bytes, mimeType: img.mime } })
          .catch(() => {});
      }
    }
    if (!data) throw new NotFoundException('Attachment not available');

    res.setHeader('Content-Type', mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${(a.fileName || 'file').replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(Buffer.from(data));
  }

  /** Image attachments belonging to a ticket's conversation (for the realtime ticket list). */
  @UseGuards(JwtAuthGuard)
  @Get('by-ticket/:ticketId')
  async byTicket(@CurrentOrganization() orgId: string, @Param('ticketId') ticketId: string) {
    const ticket = await this.prisma.jiraTicket.findFirst({
      where: { id: ticketId, organizationId: orgId },
      select: { conversationId: true, metadata: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    // Orchestrator tickets keep the chatwoot conversation in metadata (FK is null).
    const convId =
      ticket.conversationId ||
      ((ticket.metadata as any)?.chatwootConversationDbId as string | undefined) ||
      null;
    if (!convId) return { data: [] };

    const msgs = await this.prisma.chatwootMessage.findMany({
      where: { conversationId: convId, senderType: 'contact' },
      orderBy: { createdAt: 'asc' },
      select: { attachments: { select: { id: true, fileName: true } } },
    });
    const seen = new Set<string>();
    const data: Array<{ id: string; fileName: string | null }> = [];
    for (const m of msgs) {
      for (const a of m.attachments) {
        // Keep image-looking files only; non-images would just 404 on /raw anyway.
        if (a.fileName && !IMG_NAME_RE.test(a.fileName)) continue;
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        data.push({ id: a.id, fileName: a.fileName });
      }
    }
    return { data };
  }
}
