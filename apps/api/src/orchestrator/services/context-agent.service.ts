import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/common/services/prisma.service';
import { ImageAgentService } from './image-agent.service';
import { ZaloGroupContextService } from '@/integrations/zalo/zalo-group-context.service';

/**
 * Context agent: assembles + curates ALL the evidence around a support request into one block
 * for the ticket body, so the orchestrator stays focused on decisions. Sources:
 *  - the batch's verbatim customer messages,
 *  - @-attached screenshots (OCR + re-host on our domain),
 *  - the reporter's screenshots sent WITHOUT @ (rescued from the group buffer, relevance-gated),
 *  - the surrounding Zalo group thread (reporter's own messages + ASM/OA replies; other members'
 *    chatter dropped).
 * Image relevance is verified via the vision agent (ImageAgentService) before anything is
 * attached. Everything is best-effort — failures degrade gracefully and never throw.
 */
@Injectable()
export class ContextAgentService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly imageAgent: ImageAgentService,
    private readonly groupContext: ZaloGroupContextService,
  ) {}

  /** Resolve the Zalo group NAME for a conversation (id→name from docs/group-zalo.xlsx) so the
   *  ticket is attributed to the real customer group, not a raw id / generic sender. Null if
   *  unknown (not a Zalo group, mapping expired, or id absent from the directory). */
  async resolveGroupName(chatwootConversationId?: number): Promise<string | null> {
    if (!chatwootConversationId) return null;
    const groupId = await this.groupContext.groupForConversation(chatwootConversationId);
    return this.groupContext.groupName(groupId);
  }

  /** Resolve both the Zalo group id (keys GroupRouting for PIC/ASM) and its human name in one
   *  Redis lookup. Either may be null (not a Zalo group, mapping expired, or id absent). */
  async resolveGroup(
    chatwootConversationId?: number,
  ): Promise<{ groupId: string | null; groupName: string | null }> {
    if (!chatwootConversationId) return { groupId: null, groupName: null };
    const groupId = await this.groupContext.groupForConversation(chatwootConversationId);
    return { groupId, groupName: this.groupContext.groupName(groupId) };
  }

  /**
   * Build the source-context block embedded in the ticket description. Returns undefined when
   * there is nothing worth attaching.
   */
  async build(batch: any[], chatwootConversationId?: number): Promise<string | undefined> {
    const appUrl = (this.config.get('APP_URL', '') as string).replace(/\/$/, '');
    const lines: string[] = [];

    // Full customer text of THIS batch (the debounce already waited for the quiet window, so
    // text the customer sent right after the image is in the same batch). We pass it to the
    // vision agent as context so the OCR is guided by what the customer is actually reporting,
    // instead of describing the screenshot blind.
    const issueContext = batch
      .filter((m) => (m.senderType ?? 'contact') === 'contact')
      .map((m) => String(m.content || '').replace(/\[@\d+\]/g, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(' ')
      .slice(0, 1000);

    for (const m of batch) {
      if ((m.senderType ?? 'contact') !== 'contact') continue;
      const text = String(m.content || '')
        .replace(/\[@\d+\]/g, '') // strip @mention markers
        .replace(/[ \t]+/g, ' ')
        .trim();

      const attLines: string[] = [];
      for (const a of m.attachments || []) {
        let link = a.fileUrl;
        let desc: string | null = null;
        try {
          if (this.imageAgent.isEnabled() && a.fileUrl) {
            const img = await this.imageAgent.fetchImage(a.fileUrl);
            if (img) {
              // Re-host on our domain + describe via vision.
              await this.prisma.attachment
                .update({ where: { id: a.id }, data: { fileData: img.bytes, mimeType: img.mime } })
                .then(() => {
                  if (appUrl) link = `${appUrl}/api/v1/attachments/${a.id}/raw`;
                })
                .catch(() => {});
              desc = await this.imageAgent.describe(img.bytes, img.mime, issueContext);
              if (ImageAgentService.isIrrelevant(desc)) desc = null; // keep the link, drop the note
            }
          }
        } catch {
          /* best-effort */
        }
        attLines.push(`📎 ${link}${desc ? `\n     ↳ Nội dung ảnh: ${desc.replace(/\n+/g, ' ')}` : ''}`);
      }

      const parts = [text, ...attLines].filter(Boolean);
      if (parts.length) lines.push(`• ${parts.join('\n  ')}`);
    }

    // Reporter's screenshots sent WITHOUT @ (separate group messages, not bridged): OCR + re-host
    // them from the group buffer so the ticket still carries them.
    const reporterImgLines = await this.buildReporterImageLines(
      batch,
      chatwootConversationId,
      issueContext,
      appUrl,
    );

    // Surrounding Zalo group thread (reporter's other messages + ASM/OA replies) for context.
    const groupBlock = await this.buildGroupContextBlock(batch, chatwootConversationId);

    const sections: string[] = [];
    if (lines.length) sections.push(`--- Nội dung khách hàng (nguyên văn) ---\n${lines.join('\n')}`);
    if (reporterImgLines.length)
      sections.push(`--- Ảnh khách gửi kèm (trong nhóm) ---\n${reporterImgLines.join('\n')}`);
    if (groupBlock) sections.push(groupBlock);
    if (!sections.length) return undefined;
    const block = sections.join('\n\n');
    return block.length > 4500 ? `${block.slice(0, 4500)}…` : block;
  }

  /** OCR + re-host the reporter's NON-@ images captured in the group buffer (those were never
   *  bridged, so they're absent from the batch). Each becomes a re-hosted Attachment linked to
   *  the reporter's batch message. Best-effort, capped, returns 📎 lines. */
  private async buildReporterImageLines(
    batch: any[],
    chatwootConversationId: number | undefined,
    issueContext: string,
    appUrl: string,
  ): Promise<string[]> {
    if (!chatwootConversationId || !this.imageAgent.isEnabled()) return [];
    const targetMsg = batch.find((m) => (m.senderType ?? 'contact') === 'contact');
    if (!targetMsg?.id) return [];

    let ctx: { entries: { img?: string; s: string }[]; reporterId: string };
    try {
      ctx = await this.groupContext.contextForConversation(chatwootConversationId);
    } catch {
      return [];
    }
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const e of ctx.entries) {
      if (!e.img) continue;
      if (ctx.reporterId && e.s !== ctx.reporterId) continue; // reporter's own images only
      if (seen.has(e.img)) continue;
      seen.add(e.img);
      urls.push(e.img);
    }

    const out: string[] = [];
    for (const url of urls.slice(0, 3)) {
      try {
        const img = await this.imageAgent.fetchImage(url);
        if (!img) continue;
        // Verify the image actually belongs to THIS issue before attaching it — these are group
        // images the customer sent without tagging, so they may be about something else.
        const desc = await this.imageAgent.describe(img.bytes, img.mime, issueContext);
        if (!desc || ImageAgentService.isIrrelevant(desc)) continue; // unrelated → don't attach
        const att = await this.prisma.attachment.create({
          data: {
            messageId: targetMsg.id,
            fileName: 'image.jpg',
            fileType: 'image',
            mimeType: img.mime,
            fileSize: img.bytes.length,
            fileUrl: url,
            fileData: img.bytes,
          },
        });
        const link = appUrl ? `${appUrl}/api/v1/attachments/${att.id}/raw` : url;
        out.push(`📎 ${link}\n     ↳ Nội dung ảnh: ${desc.replace(/\n+/g, ' ')}`);
      } catch {
        /* best-effort */
      }
    }
    return out;
  }

  /** Render the recent Zalo group thread as a context block, keeping ONLY the reporter's own
   *  messages + ASM/OA replies (group chatter from other members — e.g. freight-matching posts —
   *  is dropped). Deduped against the batch's verbatim. Undefined when off / nothing relevant. */
  private async buildGroupContextBlock(
    batch: any[],
    chatwootConversationId?: number,
  ): Promise<string | undefined> {
    if (!chatwootConversationId) return undefined;
    let ctx: { entries: { oa: boolean; s: string; name: string; text: string }[]; reporterId: string };
    try {
      ctx = await this.groupContext.contextForConversation(chatwootConversationId);
    } catch {
      return undefined;
    }
    if (!ctx.entries.length) return undefined;

    const norm = (s: string) => s.replace(/\[@\d+\]/g, '').replace(/\s+/g, ' ').trim();
    const seen = new Set(
      batch
        .filter((m) => (m.senderType ?? 'contact') === 'contact')
        .map((m) => norm(String(m.content || '')).toLowerCase()),
    );
    const rendered: string[] = [];
    for (const e of ctx.entries) {
      // Keep only the reporter's own messages and ASM/OA replies — skip other members' chatter.
      if (!e.oa && ctx.reporterId && e.s !== ctx.reporterId) continue;
      const t = norm(String(e.text || ''));
      if (!t || seen.has(t.toLowerCase())) continue;
      rendered.push(`[${e.oa ? 'ASM/OA' : e.name || 'Khách'}] ${t}`);
    }
    if (!rendered.length) return undefined;
    const block = `--- Bối cảnh nhóm (gần đây) ---\n${rendered.slice(-15).join('\n')}`;
    return block.length > 2000 ? `${block.slice(0, 2000)}…` : block;
  }
}
