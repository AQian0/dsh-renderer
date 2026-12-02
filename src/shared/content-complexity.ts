/**
 * Pure content complexity analysis, document title extraction, language labels,
 * and deterministic artifact identity helpers across HTML, SVG, Markdown, data,
 * and general code fences.
 *
 * Used to decide when a Markdown fence in the Chat flow is too complex or long
 * for comfortable inline reading and should instead render as a DSH-styled
 * Document Expand Card that opens in the right Sidebar workbench.
 *
 * @module dsh-renderer/shared/content-complexity
 */

import { utf8ByteLength } from './sanitize.ts';

/** Artifact presentation category used across the Chat card and Sidebar workbench. */
export type ArtifactContentKind = 'html' | 'svg' | 'code';

/** Broad document family used for complexity scoring and card iconography. */
export type ContentCategory = 'html' | 'svg' | 'markdown' | 'data' | 'diff' | 'code';

/** Individual heuristic signals contributing to complexity classification. */
export type ContentComplexityReason =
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
  | 'interactive-graphics'
  | 'rich-vector'
  | 'text-heavy-diagram'
  | 'large-canvas'
  | 'vector-defs'
  | 'dense-code'
  | 'wide-lines'
  | 'structured-data'
  | 'multi-section-doc'
  | 'large-diff';

/** Measured metrics extracted from a fence body. */
export interface ContentComplexityMetrics {
  readonly bytes: number;
  readonly lines: number;
  readonly maxLineLength: number;
  readonly tagCount?: number | undefined;
  readonly landmarkCount?: number | undefined;
  readonly scriptChars?: number | undefined;
  readonly styleChars?: number | undefined;
  readonly primitiveCount?: number | undefined;
  readonly textNodeCount?: number | undefined;
  readonly symbolCount?: number | undefined;
  readonly headingCount?: number | undefined;
}

/** Result of classifying whether a fence should collapse into a Sidebar document card. */
export interface ContentComplexityAnalysis {
  readonly isComplex: boolean;
  readonly category: ContentCategory;
  readonly score: number;
  readonly reasons: readonly ContentComplexityReason[];
  readonly metrics: ContentComplexityMetrics;
}

/** Minimum composite score required to collapse a fence into a Sidebar document card. */
export const COMPLEX_CONTENT_SCORE_THRESHOLD = 6;

const GENERIC_TITLES = new Set(['document', 'untitled', 'html', 'svg', 'index', 'page', 'preview', 'demo']);

// HTML patterns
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

// SVG patterns
const SVG_PRIMITIVE_RE = /<(?:path|rect|circle|ellipse|polygon|polyline|line|text|tspan|use|image|g)(?=[\s/>])/gi;
const SVG_DEFS_FEATURE_RE = /<(?:linearGradient|radialGradient|filter|marker|pattern|clipPath|mask)(?=[\s/>])/gi;
const SVG_TEXT_RE = /<text(?=[\s/>])/gi;
const SVG_VIEWBOX_RE = /\bviewBox\s*=\s*["']?\s*[-\d.]+\s+[-\d.]+\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)/i;
const SVG_WIDTH_RE = /<svg\b[^>]*\bwidth\s*=\s*["']?(\d+(?:\.\d+)?)(?:px)?["']?/i;
const SVG_HEIGHT_RE = /<svg\b[^>]*\bheight\s*=\s*["']?(\d+(?:\.\d+)?)(?:px)?["']?/i;

// General code/doc/data patterns
const MARKDOWN_LANGS = new Set(['md', 'markdown', 'mdx', 'rst', 'adoc', 'asciidoc', 'tex', 'latex']);
const DATA_LANGS = new Set(['json', 'jsonc', 'json5', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv', 'ini', 'graphql']);
const DIFF_LANGS = new Set(['diff', 'patch']);
const CODE_SYMBOL_RE =
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|const|let|var|def|fn|pub\s+(?:fn|struct|enum|trait|mod)|struct|enum|trait|impl|func|package|module|CREATE\s+(?:TABLE|VIEW|FUNCTION|INDEX))\b/gim;
const DATA_ENTRY_RE = /^\s*(?:"[^"]+"\s*:|[a-zA-Z0-9_.-]+\s*:|<[a-zA-Z][\w:-]*[\s>])/gm;
const MARKDOWN_HEADING_RE = /^#{1,6}\s+\S/gm;
const DIFF_FILE_RE = /^(?:diff --git |\+\+\+ )/gm;
const DIFF_HUNK_RE = /^@@\s+-\d+/gm;

const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  html: 'HTML',
  htm: 'HTML',
  xhtml: 'HTML',
  svg: 'SVG',
  'svg+xml': 'SVG',
  xml: 'XML',
  css: 'CSS',
  scss: 'SCSS',
  less: 'Less',
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  mts: 'TypeScript',
  cts: 'TypeScript',
  py: 'Python',
  python: 'Python',
  json: 'JSON',
  jsonc: 'JSONC',
  json5: 'JSON5',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  md: 'Markdown',
  markdown: 'Markdown',
  mdx: 'MDX',
  sh: 'Shell',
  bash: 'Bash',
  zsh: 'Shell',
  shell: 'Shell',
  sql: 'SQL',
  go: 'Go',
  rs: 'Rust',
  rust: 'Rust',
  java: 'Java',
  kt: 'Kotlin',
  kotlin: 'Kotlin',
  swift: 'Swift',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  cxx: 'C++',
  cc: 'C++',
  cs: 'C#',
  csharp: 'C#',
  php: 'PHP',
  rb: 'Ruby',
  ruby: 'Ruby',
  diff: 'Diff',
  patch: 'Patch',
  csv: 'CSV',
  graphql: 'GraphQL',
  dockerfile: 'Dockerfile',
  txt: 'Text',
  text: 'Text',
};

const EXTENSION_BY_LANG: Readonly<Record<string, string>> = {
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  svg: 'svg',
  'svg+xml': 'svg',
  xml: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  js: 'js',
  javascript: 'js',
  jsx: 'jsx',
  mjs: 'mjs',
  cjs: 'cjs',
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  py: 'py',
  python: 'py',
  json: 'json',
  jsonc: 'jsonc',
  json5: 'json5',
  yaml: 'yaml',
  yml: 'yml',
  toml: 'toml',
  md: 'md',
  markdown: 'md',
  mdx: 'mdx',
  sh: 'sh',
  bash: 'sh',
  zsh: 'sh',
  shell: 'sh',
  sql: 'sql',
  go: 'go',
  rs: 'rs',
  rust: 'rs',
  java: 'java',
  kt: 'kt',
  swift: 'swift',
  c: 'c',
  cpp: 'cpp',
  cs: 'cs',
  php: 'php',
  rb: 'rb',
  diff: 'diff',
  patch: 'patch',
  csv: 'csv',
};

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

/** Extract standalone flag tokens from fence `meta` (outside `key=value` pairs). */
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

/** Compute line count and longest line length in one pass. */
function measureLines(code: string): { readonly lines: number; readonly maxLineLength: number } {
  const trimmed = code.trim();
  if (trimmed.length === 0) return { lines: 0, maxLineLength: 0 };
  const split = trimmed.split(/\r?\n/);
  let maxLineLength = 0;
  for (const line of split) {
    if (line.length > maxLineLength) maxLineLength = line.length;
  }
  return { lines: split.length, maxLineLength };
}

const HTML_FENCE_ALIASES = new Set(['html', 'htm', 'xhtml']);
const SVG_FENCE_ALIASES = new Set(['svg', 'svg+xml']);

/**
 * Strip leading UTF-8 BOM, whitespace, XML declarations (`<?xml ...?>`),
 * `<!DOCTYPE ...>` prologs, and `<!-- ... -->` comments to inspect the root tag.
 */
function stripXmlProlog(source: string): string {
  let cursor = source.startsWith('\uFEFF') ? 1 : 0;
  while (cursor < source.length) {
    // Skip whitespace
    while (cursor < source.length && /\s/.test(source[cursor]!)) {
      cursor += 1;
    }
    if (source.startsWith('<?', cursor)) {
      const end = source.indexOf('?>', cursor + 2);
      if (end === -1) return '';
      cursor = end + 2;
      continue;
    }
    if (source.startsWith('<!--', cursor)) {
      const end = source.indexOf('-->', cursor + 4);
      if (end === -1) return '';
      cursor = end + 3;
      continue;
    }
    if (/^<!doctype\b/i.test(source.slice(cursor, cursor + 16))) {
      const end = source.indexOf('>', cursor + 9);
      if (end === -1) return '';
      cursor = end + 1;
      continue;
    }
    break;
  }
  return source.slice(cursor);
}

/**
 * Resolve whether a Markdown fence language + body should use a visual preview
 * layer (`'html'` or `'svg'`), including `htm`/`xhtml`/`svg+xml` aliases and
 * root-element `<svg>` sniffing inside `xml` fences.
 */
export function resolveVisualFenceKind(lang: string, code: string): 'html' | 'svg' | null {
  const normalized = lang.trim().toLowerCase();
  if (HTML_FENCE_ALIASES.has(normalized)) return 'html';
  if (SVG_FENCE_ALIASES.has(normalized)) return 'svg';
  if (normalized === 'xml') {
    const root = stripXmlProlog(code);
    if (/^<svg(?=[\s/>]|$)/i.test(root)) {
      return 'svg';
    }
  }
  return null;
}

/** Classify a lowercased fence language (and optional body for XML `<svg>` sniffing) into a content category. */
export function classifyContentCategory(lang: string, code = ''): ContentCategory {
  const visual = resolveVisualFenceKind(lang, code);
  if (visual !== null) return visual;
  const normalized = lang.trim().toLowerCase();
  if (MARKDOWN_LANGS.has(normalized)) return 'markdown';
  if (DATA_LANGS.has(normalized)) return 'data';
  if (DIFF_LANGS.has(normalized)) return 'diff';
  return 'code';
}

/** Return a clean human-facing label for a fence language identifier. */
export function formatFenceLanguageLabel(lang: string): string {
  const normalized = lang.trim().toLowerCase();
  if (normalized.length === 0) return 'Text';
  return LANGUAGE_LABELS[normalized] ?? normalized.toUpperCase();
}

/** Return an appropriate download file extension for an artifact kind + language. */
export function fileExtensionForFence(kind: ArtifactContentKind, lang?: string): string {
  if (kind === 'html') return 'html';
  if (kind === 'svg') return 'svg';
  const normalized = lang?.trim().toLowerCase() ?? '';
  return EXTENSION_BY_LANG[normalized] ?? 'txt';
}

/**
 * Analyze an HTML snippet to determine whether it is complex enough to display
 * as a compact Document Expand Card in the Chat flow instead of an inline iframe.
 */
export function analyzeHtmlComplexity(code: string, meta?: string): ContentComplexityAnalysis {
  const bytes = utf8ByteLength(code);
  const { lines, maxLineLength } = measureLines(code);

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

  const metrics: ContentComplexityMetrics = {
    bytes,
    lines,
    maxLineLength,
    tagCount,
    landmarkCount,
    scriptChars,
    styleChars,
  };

  const metaTokens = extractMetaTokens(meta);
  if (metaTokens.has('inline')) {
    return { isComplex: false, category: 'html', score: 0, reasons: ['meta-override'], metrics };
  }
  if (metaTokens.has('sidebar') || metaTokens.has('artifact') || metaTokens.has('document')) {
    return {
      isComplex: true,
      category: 'html',
      score: COMPLEX_CONTENT_SCORE_THRESHOLD,
      reasons: ['meta-override'],
      metrics,
    };
  }

  let score = 0;
  const reasons: ContentComplexityReason[] = [];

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
    isComplex: score >= COMPLEX_CONTENT_SCORE_THRESHOLD,
    category: 'html',
    score,
    reasons,
    metrics,
  };
}

/**
 * Analyze an SVG graphic to determine whether it is a large or dense diagram/illustration
 * better inspected in the full-width right Sidebar workbench.
 */
export function analyzeSvgComplexity(code: string, meta?: string): ContentComplexityAnalysis {
  const bytes = utf8ByteLength(code);
  const { lines, maxLineLength } = measureLines(code);

  let styleChars = 0;
  const markupOnly = code.replace(STYLE_BLOCK_RE, (_full, body: string) => {
    styleChars += body.trim().length;
    return ' ';
  });

  const primitiveCount = markupOnly.match(SVG_PRIMITIVE_RE)?.length ?? 0;
  const textNodeCount = markupOnly.match(SVG_TEXT_RE)?.length ?? 0;
  const defsFeatureCount = markupOnly.match(SVG_DEFS_FEATURE_RE)?.length ?? 0;

  let canvasWidth = 0;
  let canvasHeight = 0;
  const vb = SVG_VIEWBOX_RE.exec(code);
  if (vb !== null) {
    canvasWidth = Number.parseFloat(vb[1] ?? '0') || 0;
    canvasHeight = Number.parseFloat(vb[2] ?? '0') || 0;
  } else {
    canvasWidth = Number.parseFloat(SVG_WIDTH_RE.exec(code)?.[1] ?? '0') || 0;
    canvasHeight = Number.parseFloat(SVG_HEIGHT_RE.exec(code)?.[1] ?? '0') || 0;
  }

  const metrics: ContentComplexityMetrics = {
    bytes,
    lines,
    maxLineLength,
    primitiveCount,
    textNodeCount,
    styleChars,
  };

  const metaTokens = extractMetaTokens(meta);
  if (metaTokens.has('inline')) {
    return { isComplex: false, category: 'svg', score: 0, reasons: ['meta-override'], metrics };
  }
  if (metaTokens.has('sidebar') || metaTokens.has('artifact') || metaTokens.has('document')) {
    return {
      isComplex: true,
      category: 'svg',
      score: COMPLEX_CONTENT_SCORE_THRESHOLD,
      reasons: ['meta-override'],
      metrics,
    };
  }

  let score = 0;
  const reasons: ContentComplexityReason[] = [];

  if (bytes >= 8192) {
    score += 5;
    reasons.push('large-size');
  } else if (bytes >= 4096) {
    score += 3;
    reasons.push('large-size');
  } else if (bytes >= 2500) {
    score += 1;
  }

  if (lines >= 120) {
    score += 4;
    reasons.push('many-lines');
  } else if (lines >= 75) {
    score += 2;
    reasons.push('many-lines');
  } else if (lines >= 45) {
    score += 1;
  }

  if (primitiveCount >= 55) {
    score += 4;
    reasons.push('rich-vector');
  } else if (primitiveCount >= 30) {
    score += 2;
    reasons.push('rich-vector');
  } else if (primitiveCount >= 18) {
    score += 1;
  }

  if (textNodeCount >= 12) {
    score += 2;
    reasons.push('text-heavy-diagram');
  } else if (textNodeCount >= 6) {
    score += 1;
  }

  if (canvasWidth >= 900 || canvasHeight >= 650) {
    score += 2;
    reasons.push('large-canvas');
  }

  if (defsFeatureCount >= 3) {
    score += 2;
    reasons.push('vector-defs');
  } else if (defsFeatureCount >= 1) {
    score += 1;
  }

  if (styleChars >= 400) {
    score += 1;
  }

  return {
    isComplex: score >= COMPLEX_CONTENT_SCORE_THRESHOLD,
    category: 'svg',
    score,
    reasons,
    metrics,
  };
}

/**
 * Analyze a general code, Markdown, structured-data, or diff fence to decide
 * whether it is overly long/complex for the Chat flow and should move to the Sidebar.
 */
export function analyzeCodeComplexity(lang: string, code: string, meta?: string): ContentComplexityAnalysis {
  const normalizedLang = lang.trim().toLowerCase();
  const category = classifyContentCategory(normalizedLang);
  const bytes = utf8ByteLength(code);
  const { lines, maxLineLength } = measureLines(code);

  const metaTokens = extractMetaTokens(meta);
  const baseMetrics: ContentComplexityMetrics = { bytes, lines, maxLineLength };

  if (metaTokens.has('inline')) {
    return { isComplex: false, category, score: 0, reasons: ['meta-override'], metrics: baseMetrics };
  }
  if (metaTokens.has('sidebar') || metaTokens.has('artifact') || metaTokens.has('document')) {
    return {
      isComplex: true,
      category,
      score: COMPLEX_CONTENT_SCORE_THRESHOLD,
      reasons: ['meta-override'],
      metrics: baseMetrics,
    };
  }

  // Keep KaTeX math formulas inline unless the author explicitly requested a sidebar card.
  if (normalizedLang === 'math') {
    return { isComplex: false, category, score: 0, reasons: [], metrics: baseMetrics };
  }

  let score = 0;
  const reasons: ContentComplexityReason[] = [];
  let symbolCount: number | undefined;
  let headingCount: number | undefined;

  if (bytes >= 10_240) {
    score += 5;
    reasons.push('large-size');
  } else if (bytes >= 6144) {
    score += 3;
    reasons.push('large-size');
  } else if (bytes >= 3584) {
    score += 1;
  }

  if (lines >= 180) {
    score += 5;
    reasons.push('many-lines');
  } else if (lines >= 120) {
    score += 3;
    reasons.push('many-lines');
  } else if (lines >= 80) {
    score += 1;
  }

  if (maxLineLength >= 240 && bytes >= 4096) {
    score += 2;
    reasons.push('wide-lines');
  }

  if (category === 'markdown') {
    headingCount = code.match(MARKDOWN_HEADING_RE)?.length ?? 0;
    if (headingCount >= 4) {
      score += 2;
      reasons.push('multi-section-doc');
    } else if (headingCount >= 2) {
      score += 1;
    }
  } else if (category === 'data') {
    const entries = code.match(DATA_ENTRY_RE)?.length ?? 0;
    if (entries >= 40 || (bytes >= 4096 && maxLineLength >= 240)) {
      score += 2;
      reasons.push('structured-data');
    } else if (entries >= 20) {
      score += 1;
    }
  } else if (category === 'diff') {
    const files = code.match(DIFF_FILE_RE)?.length ?? 0;
    const hunks = code.match(DIFF_HUNK_RE)?.length ?? 0;
    if (files >= 3 || hunks >= 6) {
      score += 2;
      reasons.push('large-diff');
    } else if (files >= 2 || hunks >= 4) {
      score += 1;
    }
  } else {
    symbolCount = code.match(CODE_SYMBOL_RE)?.length ?? 0;
    if (symbolCount >= 10) {
      score += 2;
      reasons.push('dense-code');
    } else if (symbolCount >= 5) {
      score += 1;
    }
  }

  return {
    isComplex: score >= COMPLEX_CONTENT_SCORE_THRESHOLD,
    category,
    score,
    reasons,
    metrics: {
      bytes,
      lines,
      maxLineLength,
      symbolCount,
      headingCount,
    },
  };
}

/** Unified complexity analyzer dispatching HTML, SVG, and general code/document fences. */
export function analyzeFenceComplexity(lang: string, code: string, meta?: string): ContentComplexityAnalysis {
  const visual = resolveVisualFenceKind(lang, code);
  if (visual === 'html') return analyzeHtmlComplexity(code, meta);
  if (visual === 'svg') return analyzeSvgComplexity(code, meta);
  return analyzeCodeComplexity(lang.trim().toLowerCase(), code, meta);
}

/**
 * Decide whether a still-streaming fence should collapse early into a "Generating…"
 * Document Expand Card instead of flooding the Chat flow with hundreds of raw lines.
 *
 * Triggers immediately on explicit `sidebar`/`artifact`/`document` meta hints, full
 * HTML document openings (`<!doctype html>` or `<html>` + `<head>`/`<style>`), large
 * SVG canvases, or as soon as the partial body crosses the standard complexity threshold.
 */
export function shouldCollapseWhileStreaming(lang: string, code: string, meta?: string): boolean {
  const metaTokens = extractMetaTokens(meta);
  if (metaTokens.has('inline')) return false;
  if (metaTokens.has('sidebar') || metaTokens.has('artifact') || metaTokens.has('document')) return true;

  const normalized = lang.trim().toLowerCase();
  if (normalized === 'math') return false;

  const visual = resolveVisualFenceKind(normalized, code);
  if (visual === 'html') {
    if (FULL_DOC_RE.test(code)) return true;
    if (HTML_TAG_RE.test(code) && /<(?:head|style|body)\b/i.test(code)) return true;
    return analyzeHtmlComplexity(code, meta).isComplex;
  }

  if (visual === 'svg') {
    const vb = SVG_VIEWBOX_RE.exec(code);
    if (vb !== null) {
      const w = Number.parseFloat(vb[1] ?? '0') || 0;
      const h = Number.parseFloat(vb[2] ?? '0') || 0;
      if (w >= 900 || h >= 650) return true;
    }
    return analyzeSvgComplexity(code, meta).isComplex;
  }

  return analyzeCodeComplexity(normalized, code, meta).isComplex;
}

/**
 * Derive a concise human-readable document title from fence metadata or content structure
 * (`title`/`file`/`filename`/`path` meta, `<title>`, `<h1>`, Markdown `# Heading`, or
 * leading path comment / primary symbol) before falling back to a localized default.
 */
export function deriveFenceDocumentTitle(lang: string, code: string, meta?: string, fallback?: string): string {
  const normalized = lang.trim().toLowerCase();
  const defaultFallback = fallback ?? formatFenceLanguageLabel(normalized);

  const trimmedMeta = meta?.trim();
  if (trimmedMeta !== undefined && trimmedMeta.length > 0) {
    const namedAttr = /\b(?:title|file|filename|path)\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(trimmedMeta);
    const extracted = namedAttr?.[1] ?? namedAttr?.[2] ?? namedAttr?.[3];
    if (extracted !== undefined) {
      const cleaned = cleanTitleText(extracted);
      if (cleaned.length > 0) return cleaned;
    }
    // Support bare filename hints such as ```ts src/server.ts
    const bareFile = /(?:^|\s)([\w./-]+\.[a-z0-9]{1,8})(?=\s|$)/i.exec(trimmedMeta);
    if (bareFile?.[1] !== undefined) {
      const cleaned = cleanTitleText(bareFile[1]);
      if (cleaned.length > 0) return cleaned;
    }
  }

  const visual = resolveVisualFenceKind(normalized, code);
  if (visual === 'html' || visual === 'svg') {
    const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(code);
    const tagTitle = titleTag?.[1] !== undefined ? cleanTitleText(titleTag[1]) : '';
    if (tagTitle.length > 0 && !GENERIC_TITLES.has(tagTitle.toLowerCase())) {
      return tagTitle;
    }
    if (visual === 'html') {
      const headingTag = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(code);
      const headingTitle = headingTag?.[1] !== undefined ? cleanTitleText(headingTag[1]) : '';
      if (headingTitle.length > 0) return headingTitle;
    } else {
      const ariaLabel = /<svg\b[^>]*\baria-label\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(code);
      const svgLabel = ariaLabel?.[1] ?? ariaLabel?.[2];
      if (svgLabel !== undefined) {
        const cleaned = cleanTitleText(svgLabel);
        if (cleaned.length > 0) return cleaned;
      }
    }
    if (tagTitle.length > 0) return tagTitle;
    return defaultFallback;
  }

  if (MARKDOWN_LANGS.has(normalized)) {
    const mdHeading = /^#\s+(.+)$/m.exec(code);
    if (mdHeading?.[1] !== undefined) {
      const cleaned = cleanTitleText(mdHeading[1].replace(/[#*`~_]+/g, ''));
      if (cleaned.length > 0) return cleaned;
    }
    return defaultFallback;
  }

  if (DIFF_LANGS.has(normalized)) {
    const diffPath = /^\+\+\+\s+(?:b\/)?([^\s\t]+)/m.exec(code);
    if (diffPath?.[1] !== undefined && diffPath[1] !== '/dev/null') {
      return cleanTitleText(diffPath[1]);
    }
    return defaultFallback;
  }

  // Leading file-path comment on line 1 (e.g. `// src/app.ts` or `# scripts/run.py`)
  const firstLine = code.trimStart().split(/\r?\n/, 1)[0] ?? '';
  const pathComment = /^(?:\/\/|#|--|\/\*)\s*(?:file:\s*)?([\w./-]+\.[a-z0-9]{1,8})(?:\s*\*\/)?\s*$/i.exec(firstLine);
  if (pathComment?.[1] !== undefined) {
    return cleanTitleText(pathComment[1]);
  }

  return defaultFallback;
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
 * Compute a deterministic, collision-resistant artifact id from kind, language, and code.
 *
 * Ensures re-clicking the same document card focuses the existing right-Sidebar tab
 * instead of spawning duplicates, and lets restored tabs reconnect across reloads.
 */
export function computeArtifactId(kind: ArtifactContentKind, code: string, lang?: string): string {
  const normalizedLang =
    (lang ?? kind)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '') || kind;
  const seed = `${kind}:${normalizedLang}\0${code}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${normalizedLang}-${part1}${part2}-${code.length.toString(36)}`;
}
