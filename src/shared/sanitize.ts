/**
 * Zero-dependency HTML/SVG sanitizer, CSP builder, and sandbox document generator.
 *
 * Security is layered:
 * 1. A character-level HTML tag/attribute scanner strips dangerous elements, event
 *    handlers, unsafe URI schemes, declarative shadow roots, and unsafe CSS constructs.
 * 2. Every generated static or interactive document prepends a strict
 *    Content-Security-Policy `<meta>` element before any author markup.
 * 3. Callers mount static previews inside `<iframe sandbox="">` and interactive
 *    previews inside a Blob URL `<iframe sandbox="allow-scripts">` (never
 *    `allow-same-origin`).
 *
 * @module dsh-renderer/shared/sanitize
 */

/** Theme tokens injected into sandboxed HTML documents so previews follow light/dark mode. */
export interface SandboxThemeTokens {
  readonly scheme: 'light' | 'dark';
  readonly bg: string;
  readonly fg: string;
  readonly border: string;
  readonly accent: string;
}

/** Options controlling HTML sanitization and CSP generation. */
export interface HtmlDocumentOptions {
  /** Allow external HTTPS stylesheets, scripts (in interactive mode), images, and fonts. */
  readonly allowExternalResources: boolean;
  /** Optional host theme tokens mirrored into the document `:root`. */
  readonly theme?: SandboxThemeTokens | undefined;
  /**
   * Optional per-instance bridge pair (`token` + cryptographic `nonce`) enabling
   * exact content-height measurement and live theme sync in static mode while
   * keeping all author scripts strictly forbidden via `script-src 'nonce-...'`.
   */
  readonly staticBridge?: { readonly token: string; readonly nonce: string } | undefined;
}

/** Additional options for interactive sandbox documents with height/theme postMessage bridging. */
export interface InteractiveDocumentOptions extends HtmlDocumentOptions {
  /** Per-instance opaque token required on every postMessage between iframe and host. */
  readonly token: string;
}

/** Container elements whose opening tag, body, and closing tag are dropped in static mode. */
const STATIC_DROP_CONTAINERS = new Set([
  'script',
  'noscript',
  'iframe',
  'frame',
  'frameset',
  'object',
  'applet',
  'template',
  'foreignobject',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
]);

/** Standalone void/header elements dropped in static mode. */
const STATIC_DROP_SINGLETONS = new Set(['base', 'meta', 'link', 'import', 'embed']);

/** Elements whose closing tag is matched literally without parsing nested tags inside. */
const RAW_TEXT_ELEMENTS = new Set(['script', 'style', 'noscript', 'iframe', 'textarea', 'title', 'xmp']);

/** Attributes that are always forbidden in static mode regardless of value. */
const FORBIDDEN_STATIC_ATTRS = new Set([
  'srcdoc',
  'formaction',
  'xlink:href',
  'shadowrootmode',
  'shadowroot',
  'shadowrootdelegatesfocus',
  'ping',
  'autofocus',
  'nonce',
]);

/** Attributes whose values carry URLs and must pass protocol validation. */
const URL_ATTRS = new Set(['src', 'href', 'action', 'poster', 'background', 'cite', 'data', 'srcset']);

/** Allowed `data:` image MIME prefixes for safe raster/static-SVG images. */
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml)(?:;[^,]*)?,/i;

/** Allowed HTTP(S) URL pattern. */
const SAFE_HTTP_URL_RE = /^https?:\/\//i;

/** Measure exact UTF-8 byte length without requiring Node's `Buffer` or a global `TextEncoder`. */
export function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength;
  }
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** Escape text for safe inclusion inside HTML text nodes or double-quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Decode numeric/named HTML entities enough to inspect protocol prefixes in URL attributes.
 * Strips ASCII whitespace and control characters that browsers ignore before scheme names.
 */
function normalizeUrlForCheck(raw: string): string {
  const decoded = raw
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;|&newline;/gi, '');
  let cleaned = '';
  for (let i = 0; i < decoded.length; i += 1) {
    const code = decoded.charCodeAt(i);
    if (code > 0x20 && code !== 0x7f) {
      cleaned += decoded[i];
    }
  }
  return cleaned;
}

/**
 * Validate whether an authored URL is safe for the given HTML attribute in static mode.
 *
 * @param attr - lowercased attribute name.
 * @param value - raw attribute value.
 * @param allowExternalResources - whether external `http(s):` media URLs are permitted.
 */
export function isSafeStaticUrl(attr: string, value: string, allowExternalResources: boolean): boolean {
  const normalized = normalizeUrlForCheck(value);
  if (normalized.length === 0) return false;
  // Fragment-only links (`#section`) stay internal to the sandbox document.
  if (normalized.startsWith('#')) {
    return attr === 'href';
  }
  if (SAFE_DATA_IMAGE_RE.test(normalized)) {
    return attr === 'src' || attr === 'poster';
  }
  if (allowExternalResources && SAFE_HTTP_URL_RE.test(normalized)) {
    return attr === 'src' || attr === 'poster' || attr === 'href';
  }
  return false;
}

/**
 * Sanitize CSS text (inline `style` attributes or `<style>` block bodies) by removing
 * `@import`, legacy script expressions, and unsafe `url(...)` references.
 */
export function sanitizeCss(css: string, allowExternalResources: boolean): string {
  let out = css.replaceAll('\0', '');
  // Remove CSS comments so obfuscated `@/* */import` or `exp/* */ression` cannot slip through.
  out = out.replace(/\/\*[\s\S]*?\*\//g, '');
  // Drop @import rules (including optional layer/media queries up to semicolon or newline).
  out = out.replace(/@import\b[^;\n]*(?:;|$)/gi, '');
  // Neutralize legacy IE/Firefox script-in-CSS vectors.
  out = out.replace(/expression\s*\(/gi, 'invalid-expr(');
  out = out.replace(/(?:-moz-binding|behavior)\s*:/gi, 'x-blocked:');
  // Filter url(...) references strictly.
  out = out.replace(/url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi, (_full, _quote: string, rawTarget: string) => {
    const target = rawTarget.trim();
    const normalized = normalizeUrlForCheck(target);
    if (SAFE_DATA_IMAGE_RE.test(normalized)) {
      return `url("${target.replaceAll('"', '%22')}")`;
    }
    if (allowExternalResources && SAFE_HTTP_URL_RE.test(normalized)) {
      return `url("${target.replaceAll('"', '%22')}")`;
    }
    return 'none';
  });
  return out;
}

interface ParsedAttribute {
  readonly rawName: string;
  readonly name: string;
  readonly value: string;
  readonly hasValue: boolean;
}

interface ParsedTag {
  readonly rawName: string;
  readonly name: string;
  readonly isClosing: boolean;
  readonly selfClosing: boolean;
  readonly attrs: readonly ParsedAttribute[];
  readonly endIndex: number;
}

/** Parse one HTML/SVG tag starting at `input[start] === '<'`. Returns `null` if malformed. */
function parseHtmlTag(input: string, start: number): ParsedTag | null {
  const len = input.length;
  let i = start + 1;
  if (i >= len) return null;

  let isClosing = false;
  if (input[i] === '/') {
    isClosing = true;
    i += 1;
  }

  const nameStart = i;
  while (i < len && /[a-zA-Z0-9:_-]/.test(input[i]!)) {
    i += 1;
  }
  if (i === nameStart) return null;
  const rawName = input.slice(nameStart, i);
  const name = rawName.toLowerCase();

  const attrs: ParsedAttribute[] = [];
  let selfClosing = false;

  while (i < len) {
    while (i < len && /\s/.test(input[i]!)) i += 1;
    if (i >= len) break;
    const ch = input[i]!;
    if (ch === '>') {
      return { rawName, name, isClosing, selfClosing, attrs, endIndex: i + 1 };
    }
    if (ch === '/' && input[i + 1] === '>') {
      selfClosing = true;
      return { rawName, name, isClosing, selfClosing, attrs, endIndex: i + 2 };
    }

    const attrStart = i;
    while (i < len && !/[\s=/>"'<]/.test(input[i]!)) {
      i += 1;
    }
    if (i === attrStart) {
      i += 1;
      continue;
    }
    const rawAttrName = input.slice(attrStart, i);
    const attrName = rawAttrName.toLowerCase();
    while (i < len && /\s/.test(input[i]!)) i += 1;

    let value = '';
    let hasValue = false;
    if (i < len && input[i] === '=') {
      hasValue = true;
      i += 1;
      while (i < len && /\s/.test(input[i]!)) i += 1;
      if (i < len && (input[i] === '"' || input[i] === "'")) {
        const quote = input[i]!;
        i += 1;
        const valStart = i;
        while (i < len && input[i] !== quote) i += 1;
        value = input.slice(valStart, i);
        if (i < len && input[i] === quote) i += 1;
      } else {
        const valStart = i;
        while (i < len && !/[\s>]/.test(input[i]!)) i += 1;
        value = input.slice(valStart, i);
      }
    }
    attrs.push({ rawName: rawAttrName, name: attrName, value, hasValue });
  }

  return null;
}

/** Find the closing tag `</tagName...>` starting from `from`, returning the index just after `>`. */
function findClosingTagEnd(input: string, tagName: string, from: number): number {
  const lower = input.toLowerCase();
  const needle = `</${tagName}`;
  let pos = from;
  while (pos < lower.length) {
    const idx = lower.indexOf(needle, pos);
    if (idx === -1) return input.length;
    const afterName = idx + needle.length;
    const nextChar = lower[afterName];
    if (nextChar === undefined || nextChar === '>' || /\s/.test(nextChar) || nextChar === '/') {
      const closeBracket = input.indexOf('>', afterName);
      return closeBracket === -1 ? input.length : closeBracket + 1;
    }
    pos = afterName;
  }
  return input.length;
}

/**
 * Sanitize raw HTML markup for static, script-free preview rendering.
 *
 * Strips dangerous container tags, void metadata tags, inline event handlers,
 * unsafe URL schemes, declarative shadow roots, and unsafe CSS expressions.
 */
export function sanitizeStaticHtml(rawHtml: string, allowExternalResources = false): string {
  const input = rawHtml.replaceAll('\0', '');
  const len = input.length;
  let i = 0;
  let output = '';

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) {
      output += input.slice(i);
      break;
    }
    if (lt > i) {
      output += input.slice(i, lt);
    }

    // HTML comment: strip completely to prevent IE conditional or parser-differential payloads.
    if (input.startsWith('<!--', lt)) {
      const end = input.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // Doctype or XML processing instruction (`<!...` or `<?...`).
    if (input[lt + 1] === '!' || input[lt + 1] === '?') {
      const end = input.indexOf('>', lt + 2);
      if (end === -1) {
        i = len;
        continue;
      }
      const directive = input.slice(lt, end + 1);
      if (/^<!doctype\s+html\b/i.test(directive)) {
        // Handled cleanly by the outer document wrapper.
      }
      i = end + 1;
      continue;
    }

    const tag = parseHtmlTag(input, lt);
    if (tag === null) {
      output += '&lt;';
      i = lt + 1;
      continue;
    }

    // Drop dangerous container elements along with their inner content.
    if (STATIC_DROP_CONTAINERS.has(tag.name)) {
      if (tag.isClosing || tag.selfClosing) {
        i = tag.endIndex;
      } else {
        i = findClosingTagEnd(input, tag.name, tag.endIndex);
      }
      continue;
    }

    // Drop forbidden singleton/head directives.
    if (STATIC_DROP_SINGLETONS.has(tag.name)) {
      i = tag.endIndex;
      continue;
    }

    // Sanitize `<style>` block bodies as raw text so inner `<` characters stay intact.
    if (tag.name === 'style' && !tag.isClosing && !tag.selfClosing) {
      const closeEnd = findClosingTagEnd(input, 'style', tag.endIndex);
      const closeStart = input.toLowerCase().lastIndexOf('</style', closeEnd);
      const body = closeStart >= tag.endIndex ? input.slice(tag.endIndex, closeStart) : '';
      const cleanCss = sanitizeCss(body, allowExternalResources);
      output += `<style>${cleanCss}</style>`;
      i = closeEnd;
      continue;
    }

    if (tag.isClosing) {
      output += `</${tag.rawName}>`;
      i = tag.endIndex;
      continue;
    }

    // Rebuild safe attributes while preserving original casing (required for XML/SVG).
    let attrOut = '';
    for (const attr of tag.attrs) {
      if (attr.name.startsWith('on') || FORBIDDEN_STATIC_ATTRS.has(attr.name)) {
        continue;
      }
      if (attr.name === 'style') {
        const cleanInline = sanitizeCss(attr.value, allowExternalResources).trim();
        if (cleanInline.length > 0) {
          attrOut += ` ${attr.rawName}="${escapeHtml(cleanInline)}"`;
        }
        continue;
      }
      if (URL_ATTRS.has(attr.name)) {
        if (!isSafeStaticUrl(attr.name, attr.value, allowExternalResources)) {
          continue;
        }
        attrOut += ` ${attr.rawName}="${escapeHtml(attr.value.trim())}"`;
        continue;
      }
      if (attr.hasValue) {
        attrOut += ` ${attr.rawName}="${escapeHtml(attr.value)}"`;
      } else {
        attrOut += ` ${attr.rawName}`;
      }
    }

    if (tag.name === 'a') {
      attrOut += ' rel="noopener noreferrer"';
    }

    output += `<${tag.rawName}${attrOut}${tag.selfClosing ? ' /' : ''}>`;
    i = tag.endIndex;

    // For harmless raw-text elements (e.g. `<textarea>`, `<title>`), copy body verbatim until close.
    if (!tag.selfClosing && RAW_TEXT_ELEMENTS.has(tag.name)) {
      const closeEnd = findClosingTagEnd(input, tag.name, i);
      const closeStart = input.toLowerCase().lastIndexOf(`</${tag.name}`, closeEnd);
      if (closeStart >= i) {
        output += input.slice(i, closeStart).replaceAll('<', '&lt;');
        output += `</${tag.rawName}>`;
      }
      i = closeEnd;
    }
  }

  return output;
}

/** Build the strict Content-Security-Policy string for static or interactive HTML sandboxes. */
export function buildSandboxCsp(
  mode: 'static' | 'interactive',
  allowExternalResources: boolean,
  staticNonce?: string,
): string {
  if (mode === 'static') {
    const scriptSrc = staticNonce !== undefined ? `script-src 'nonce-${staticNonce}'` : "script-src 'none'";
    if (allowExternalResources) {
      return [
        "default-src 'none'",
        scriptSrc,
        "style-src 'unsafe-inline' https:",
        'img-src data: https:',
        'font-src data: https:',
        'media-src data: https:',
        "connect-src 'none'",
        "frame-src 'none'",
        "object-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
      ].join('; ');
    }
    return [
      "default-src 'none'",
      scriptSrc,
      "style-src 'unsafe-inline'",
      'img-src data:',
      'font-src data:',
      'media-src data:',
      "connect-src 'none'",
      "frame-src 'none'",
      "object-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
    ].join('; ');
  }

  if (allowExternalResources) {
    return [
      "default-src 'none'",
      "script-src 'unsafe-inline' 'unsafe-eval' blob: https:",
      "style-src 'unsafe-inline' blob: https:",
      'img-src data: blob: https: http:',
      'font-src data: blob: https:',
      'media-src data: blob: https:',
      'worker-src blob:',
      'connect-src https:',
      "frame-src 'none'",
      "object-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
    ].join('; ');
  }
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline' blob:",
    "style-src 'unsafe-inline' blob:",
    'img-src data: blob:',
    'font-src data: blob:',
    'media-src data: blob:',
    'worker-src blob:',
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
}

/** Build a lightweight baseline stylesheet that exposes host theme variables without overriding page CSS. */
function buildThemeBaseStyle(theme?: SandboxThemeTokens): string {
  const scheme = theme?.scheme === 'dark' ? 'dark' : 'light';
  const bg = theme?.bg ?? (scheme === 'dark' ? '#141414' : '#ffffff');
  const fg = theme?.fg ?? (scheme === 'dark' ? '#ececec' : '#1f2328');
  const border = theme?.border ?? (scheme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)');
  const accent = theme?.accent ?? '#3b82f6';
  return `<style data-dsh-renderer-theme>:root{color-scheme:${scheme};--dsh-bg:${escapeHtml(bg)};--dsh-fg:${escapeHtml(fg)};--dsh-border:${escapeHtml(border)};--dsh-accent:${escapeHtml(accent)};}html,body{margin:0;padding:0;}body{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--dsh-fg);background:var(--dsh-bg);}</style>`;
}

/** Inject a head preamble (CSP + theme base) into either a full HTML document or a body fragment. */
function wrapWithHeadPreamble(html: string, preamble: string, scheme: 'light' | 'dark'): string {
  const headMatch = /<head\b[^>]*>/i.exec(html);
  if (headMatch !== null) {
    const insertAt = headMatch.index + headMatch[0].length;
    const prefix = /^\s*<!doctype\b/i.test(html) ? '' : '<!doctype html>';
    return `${prefix}${html.slice(0, insertAt)}${preamble}${html.slice(insertAt)}`;
  }
  const htmlMatch = /<html\b[^>]*>/i.exec(html);
  if (htmlMatch !== null) {
    const insertAt = htmlMatch.index + htmlMatch[0].length;
    const prefix = /^\s*<!doctype\b/i.test(html) ? '' : '<!doctype html>';
    return `${prefix}${html.slice(0, insertAt)}<head>${preamble}</head>${html.slice(insertAt)}`;
  }
  return `<!doctype html><html data-theme="${scheme}"><head><meta charset="utf-8">${preamble}</head><body>${html}</body></html>`;
}

/** Build the lightweight height-measurement, theme-sync, and optional error bridge script. */
function buildBridgeScript(
  token: string,
  options: { readonly nonce?: string; readonly forwardErrors: boolean },
): string {
  const safeToken = JSON.stringify(token).replaceAll('<', '\\u003c');
  const nonceAttr = options.nonce !== undefined ? ` nonce="${escapeHtml(options.nonce)}"` : '';
  const errorHooks = options.forwardErrors
    ? `window.addEventListener('error',(e)=>{try{parent.postMessage({token:T,type:'dsh-renderer:error',message:String(e&&e.message||'Script error')},'*');}catch{}});window.addEventListener('unhandledrejection',(e)=>{try{parent.postMessage({token:T,type:'dsh-renderer:error',message:String(e&&e.reason||'Unhandled promise rejection')},'*');}catch{}});`
    : '';
  return `<script${nonceAttr} data-dsh-renderer-bridge>(()=>{const T=${safeToken};let timer=0;const measure=()=>{const b=document.body;if(!b)return 0;const cs=getComputedStyle(b);const mt=parseFloat(cs.marginTop)||0;const mb=parseFloat(cs.marginBottom)||0;const rect=Math.ceil(b.getBoundingClientRect().height);return Math.ceil(Math.max(rect,b.scrollHeight)+mt+mb);};const report=()=>{try{const h=measure();if(h>0)parent.postMessage({token:T,type:'dsh-renderer:resize',height:h},'*');}catch{}};const schedule=()=>{if(timer)clearTimeout(timer);timer=setTimeout(report,40);};window.addEventListener('message',(e)=>{const m=e&&e.data;if(!m||typeof m!=='object'||m.token!==T||m.type!=='dsh-renderer:theme'||!m.theme)return;const r=document.documentElement;if(!r)return;const th=m.theme;r.dataset.theme=th.scheme==='dark'?'dark':'light';r.style.colorScheme=r.dataset.theme;if(typeof th.bg==='string')r.style.setProperty('--dsh-bg',th.bg);if(typeof th.fg==='string')r.style.setProperty('--dsh-fg',th.fg);if(typeof th.border==='string')r.style.setProperty('--dsh-border',th.border);if(typeof th.accent==='string')r.style.setProperty('--dsh-accent',th.accent);});${errorHooks}window.addEventListener('load',()=>{report();try{if(typeof ResizeObserver==='function'&&document.body){new ResizeObserver(schedule).observe(document.body);}}catch{}});document.addEventListener('DOMContentLoaded',()=>{report();try{if(typeof ResizeObserver==='function'&&document.body){new ResizeObserver(schedule).observe(document.body);}}catch{}});})();</script>`;
}

/**
 * Build a complete static HTML document ready for a sandboxed iframe.
 *
 * When `options.staticBridge` is omitted, CSP sets `script-src 'none'` for a
 * zero-script `<iframe sandbox="">`. When `options.staticBridge` is provided,
 * CSP locks script execution exclusively to `script-src 'nonce-<nonce>'` so
 * only the host's own height/theme bridge runs while all author scripts stay
 * stripped and CSP-blocked.
 */
export function buildStaticHtmlDocument(rawHtml: string, options: HtmlDocumentOptions): string {
  const clean = sanitizeStaticHtml(rawHtml, options.allowExternalResources);
  const bridge = options.staticBridge;
  const csp = buildSandboxCsp('static', options.allowExternalResources, bridge?.nonce);
  const scheme = options.theme?.scheme === 'dark' ? 'dark' : 'light';
  const bridgeScript =
    bridge !== undefined ? buildBridgeScript(bridge.token, { nonce: bridge.nonce, forwardErrors: false }) : '';
  const preamble = `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">${buildThemeBaseStyle(options.theme)}${bridgeScript}`;
  return wrapWithHeadPreamble(clean, preamble, scheme);
}

/**
 * Build a complete interactive HTML document ready for a Blob URL inside
 * `<iframe sandbox="allow-scripts">` (opaque origin, no `allow-same-origin`).
 *
 * Strips `<base>` and `<meta http-equiv="refresh"|"content-security-policy">`
 * tags before prepending the renderer's own CSP and lightweight resize/theme bridge.
 */
export function buildInteractiveHtmlDocument(rawHtml: string, options: InteractiveDocumentOptions): string {
  // Prevent author markup from overriding our CSP or changing base URL resolution.
  const stripped = rawHtml
    .replaceAll('\0', '')
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*(?:["']?(?:content-security-policy|refresh)["']?)[^>]*>/gi, '');

  const csp = buildSandboxCsp('interactive', options.allowExternalResources);
  const scheme = options.theme?.scheme === 'dark' ? 'dark' : 'light';
  const bridgeScript = buildBridgeScript(options.token, { forwardErrors: true });

  const preamble = `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">${buildThemeBaseStyle(options.theme)}${bridgeScript}`;
  return wrapWithHeadPreamble(stripped, preamble, scheme);
}

/**
 * Prepare standalone SVG markup for safe rendering inside `<img src="blob:...">`.
 *
 * Ensures the SVG namespace (`xmlns="http://www.w3.org/2000/svg"`) is declared
 * (browsers render blank `<img>` boxes when standalone SVG omits it) and strips
 * scripts, SMIL animations, foreignObject, and inline event handlers.
 *
 * @returns normalized SVG string, or `null` when the input contains no `<svg>` root.
 */
export function prepareSvgForImage(rawSvg: string): string | null {
  const sanitized = sanitizeStaticHtml(rawSvg, false).trim();
  const openMatch = /<svg\b([^>]*)>/i.exec(sanitized);
  if (openMatch === null) return null;

  const closeIndex = sanitized.toLowerCase().lastIndexOf('</svg>');
  const body =
    closeIndex >= openMatch.index
      ? sanitized.slice(openMatch.index, closeIndex + '</svg>'.length)
      : sanitized.slice(openMatch.index);

  if (/\bxmlns\s*=/i.test(openMatch[1] ?? '')) {
    return body;
  }
  const injectedOpen = `<svg xmlns="http://www.w3.org/2000/svg"${openMatch[1] ?? ''}>`;
  return injectedOpen + body.slice(openMatch[0].length);
}
