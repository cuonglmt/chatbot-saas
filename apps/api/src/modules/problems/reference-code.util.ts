/**
 * Extract business reference codes from free text — DO/DI/ST/THP/PO followed by
 * digits, or any standalone 6+ digit number. Mirrors the regex used by
 * ticket-scheduler.service.ts so dedup behaves consistently.
 *
 * Returns uppercased, whitespace-normalized, de-duplicated codes.
 */
const REFERENCE_CODE_REGEX = /(?:DI|DO|ST|THP|PO)[:\s]*\d+|\b\d{6,}\b/gi;

export function extractReferenceCodes(text: string): string[] {
  if (!text) return [];
  const matches = text.match(REFERENCE_CODE_REGEX) || [];
  const normalized = matches.map((m) => m.replace(/[:\s]+/g, '').toUpperCase());
  return Array.from(new Set(normalized));
}
