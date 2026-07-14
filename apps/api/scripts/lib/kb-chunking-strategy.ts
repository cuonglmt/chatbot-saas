const APPROX_CHARS_PER_TOKEN = 4;
const MAX_CHUNK_TOKENS = 500;
const MAX_CHUNK_CHARS = MAX_CHUNK_TOKENS * APPROX_CHARS_PER_TOKEN;
const OVERLAP_CHARS = 50 * APPROX_CHARS_PER_TOKEN;

export interface Chunk {
  content: string;
  index: number;
  headingContext?: string | null;
}

/**
 * FAQ documents: split by "!@#" separator
 * Each Q&A pair becomes one chunk
 */
export function chunkFaq(content: string): Chunk[] {
  const parts = content.split(/^!@#\s*$/m);
  return parts
    .map((p) => p.trim())
    .filter((p) => p.length > 20) // skip tiny fragments
    .map((p, i) => ({ content: p, index: i }));
}

/**
 * Standard/Custom documents: split by ## headings
 * Large sections get sub-split by token window
 */
export function chunkStandard(content: string): Chunk[] {
  const sections = splitByHeadings(content);
  const chunks: Chunk[] = [];
  let idx = 0;

  for (const section of sections) {
    if (estimateTokens(section.content) <= MAX_CHUNK_TOKENS) {
      chunks.push({ content: section.content, index: idx++, headingContext: section.heading });
    } else {
      // Sub-split large sections
      const subChunks = tokenWindowSplit(section.content, MAX_CHUNK_CHARS, OVERLAP_CHARS);
      for (const sub of subChunks) {
        const prefix = section.heading ? `## ${section.heading}\n\n` : '';
        chunks.push({ content: prefix + sub, index: idx++, headingContext: section.heading });
      }
    }
  }

  return chunks;
}

export const chunkCustom = chunkStandard;

interface Section {
  heading: string | null;
  content: string;
}

function splitByHeadings(content: string): Section[] {
  const lines = content.split('\n');
  const sections: Section[] = [];
  let currentHeading: string | null = null;
  let currentLines: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,3}\s+(.+)/);
    if (headingMatch) {
      if (currentLines.length > 0) {
        const text = currentLines.join('\n').trim();
        if (text.length > 20) {
          sections.push({ heading: currentHeading, content: text });
        }
      }
      currentHeading = headingMatch[1].trim();
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.length > 0) {
    const text = currentLines.join('\n').trim();
    if (text.length > 20) {
      sections.push({ heading: currentHeading, content: text });
    }
  }

  // If no headings found, treat entire content as one section
  if (sections.length === 0 && content.trim().length > 20) {
    sections.push({ heading: null, content: content.trim() });
  }

  return sections;
}

function tokenWindowSplit(text: string, maxChars: number, overlapChars: number): string[] {
  if (text.length <= maxChars) return [text];

  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);

    // Try to break at paragraph or sentence boundary
    if (end < text.length) {
      const searchStart = Math.max(start + maxChars * 0.7, start);
      const breakIdx = text.lastIndexOf('\n\n', end);
      if (breakIdx > searchStart) {
        end = breakIdx;
      } else {
        const sentenceBreak = text.lastIndexOf('. ', end);
        if (sentenceBreak > searchStart) {
          end = sentenceBreak + 1;
        }
      }
    }

    chunks.push(text.slice(start, end).trim());
    start = end - overlapChars;
    if (start >= text.length) break;
  }

  return chunks.filter((c) => c.length > 20);
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / APPROX_CHARS_PER_TOKEN);
}

/**
 * Auto-detect and apply chunking strategy based on category
 */
export function autoChunk(content: string, category: string): Chunk[] {
  if (category === 'FAQ') return chunkFaq(content);
  return chunkStandard(content);
}
