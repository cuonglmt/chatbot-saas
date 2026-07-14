/**
 * Sanitize raw Zalo group-message text for KB-facing use (gap questions, pairing
 * transcripts). The webhook stores mention tokens (`[@<oaId>]`) and media
 * placeholders (`[Hình ảnh]`, `[File] ...`) verbatim — useful in ticket/context
 * views, pure noise in a "customer question". Strip-at-read only: the stored
 * text stays untouched for ContextAgent/ticket consumers.
 */

// Exact placeholder strings injected by zalo-webhook.controller.ts (both the
// accented group-recording path and the ASCII bridge path).
const PLACEHOLDER_RE = /\[(?:Hình ảnh|Hinh anh|File|Sticker|Vị trí|Vi tri)\]/g;
const MENTION_RE = /\[@[^\]]*\]/g;

export function sanitizeZaloText(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(MENTION_RE, ' ')
    .replace(PLACEHOLDER_RE, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}
