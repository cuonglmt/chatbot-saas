// Strip markdown image links (both local and remote)
const IMAGE_RE = /!\[[^\]]*\]\([^)]+\)/g;
// Strip HTML img tags
const IMG_TAG_RE = /<img[^>]+>/g;
// Strip base64 data URIs that might appear inline
const BASE64_RE = /data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/g;

export function stripImages(content: string): string {
  return content.replace(IMAGE_RE, '').replace(IMG_TAG_RE, '').replace(BASE64_RE, '');
}

export function normalizeBullets(content: string): string {
  return content.replace(/^\+ /gm, '- ');
}

export function removeEmptyLines(content: string): string {
  return content.replace(/\n{3,}/g, '\n\n').trim();
}

export function cleanContent(content: string): string {
  let cleaned = stripImages(content);
  cleaned = normalizeBullets(cleaned);
  cleaned = removeEmptyLines(cleaned);
  return cleaned;
}

export function stripNotionUuid(title: string): string {
  return title.replace(/\s+[a-f0-9]{32}$/i, '').trim();
}
