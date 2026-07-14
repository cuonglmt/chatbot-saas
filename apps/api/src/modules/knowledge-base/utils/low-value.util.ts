/**
 * Heuristics for judging whether a captured (question, answer) text carries any
 * reusable knowledge. Shared by KnowledgeLearningService (capture-time filter)
 * and the triage-learned-drafts script (backlog cleanup) — keep them identical
 * so triage never disagrees with capture.
 */

/**
 * Small-talk / acknowledgement tokens (accent-stripped, lowercase). A message whose
 * every token is in this set is a pleasantry ("cám ơn nhé", "ok rồi em nhé thanks",
 * "dạ vâng ạ") and carries no reusable knowledge → not worth a KB draft.
 */
export const PLEASANTRY = new Set([
  'cam', 'on', 'camon', 'thanks', 'thank', 'thankyou', 'tks', 'tk', 'ty',
  'ok', 'oke', 'okie', 'okey', 'okay', 'oki', 'okla', 'kk',
  'da', 'vang', 'dc', 'duoc', 'ro', 'roi', 'nhe', 'nha', 'na', 'ne', 'nhi',
  'u', 'uh', 'um', 'uhm', 'hi', 'hey', 'hello', 'chao', 'xinchao',
  'a', 'ah', 'ban', 'minh', 'em', 'anh', 'chi', 'ce', 'sep',
  'yes', 'y', 'no', 'k', 'ko', 'kg', 'kh', 'hihi', 'haha', 'vay', 'the', 'ha', 'nao',
]);

export const MIN_MEANINGFUL_CHARS = 8;

export function stripDiacritics(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * True when `raw` is a pleasantry, pure @mentions/emoji, or too little real content
 * to be worth learning. Applied to both the question and the answer.
 */
export function isLowValue(raw: string): boolean {
  // Drop Chatwoot mentions ([@1234567890]) and @handles first — a message that is
  // only mentions has no learnable content.
  const noMentions = (raw || '').replace(/\[@\d+\]/g, ' ').replace(/@\S+/g, ' ');
  const ascii = stripDiacritics(noMentions).toLowerCase();
  const compact = ascii.replace(/[^a-z0-9]+/g, '');
  if (compact.length < MIN_MEANINGFUL_CHARS) return true;
  const tokens = ascii.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) return true;
  if (tokens.every((t) => PLEASANTRY.has(t))) return true;
  return false;
}

/** Normalized-title key for duplicate detection (diacritics-stripped, alnum only). */
export function normalizedTitleKey(title: string): string {
  return stripDiacritics(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}
