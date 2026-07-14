import * as path from 'path';

export interface ParsedPath {
  system: 'COS' | 'STM' | 'SWM' | 'default';
  category: 'FAQ' | 'Standard' | 'Custom' | 'Training' | 'General';
  title: string;
  relativePath: string;
}

const NOTION_UUID_RE = /\s+[a-f0-9]{32}$/i;

export function parsePath(filePath: string, baseDir: string): ParsedPath {
  const rel = path.relative(baseDir, filePath);
  const parts = rel.split(path.sep);
  const filename = path.basename(filePath, '.md');

  // Detect system from path segments
  let system: ParsedPath['system'] = 'default';
  for (const part of parts) {
    const upper = part.toUpperCase();
    if (upper.startsWith('COS') || upper.includes('COS ')) system = 'COS';
    else if (upper.startsWith('STM') && !upper.includes('WELCOME')) system = 'STM';
    else if (upper.startsWith('SWM')) system = 'SWM';
    else if (upper.includes('ZALO') && upper.includes('STM')) system = 'STM';
    else if (upper.includes('ZALO') && upper.includes('SWM')) system = 'SWM';
    else if (upper.includes('ZALO') && upper.includes('COS')) system = 'COS';
  }

  // Detect category from path segments
  let category: ParsedPath['category'] = 'General';
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'faq' || lower.startsWith('faq')) category = 'FAQ';
    else if (lower === 'standard' || lower.startsWith('standard')) category = 'Standard';
    else if (lower === 'custom' || lower.startsWith('custom') || lower.startsWith('['))
      category = 'Custom';
    else if (lower.includes('training') || lower.includes('intern') || lower.includes('đào tạo'))
      category = 'Training';
  }

  // Clean title: strip Notion UUID
  const title = filename.replace(NOTION_UUID_RE, '').trim();

  return { system, category, title, relativePath: rel };
}
