/**
 * Email-body cleaning for the orchestrator's email-intake path.
 *
 * Customer emails arriving via the Chatwoot Email Channel carry quoted reply history and
 * signatures. Feeding those verbatim into the conversation analyzer makes it re-extract OLD
 * content (duplicate issues) or anchor on signature noise. `cleanEmailBody` strips the quoted
 * trailer + common signatures, keeping only what the customer actually wrote in THIS reply.
 *
 * Pure + best-effort: the original message stays untouched in the DB; only the copy passed to
 * the analyzer is cleaned. When in doubt it keeps text (never returns empty if there was input).
 */

// Lines that mark the start of a quoted reply trailer — everything from here down is dropped.
const QUOTE_BOUNDARY = [
  // "On Mon, Jan 1, 2026 at 10:00 AM John <a@b.com> wrote:"
  /^\s*On\b.{0,200}\bwrote:\s*$/i,
  // Vietnamese Gmail: "Vào ... đã viết:" (no \b around đã — \b is unreliable before non-ASCII)
  /^\s*Vào .{0,200}đã viết:\s*$/i,
  /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i,
  /^\s*-{2,}\s*Forwarded message\s*-{2,}\s*$/i,
  /^\s*_{5,}\s*$/, // Outlook divider line
  // Outlook header block start
  /^\s*From:\s.+$/i,
  /^\s*Từ:\s.+$/i,
];

// Signature delimiters — drop from the delimiter line onward.
const SIGNATURE_BOUNDARY = [
  /^\s*--\s*$/, // RFC 3676 signature delimiter
  /^\s*--\s+\S/, // tolerant "-- Name"
];

export function cleanEmailBody(input: string | null | undefined): string {
  if (!input) return '';
  // Normalize newlines; keep a working copy.
  const lines = String(input).replace(/\r\n?/g, '\n').split('\n');

  const kept: string[] = [];
  for (const line of lines) {
    if (QUOTE_BOUNDARY.some((re) => re.test(line))) break;
    if (SIGNATURE_BOUNDARY.some((re) => re.test(line))) break;
    // Drop fully-quoted lines (">", ">>", "> text").
    if (/^\s*>+/.test(line)) continue;
    kept.push(line);
  }

  const cleaned = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  // Safety: if cleaning removed everything (e.g. the whole body was a quote-style reply),
  // fall back to the original trimmed text so we never analyze an empty string.
  if (!cleaned) return String(input).replace(/\r\n?/g, '\n').trim();
  return cleaned;
}
