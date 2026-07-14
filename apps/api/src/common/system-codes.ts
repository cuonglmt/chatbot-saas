/**
 * Canonical set of product systems a request / ticket / KB article can belong to.
 * Single source of truth: parseSystemFromGroupName, RAG scoping (vector-search),
 * Jira routing (ticket-agent) and the conversation analyzer all reference these,
 * so a new system is introduced in exactly one place.
 */
export const SYSTEM_CODES = ['STM', 'SWM', 'COS'] as const;
export type SystemCode = (typeof SYSTEM_CODES)[number];

/** System codes plus the 'default' sentinel (unknown / unscoped → search-all). */
export const SYSTEM_SELECTORS = [...SYSTEM_CODES, 'default'] as const;
export type SystemSelector = (typeof SYSTEM_SELECTORS)[number];

/**
 * Canonicalize any system-code tag to its uppercase form (e.g. 'stm' → 'STM'), leaving every
 * other tag (Training, FAQ, category tags, …) untouched. Applied when KB tags are written so
 * RAG system-scoping (which matches the canonical uppercase codes) never misses a KB row that
 * was tagged with the wrong case.
 */
export function canonicalizeSystemTags(tags: string[]): string[] {
  return tags.map((t) =>
    (SYSTEM_CODES as readonly string[]).includes(t.toUpperCase()) ? t.toUpperCase() : t,
  );
}
