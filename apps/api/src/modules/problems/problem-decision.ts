import { ProblemAction, ProblemCandidate } from './interfaces/problem-match.interface';

export interface DecisionThresholds {
  /** Cosine similarity at/above which a candidate is a definite match. */
  simHigh: number;
  /** Lower threshold applied to candidates from the SAME conversation. An ongoing chat is a
   *  strong signal it's the same issue, so a reworded/fragmented repeat (whose cosine lands in
   *  the 0.70–0.85 gray zone) should still match instead of spawning a duplicate ticket.
   *  Defaults to simHigh when omitted. */
  simHighSameConv?: number;
  /** The current issue's conversation id, used to recognise same-conversation candidates. */
  conversationId?: string | null;
}

export interface Decision {
  action: ProblemAction;
  problem: ProblemCandidate | null;
  similarity: number;
  matchedBy: 'refcode' | 'vector' | null;
}

const OPEN_STATUSES = new Set(['open', 'reopened']);

/**
 * Pure decision: given similarity candidates (any order) and the issue's
 * reference codes, decide whether this issue is NEW, should APPEND to an
 * existing open problem, or REOPEN a resolved/closed one.
 *
 * Rules (conservative — gray-zone below simHigh is treated as NO match):
 *  1. Reference-code overlap with any candidate ⇒ match it (matchedBy='refcode').
 *  2. Else the most-similar candidate with similarity ≥ simHigh ⇒ match (matchedBy='vector').
 *  3. Else ⇒ new.
 * On a match, the action is APPEND when the matched problem is still open/reopened,
 * otherwise REOPEN.
 */
export function decide(
  candidates: ProblemCandidate[],
  refCodes: string[],
  thresholds: DecisionThresholds,
): Decision {
  // 1. Reference-code match — strongest signal, independent of similarity rank.
  if (refCodes.length > 0) {
    const refSet = new Set(refCodes);
    const byRef = candidates.find((c) => c.referenceCodes?.some((r) => refSet.has(r)));
    if (byRef) {
      return { ...toMatch(byRef), matchedBy: 'refcode', similarity: byRef.similarity };
    }
  }

  // 2. Vector match — best candidate that meets ITS threshold. Same-conversation candidates
  //    use the lower simHighSameConv (catches reworded/fragmented repeats in one chat).
  const sameConv = thresholds.simHighSameConv ?? thresholds.simHigh;
  const thresholdFor = (c: ProblemCandidate) =>
    thresholds.conversationId && c.conversationId === thresholds.conversationId
      ? sameConv
      : thresholds.simHigh;

  let best: ProblemCandidate | null = null;
  for (const c of candidates) {
    if (c.similarity >= thresholdFor(c) && (best === null || c.similarity > best.similarity)) {
      best = c;
    }
  }
  if (best) {
    return { ...toMatch(best), matchedBy: 'vector', similarity: best.similarity };
  }

  // 3. No match.
  const top = candidates.reduce<ProblemCandidate | null>(
    (b, c) => (b === null || c.similarity > b.similarity ? c : b),
    null,
  );
  return { action: 'new', problem: null, similarity: top?.similarity ?? 0, matchedBy: null };
}

function toMatch(c: ProblemCandidate): { action: ProblemAction; problem: ProblemCandidate } {
  return { action: OPEN_STATUSES.has(c.status) ? 'append' : 'reopen', problem: c };
}
