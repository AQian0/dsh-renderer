/**
 * Non-destructive prose media extractor for the `conversation.chat.turnTail` fallback.
 *
 * DSH's built-in `MarkdownText` currently rejects `data:image/*` Markdown image
 * destinations and renders raw HTML (`<img>`, `<svg>`) as literal escaped text.
 * This module scans Assistant prose *outside* code fences and inline code spans
 * to recover those visual items without duplicating fenced `html`/`svg` blocks.
 *
 * @module dsh-renderer/shared/media-extractor
 */

import { prepareSvgForImage, utf8ByteLength } from './sanitize.ts';

/** Extracted image or SVG item ready for fallback presentation in `turnTail`. */
export interface ExtractedMediaItem {
  /** Stable deduplication key derived from item kind and normalized content. */
  readonly key: string;
  /** Media kind: raster/data-URI/HTTP image vs standalone inline SVG. */
  readonly kind: 'image' | 'svg';
  /** Safe `data:image/*` or `http(s)://` URL (for `kind: 'image'`), or sanitized SVG markup (for `kind: 'svg'`). */
  readonly source: string;
  /** Human-readable caption or alt text. */
  readonly alt: string;
}

/** Options bounding fallback media extraction. */
export interface ExtractMediaOptions {
  /** Maximum UTF-8 bytes allowed for any single extracted item. */
  readonly maxContentBytes: number;
  /** Maximum total items returned per Turn. */
  readonly maxItems?: number | undefined;
}

const SAFE_DATA_IMAGE_URI_RE =
  /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml)(?:;[^,\s)]*)?,[^\s)]+$/i;

const SAFE_HTTP_IMAGE_URI_RE = /^https?:\/\/[^\s"'<>]+$/i;

/**
 * Blank out fenced code blocks (`` ``` `` or `~~~`) and inline code spans (`` `...` ``)
 * while preserving string length so downstream prose scanning never matches code examples
 * or fences already handled by `conversation.chat.markdown.fence`.
 */
export function stripMarkdownCode(markdown: string): string {
  const lines = markdown.split('\n');
  const outLines: string[] = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  for (const line of lines) {
    if (fenceChar === null) {
      const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (open !== null) {
        fenceChar = open[1]![0] as '`' | '~';
        fenceLen = open[1]!.length;
        outLines.push('');
        continue;
      }
      // Blank inline code spans on non-fence lines.
      outLines.push(stripInlineCodeSpans(line));
    } else {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close !== null && close[1]![0] === fenceChar && close[1]!.length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
      outLines.push('');
    }
  }

  return outLines.join('\n');
}

function stripInlineCodeSpans(line: string): string {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] !== '`') {
      out += line[i];
      i += 1;
      continue;
    }
    let tickCount = 0;
    while (i + tickCount < line.length && line[i + tickCount] === '`') {
      tickCount += 1;
    }
    const closer = '`'.repeat(tickCount);
    const closeIdx = line.indexOf(closer, i + tickCount);
    if (closeIdx === -1) {
      out += line.slice(i, i + tickCount);
      i += tickCount;
    } else {
      out += ' ';
      i = closeIdx + tickCount;
    }
  }
  return out;
}

/** Read an HTML attribute value (quoted or unquoted) from a single tag string. */
function readTagAttr(tagSource: string, attrName: string): string | undefined {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`, 'i');
  const match = re.exec(tagSource);
  if (match === null) return undefined;
  return match[1] ?? match[2] ?? match[3];
}

/**
 * Extract fallback media items (`data:image/*` Markdown images, raw HTML `<img>` tags,
 * and raw inline `<svg>...</svg>` blocks) from Assistant prose.
 *
 * Returns items in document appearance order, deduplicated and bounded by `maxContentBytes`
 * and `maxItems`.
 */
export function extractFallbackMedia(markdown: string, options: ExtractMediaOptions): ExtractedMediaItem[] {
  const maxItems = options.maxItems ?? 12;
  if (markdown.length === 0 || maxItems <= 0) return [];

  const prose = stripMarkdownCode(markdown);
  const candidates: Array<{ index: number; item: ExtractedMediaItem }> = [];
  const seen = new Set<string>();

  const pushUnique = (index: number, item: ExtractedMediaItem): void => {
    if (seen.has(item.key)) return;
    if (utf8ByteLength(item.source) > options.maxContentBytes) return;
    seen.add(item.key);
    candidates.push({ index, item });
  };

  // 1. Markdown data:image/* images: `![alt](data:image/...)` or `![alt](<data:image/...>)`.
  const mdDataImgRe = /!\[([^\]]*)\]\(\s*<?(data:image\/[^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/gi;
  for (const match of prose.matchAll(mdDataImgRe)) {
    const rawUrl = (match[2] ?? '').trim();
    if (!SAFE_DATA_IMAGE_URI_RE.test(rawUrl)) continue;
    const alt = (match[1] ?? '').trim() || 'Image';
    pushUnique(match.index ?? 0, {
      key: `img:${rawUrl}`,
      kind: 'image',
      source: rawUrl,
      alt,
    });
  }

  // 2. Raw HTML `<img ...>` tags (which DSH's MarkdownText renders as literal text).
  const htmlImgRe = /<img\b[^>]*>/gi;
  for (const match of prose.matchAll(htmlImgRe)) {
    const tag = match[0];
    const src = readTagAttr(tag, 'src')?.trim();
    if (src === undefined || src.length === 0) continue;
    if (!SAFE_DATA_IMAGE_URI_RE.test(src) && !SAFE_HTTP_IMAGE_URI_RE.test(src)) continue;
    const alt = readTagAttr(tag, 'alt')?.trim() || readTagAttr(tag, 'title')?.trim() || 'Image';
    pushUnique(match.index ?? 0, {
      key: `img:${src}`,
      kind: 'image',
      source: src,
      alt,
    });
  }

  // 3. Raw inline `<svg ...>...</svg>` blocks outside fences.
  const inlineSvgRe = /<svg\b[\s\S]*?<\/svg>/gi;
  for (const match of prose.matchAll(inlineSvgRe)) {
    const rawSvg = match[0];
    if (utf8ByteLength(rawSvg) > options.maxContentBytes) continue;
    const prepared = prepareSvgForImage(rawSvg);
    if (prepared === null) continue;
    const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(prepared);
    const alt = titleMatch?.[1]?.trim() || 'SVG graphic';
    pushUnique(match.index ?? 0, {
      key: `svg:${prepared}`,
      kind: 'svg',
      source: prepared,
      alt,
    });
  }

  candidates.sort((a, b) => a.index - b.index);
  return candidates.slice(0, maxItems).map((entry) => entry.item);
}
