import { Problem } from '@prisma/client';

/** What to do with an extracted issue relative to the Problem store. */
export type ProblemAction = 'new' | 'append' | 'reopen';

/** A lightweight Problem row returned by the similarity search. */
export interface ProblemCandidate {
  id: string;
  title: string;
  status: string;
  ticketId: string | null;
  referenceCodes: string[];
  similarity: number; // cosine similarity in [0, 1]
  conversationId: string | null; // source ChatwootConversation.id (for same-conversation dedup)
}

/** Input to ProblemMatchService.resolve — an issue extracted from a conversation. */
export interface ProblemMatchInput {
  organizationId: string;
  customerId?: string | null;
  conversationId?: string | null; // ChatwootConversation.id
  title: string; // issue summary
  description: string;
  system?: string;
  category?: string;
  subCategory?: string | null;
  priority?: string;
  /** Optional precomputed reference codes; extracted from title+description when omitted. */
  referenceCodes?: string[];
}

/** Result of the (pure-read) decision. Mutating the store is the caller's job. */
export interface ProblemMatchResult {
  action: ProblemAction;
  /** Matched existing problem for append/reopen; null for 'new'. */
  problem: ProblemCandidate | null;
  /** Best candidate similarity (0 when no candidates). */
  similarity: number;
  matchedBy: 'refcode' | 'vector' | null;
  /** Embedding computed for the input, so the caller can persist without re-embedding. */
  embedding: number[];
  referenceCodes: string[];
}

/** Options for ProblemStoreService.findSimilar. */
export interface FindSimilarOptions {
  customerId?: string | null;
  conversationId?: string | null;
  sinceDays: number;
  topK: number;
  minSimilarity: number;
}

export type { Problem };
