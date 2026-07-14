import { ProblemAction } from '@/modules/problems/interfaces/problem-match.interface';

export interface ReplyPart {
  summary: string;
  action: ProblemAction;
  reply: string;
  jiraIssueKey?: string | null;
}

const ACTION_NOTE: Record<ProblemAction, string> = {
  new: 'đã ghi nhận',
  append: 'đã cập nhật vào yêu cầu đang xử lý',
  reopen: 'đã mở lại yêu cầu trước đó',
};

/**
 * Merge per-issue reply fragments into ONE customer-facing message.
 * - 0 parts → the provided fallback text (a general Q&A reply).
 * - 1 part  → its reply verbatim (no numbering).
 * - N parts → a numbered summary, each line noting the action + ticket key.
 */
export function aggregateReply(parts: ReplyPart[], fallback = ''): string {
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].reply;

  const lines = parts.map((p, i) => {
    const ticket = p.jiraIssueKey ? ` (mã ${p.jiraIssueKey})` : '';
    const note = ACTION_NOTE[p.action];
    const body = p.reply ? ` ${p.reply}` : '';
    return `${i + 1}. ${p.summary} — ${note}${ticket}.${body}`;
  });
  return `Mình ghi nhận ${parts.length} vấn đề:\n${lines.join('\n')}`;
}
