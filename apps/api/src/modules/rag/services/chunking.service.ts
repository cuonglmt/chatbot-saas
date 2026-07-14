import { Injectable, Logger } from '@nestjs/common';
import { encode, decode } from 'gpt-tokenizer';
import { ChunkResult } from '../interfaces/embedding.interface';

@Injectable()
export class ChunkingService {
  private readonly logger = new Logger(ChunkingService.name);
  private readonly DEFAULT_CHUNK_SIZE = 512;
  private readonly DEFAULT_OVERLAP = 128;

  /**
   * Structure-aware chunking for markdown KB docs.
   *
   * The old version sliced a fixed 512-token window over the raw text, which split
   * procedures mid-step and detached headings from their bodies → incoherent chunks and
   * poor retrieval. This version:
   *   1. cleans export artifacts ("!@#") and excessive blank lines;
   *   2. splits the doc by markdown headings (#..######) into coherent sections;
   *   3. emits one chunk per section, sub-splitting only oversized sections by token window;
   *   4. prefixes every chunk with a "docTitle › heading" context header so the embedding
   *      captures the topic (a putaway chunk becomes "QUY TRÌNH NHẬP › Putaway …").
   * Heading-less content falls back to plain token-window splitting (old behavior).
   */
  chunkContent(
    content: string,
    options: { chunkSize?: number; overlap?: number; docTitle?: string } = {},
  ): ChunkResult[] {
    const { chunkSize = this.DEFAULT_CHUNK_SIZE, overlap = this.DEFAULT_OVERLAP, docTitle } = options;

    const cleaned = this.clean(content);
    const sections = this.splitByHeadings(cleaned);
    const chunks: ChunkResult[] = [];
    let index = 0;

    for (const sec of sections) {
      // Context header = the section heading (the local topic — meaningful). Fall back to the
      // doc title ONLY for the pre-heading intro section. This avoids the noisy/redundant
      // "GenericDocTitle › GenericDocTitle" prefix when Notion titles are auto-generated
      // (e.g. "B THIẾT LẬP"), which diluted some embeddings.
      const header = sec.heading?.trim() || docTitle?.trim() || '';
      const body = sec.text.trim();
      if (!body) continue;

      const bodyTokens = encode(body);
      if (bodyTokens.length <= chunkSize) {
        chunks.push(this.make(header, body, index++));
      } else {
        // Oversized section → token-window sub-split, each part keeps the header context.
        const step = Math.max(1, chunkSize - overlap);
        for (let i = 0; i < bodyTokens.length; i += step) {
          const part = decode(bodyTokens.slice(i, Math.min(i + chunkSize, bodyTokens.length))).trim();
          if (part) chunks.push(this.make(header, part, index++));
          if (i + chunkSize >= bodyTokens.length) break;
        }
      }
    }

    this.logger.debug(`Chunked into ${chunks.length} structure-aware chunks (docTitle=${docTitle ?? '—'})`);
    return chunks;
  }

  /** Strip Notion export artifacts and collapse excessive whitespace. */
  private clean(content: string): string {
    return (
      content
        .replace(/!@#/g, ' ')
        // Embedded images: whole markdown image with a data: URI first (removes the
        // caption husk too), then bare data:image URIs, then any leftover raw base64
        // run. Threshold 120 + charset without ./-/_/%/: so URLs, hex hashes and
        // Vietnamese prose can never match.
        .replace(/!\[[^\]]*\]\(data:[^)]*\)/g, ' ')
        .replace(/data:image\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=]+/gi, ' ')
        .replace(/[A-Za-z0-9+/]{120,}={0,2}/g, ' ')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    );
  }

  /** Split markdown into sections at heading lines; carry text before the first heading. */
  private splitByHeadings(content: string): Array<{ heading: string | null; text: string }> {
    const lines = content.split('\n');
    const sections: Array<{ heading: string | null; text: string }> = [];
    let cur: { heading: string | null; text: string } | null = null;

    for (const line of lines) {
      const md = line.match(/^#{1,6}\s+(.*\S)\s*$/);
      // Some Notion exports use bold-numbered section headers instead of '#', e.g.
      // "**1. Các quy tắc...**", "**1.4.** ...". Treat a line that STARTS with bold + a
      // digit as a section break (not mid-paragraph bold). Conservative: requires the line
      // to begin with "**<digit>" so normal "**Bước 1:**"/bold emphasis won't trigger it.
      const boldNum = !md && /^\s*\*\*\s*\d+(?:\.\d+)*\.?/.test(line);
      if (md || boldNum) {
        if (cur) sections.push(cur);
        const heading = md
          ? md[1].trim()
          : line.replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
        cur = { heading, text: '' };
      } else {
        if (!cur) cur = { heading: null, text: '' };
        cur.text += line + '\n';
      }
    }
    if (cur) sections.push(cur);
    return sections.length ? sections : [{ heading: null, text: content }];
  }

  private make(header: string, body: string, index: number): ChunkResult {
    const content = header ? `${header}\n${body}` : body;
    return {
      content,
      index,
      metadata: { tokenCount: encode(content).length, startToken: 0, endToken: 0 },
    };
  }

  countTokens(text: string): number {
    return encode(text).length;
  }

  estimateChunkCount(text: string, chunkSize: number = 512, overlap: number = 128): number {
    const tokenCount = this.countTokens(text);
    const step = chunkSize - overlap;
    return Math.ceil(tokenCount / step);
  }
}
