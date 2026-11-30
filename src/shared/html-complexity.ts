/**
 * Pure HTML complexity analysis, document title extraction, and deterministic
 * artifact identity helpers.
 *
 * Used to decide when an HTML fence in the Chat flow is too complex for an
 * inline preview card and should instead render as a DSH-styled Document
 * Expand Card that opens in the right Sidebar workbench.
 *
 * @module dsh-renderer/shared/html-complexity
 */

import { utf8ByteLength } from './sanitize.ts';

/** Individual heuristic signals contributing to HTML complexity classification. */
export type HtmlComplexityReason =
  | 'meta-override'
  | 'large-size'
  | 'many-lines'
  | 'full-document'
  | 'substantial-script'
  | 'heavy-runtime-api'
  | 'external-assets'
  | 'substantial-style'
  | 'viewport-layout'
  | 'rich-dom'
  | 'app-landmarks'
  | 'interactive-graphics';

/** Measured metrics extracted from an HTML fence. */
export interface HtmlComplexityMetrics {
  readonly bytes: number;
  readonly lines: number;
  readonly tagCount: number;
  readonly landmarkCount: number;
  readonly scriptChars: number;
  readonly styleChars: number;
  readonly isFullDocument: boolean;
  readonly hasScript: boolean;
  readonly hasCanvasOrSvg: boolean;
  readonly hasViewportLayout: boolean;
  readonly hasExternalAssets: boolean;
}

/** Result of classifying whether an HTML fence should open as a Sidebar document card. */
export interface HtmlComplexityAnalysis {
  readonly isComplex: boolean;
  readonly score: number;
  readonly reasons: readonly HtmlComplexityReason[];
  readonly metrics: HtmlComplexityMetrics;
}

/** Minimum composite score required to collapse an HTML fence into a Sidebar document card. */
export const COMPLEX_HTML_SCORE_THRESHOLD = 6;

const GENERIC_TITLES = new Set(['document', 'untitled', 'html', 'index', 'page', 'preview', 'demo']);

const LANDMARK_TAG_RE = /<(?:header|nav|main|aside|section|article|footer|dialog|form|table)(?=[\s/>])/gi;
const ELEMENT_TAG_RE = /<[a-z][a-z0-9-]*(?=[\s/>])/gi;
const FULL_DOC_RE = /<!doctype\s+html\b/i;
const HTML_TAG_RE = /<html\b/i;
const BODY_TAG_RE = /<body\b/i;
const SCRIPT_BLOCK_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const STYLE_BLOCK_RE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const EXTERNAL_ASSET_RE =
  /<script\b[^>]*\bsrc\s*=|<link\b[^>]*\brel\s*=\s*["']?[^"'>]*stylesheet\b[^>]*\bhref\s*=|<link\b[^>]*\bhref\s*=[^>]*\brel\s*=\s*["']?[^"'>]*stylesheet\b/i;
const CANVAS_OR_SVG_RE = /<(?:canvas|svg)(?=[\s/>])/i;
const VIEWPORT_LAYOUT_RE = /(?:min-)?height\s*:\s*(?:100|9\d)(?:d|s|l)?v[hw]\b|position\s*:\s*fixed\b/i;
const HEAVY_RUNTIME_API_RE =
  /\b(?:requestAnimationFrame|getContext\s*\(|WebGL|AudioContext|IntersectionObserver|MutationObserver|ResizeObserver|localStorage|sessionStorage|THREE\.|echarts|Chart\s*\(|d3\.|ReactDOM|createApp)\b/i;
const RESPONSIVE_OR_ANIM_CSS_RE = /@(?:media|keyframes|container)\b/i;

/** Decode common HTML entities in extracted `<title>` / `<h1>` text. */
function decodeBasicEntities(raw: string): string {
  return raw
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&nbsp;', ' ');
}

/** Collapse whitespace and clamp length for a single-line UI title. */
function cleanTitleText(raw: string): string {
  return decodeBasicEntities(raw.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** Check whether fence `meta` contains a standalone flag token (outside key=value quotes). */
function extractMetaTokens(meta?: string): Set<string> {
  const tokens = new Set<string>();
  if (meta === undefined) return tokens;
  const stripped = meta.replace(/\b[a-z_-]+\s*=\s*(?:"[^"]*"|'[^']*'|\S+)/gi, ' ');
  for (const part of stripped.split(/\s+/)) {
    const normalized = part.trim().toLowerCase();
    if (normalized.length > 0) tokens.add(normalized);
  }
  return tokens;
}

/**
 * Analyze an HTML snippet to determine whether it is complex enough to display
 * as a compact Document Expand Card in the Chat flow instead of an inline iframe.
 *
 * Supports explicit fence-meta overrides:
 * - `inline` forces inline preview mode
 * - `sidebar` / `artifact` / `document` forces Document Expand Card mode
 */
export function analyzeHtmlComplexity(code: string, meta?: string): HtmlComplexityAnalysis {
  const bytes = utf8ByteLength(code);
  const trimmed = code.trim();
  const lines = trimmed.length === 0 ? 0 : trimmed.split(/\r?\n/).length;

  let scriptChars = 0;
  let scriptText = '';
  let hasExternalScript = false;
  const withoutScripts = code.replace(SCRIPT_BLOCK_RE, (_full, attrs: string, body: string) => {
    if (/\bsrc\s*=/i.test(attrs)) hasExternalScript = true;
    const cleanBody = body.trim();
    scriptChars += cleanBody.length;
    if (cleanBody.length > 0) scriptText += `${cleanBody}\n`;
    return ' ';
  });

  let styleChars = 0;
  let styleText = '';
  const markupOnly = withoutScripts.replace(STYLE_BLOCK_RE, (_full, body: string) => {
    const cleanBody = body.trim();
    styleChars += cleanBody.length;
    if (cleanBody.length > 0) styleText += `${cleanBody}\n`;
    return ' ';
  });

  const isFullDocument = FULL_DOC_RE.test(code) || (HTML_TAG_RE.test(code) && BODY_TAG_RE.test(code));
  const hasExternalAssets = hasExternalScript || EXTERNAL_ASSET_RE.test(code);
  const hasScript = scriptChars > 0 || hasExternalScript;
  const hasCanvasOrSvg = CANVAS_OR_SVG_RE.test(markupOnly);
  const hasViewportLayout = VIEWPORT_LAYOUT_RE.test(styleText) || VIEWPORT_LAYOUT_RE.test(markupOnly);
  const hasHeavyRuntimeApi = scriptChars > 0 && HEAVY_RUNTIME_API_RE.test(scriptText);
  const hasResponsiveOrAnimCss = styleChars >= 600 && RESPONSIVE_OR_ANIM_CSS_RE.test(styleText);

  const tagCount = markupOnly.match(ELEMENT_TAG_RE)?.length ?? 0;
  const landmarkCount = markupOnly.match(LANDMARK_TAG_RE)?.length ?? 0;

  const metrics: HtmlComplexityMetrics = {
    bytes,
    lines,
    tagCount,
    landmarkCount,
    scriptChars,
    styleChars,
    isFullDocument,
    hasScript,
    hasCanvasOrSvg,
    hasViewportLayout,
    hasExternalAssets,
  };

  const metaTokens = extractMetaTokens(meta);
  if (metaTokens.has('inline')) {
    return { isComplex: false, score: 0, reasons: ['meta-override'], metrics };
  }
  if (metaTokens.has('sidebar') || metaTokens.has('artifact') || metaTokens.has('document')) {
    return { isComplex: true, score: COMPLEX_HTML_SCORE_THRESHOLD, reasons: ['meta-override'], metrics };
  }

  let score = 0;
  const reasons: HtmlComplexityReason[] = [];

  if (bytes >= 8192) {
    score += 5;
    reasons.push('large-size');
  } else if (bytes >= 4096) {
    score += 3;
    reasons.push('large-size');
  } else if (bytes >= 2500) {
    score += 1;
  }

  if (lines >= 150) {
    score += 4;
    reasons.push('many-lines');
  } else if (lines >= 90) {
    score += 2;
    reasons.push('many-lines');
  } else if (lines >= 60) {
    score += 1;
  }

  if (isFullDocument) {
    score += 2;
    reasons.push('full-document');
  }

  if (scriptChars >= 2000) {
    score += 3;
    reasons.push('substantial-script');
  } else if (scriptChars >= 800) {
    score += 2;
    reasons.push('substantial-script');
  } else if (hasScript) {
    score += 1;
  }

  if (hasHeavyRuntimeApi) {
    score += 2;
    reasons.push('heavy-runtime-api');
  }

  if (hasExternalAssets) {
    score += 2;
    reasons.push('external-assets');
  }

  if (styleChars >= 2500) {
    score += 3;
    reasons.push('substantial-style');
  } else if (styleChars >= 1000) {
    score += 2;
    reasons.push('substantial-style');
  }

  if (hasViewportLayout) {
    score += 2;
    reasons.push('viewport-layout');
  }

  if (hasResponsiveOrAnimCss) {
    score += 1;
  }

  if (tagCount >= 60) {
    score += 3;
    reasons.push('rich-dom');
  } else if (tagCount >= 35) {
    score += 2;
    reasons.push('rich-dom');
  }

  if (landmarkCount >= 3) {
    score += 2;
    reasons.push('app-landmarks');
  }

  if (hasCanvasOrSvg && hasScript) {
    score += 2;
    reasons.push('interactive-graphics');
  }

  return {
    isComplex: score >= COMPLEX_HTML_SCORE_THRESHOLD,
    score,
    reasons,
    metrics,
  };
}

/**
 * Derive a concise human-readable document title from fence metadata, `<title>`,
 * or the first `<h1>` heading before falling back to a localized default.
 */
export function deriveHtmlDocumentTitle(code: string, meta?: string, fallback = 'HTML'): string {
  const trimmedMeta = meta?.trim();
  if (trimmedMeta !== undefined && trimmedMeta.length > 0) {
    const titleAttr = /\btitle\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(trimmedMeta);
    const extracted = titleAttr?.[1] ?? titleAttr?.[2] ?? titleAttr?.[3];
    if (extracted !== undefined) {
      const cleaned = cleanTitleText(extracted);
      if (cleaned.length > 0) return cleaned;
    }
  }

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(code);
  const tagTitle = titleTag?.[1] !== undefined ? cleanTitleText(titleTag[1]) : '';
  if (tagTitle.length > 0 && !GENERIC_TITLES.has(tagTitle.toLowerCase())) {
    return tagTitle;
  }

  const headingTag = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(code);
  const headingTitle = headingTag?.[1] !== undefined ? cleanTitleText(headingTag[1]) : '';
  if (headingTitle.length > 0) {
    return headingTitle;
  }

  if (tagTitle.length > 0) {
    return tagTitle;
  }

  return fallback;
}

/** Format a UTF-8 byte count into a compact human-readable size label (e.g. `9.4 KB`). */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 100) return `${kb.toFixed(1)} KB`;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/**
 * Compute a deterministic, collision-resistant artifact id from kind and source code.
 *
 * Using a content-derived id ensures:
 * - Re-clicking the same document card focuses the existing right-Sidebar tab instead of opening duplicates.
 * - Restored right-Sidebar tabs automatically reconnect when the conversation re-mounts after reload.
 */
export function computeArtifactId(kind: 'html' | 'svg', code: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${kind}-${part1}${part2}-${code.length.toString(36)}`;
}
