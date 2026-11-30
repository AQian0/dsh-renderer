/**
 * Zero-dependency syntax tokenizer for HTML, SVG/XML, and embedded CSS/JS.
 *
 * Emits semantic token kinds mapped to DSH's built-in `--shiki-token-*` CSS
 * custom properties so code views match DSH's native light and dark themes
 * without peeking into DSH's private React trees or bundling a heavy highlighter.
 *
 * @module dsh-renderer/shared/highlight
 */

/** Semantic token category mapped to DSH `--shiki-token-*` variables. */
export type HighlightTokenKind =
  | 'plain'
  | 'tag'
  | 'attr'
  | 'string'
  | 'keyword'
  | 'function'
  | 'number'
  | 'comment'
  | 'punctuation';

/** One contiguous highlighted span. */
export interface HighlightToken {
  readonly kind: HighlightTokenKind;
  readonly text: string;
}

const MAX_HIGHLIGHT_CHARS = 100_000;

const JS_KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'let',
  'new',
  'null',
  'of',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'yield',
]);

/** Push a token while coalescing adjacent tokens of identical kind. */
function pushToken(out: HighlightToken[], kind: HighlightTokenKind, text: string): void {
  if (text.length === 0) return;
  const last = out[out.length - 1];
  if (last !== undefined && last.kind === kind) {
    out[out.length - 1] = { kind, text: last.text + text };
  } else {
    out.push({ kind, text });
  }
}

/** Tokenize embedded CSS inside `<style>...</style>`. */
export function tokenizeCss(source: string): HighlightToken[] {
  const out: HighlightToken[] = [];
  const len = source.length;
  let i = 0;
  let depth = 0;

  while (i < len) {
    const ch = source[i]!;

    // Block comment `/* ... */`.
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? len : end + 2;
      pushToken(out, 'comment', source.slice(i, stop));
      i = stop;
      continue;
    }

    // Quoted string.
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < len && source[j] !== ch) {
        if (source[j] === '\\') j += 2;
        else j += 1;
      }
      const stop = j < len ? j + 1 : len;
      pushToken(out, 'string', source.slice(i, stop));
      i = stop;
      continue;
    }

    // At-rule (`@media`, `@keyframes`, etc.).
    if (ch === '@') {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_-]/.test(source[j]!)) j += 1;
      pushToken(out, 'keyword', source.slice(i, j));
      i = j;
      continue;
    }

    // Braces & punctuation.
    if (ch === '{') {
      depth += 1;
      pushToken(out, 'punctuation', ch);
      i += 1;
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      pushToken(out, 'punctuation', ch);
      i += 1;
      continue;
    }
    if (ch === ':' || ch === ';' || ch === ',' || ch === '(' || ch === ')') {
      pushToken(out, 'punctuation', ch);
      i += 1;
      continue;
    }

    // Hex colors (`#fff`, `#3b82f6`) or numeric values with units (`16px`, `50%`, `0.75`).
    if (
      (ch === '#' && depth > 0 && /[0-9a-fA-F]/.test(source[i + 1] ?? '')) ||
      (ch >= '0' && ch <= '9') ||
      (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))
    ) {
      let j = i + 1;
      if (ch === '#') {
        while (j < len && /[0-9a-fA-F]/.test(source[j]!)) j += 1;
      } else {
        while (j < len && /[0-9.a-zA-Z%]/.test(source[j]!)) j += 1;
      }
      pushToken(out, 'number', source.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers: property names, function calls (`var(...)`), selectors, or values.
    if (/[a-zA-Z_.#-]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_-]/.test(source[j]!)) j += 1;
      const word = source.slice(i, j);
      let lookahead = j;
      while (lookahead < len && (source[lookahead] === ' ' || source[lookahead] === '\t')) lookahead += 1;

      if (source[j] === '(') {
        pushToken(out, 'function', word);
      } else if (depth > 0 && source[lookahead] === ':') {
        pushToken(out, 'number', word);
      } else if (depth === 0) {
        pushToken(out, word.startsWith('.') || word.startsWith('#') ? 'attr' : 'tag', word);
      } else {
        pushToken(out, word.startsWith('--') ? 'attr' : 'plain', word);
      }
      i = j;
      continue;
    }

    pushToken(out, 'plain', ch);
    i += 1;
  }

  return out;
}

/** Tokenize embedded JavaScript inside `<script>...</script>`. */
export function tokenizeJs(source: string): HighlightToken[] {
  const out: HighlightToken[] = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source[i]!;

    // Line comment `// ...`.
    if (ch === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i + 2);
      const stop = end === -1 ? len : end;
      pushToken(out, 'comment', source.slice(i, stop));
      i = stop;
      continue;
    }

    // Block comment `/* ... */`.
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? len : end + 2;
      pushToken(out, 'comment', source.slice(i, stop));
      i = stop;
      continue;
    }

    // Quoted or template string.
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < len && source[j] !== ch) {
        if (source[j] === '\\') j += 2;
        else j += 1;
      }
      const stop = j < len ? j + 1 : len;
      pushToken(out, 'string', source.slice(i, stop));
      i = stop;
      continue;
    }

    // Numeric literal.
    if (ch >= '0' && ch <= '9') {
      let j = i + 1;
      while (j < len && /[0-9a-fA-FxXoObB._n]/.test(source[j]!)) j += 1;
      pushToken(out, 'number', source.slice(i, j));
      i = j;
      continue;
    }

    // Identifier or keyword.
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_$]/.test(source[j]!)) j += 1;
      const word = source.slice(i, j);
      if (JS_KEYWORDS.has(word)) {
        pushToken(out, 'keyword', word);
      } else if (source[j] === '(') {
        pushToken(out, 'function', word);
      } else {
        pushToken(out, 'plain', word);
      }
      i = j;
      continue;
    }

    // Arrow `=>` and operators/punctuation.
    if (ch === '=' && source[i + 1] === '>') {
      pushToken(out, 'keyword', '=>');
      i += 2;
      continue;
    }
    if ('{}()[];,.:+-*/%=!<>&|?'.includes(ch)) {
      pushToken(out, 'punctuation', ch);
      i += 1;
      continue;
    }

    pushToken(out, 'plain', ch);
    i += 1;
  }

  return out;
}

/** Find the closing `</tagName` index starting from `from`, or `-1` if absent. */
function findRawCloseStart(source: string, tagName: string, from: number): number {
  const lower = source.toLowerCase();
  const needle = `</${tagName}`;
  let pos = from;
  while (pos < lower.length) {
    const idx = lower.indexOf(needle, pos);
    if (idx === -1) return -1;
    const next = lower[idx + needle.length];
    if (next === undefined || next === '>' || /\s/.test(next) || next === '/') {
      return idx;
    }
    pos = idx + needle.length;
  }
  return -1;
}

/**
 * Tokenize HTML or SVG/XML source into semantic spans aligned with DSH's
 * `--shiki-token-*` CSS variables.
 */
export function tokenizeMarkup(source: string, lang: 'html' | 'svg' = 'html'): HighlightToken[] {
  if (source.length === 0) return [];
  if (source.length > MAX_HIGHLIGHT_CHARS) {
    return [{ kind: 'plain', text: source }];
  }

  const out: HighlightToken[] = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      pushToken(out, 'plain', source.slice(i));
      break;
    }
    if (lt > i) {
      pushToken(out, 'plain', source.slice(i, lt));
    }

    // Comment `<!-- ... -->`.
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      const stop = end === -1 ? len : end + 3;
      pushToken(out, 'comment', source.slice(lt, stop));
      i = stop;
      continue;
    }

    // Doctype / XML declaration (`<!doctype ...>` / `<?xml ...?>`).
    if (source[lt + 1] === '!' || source[lt + 1] === '?') {
      const end = source.indexOf('>', lt + 2);
      const stop = end === -1 ? len : end + 1;
      pushToken(out, 'attr', source.slice(lt, stop));
      i = stop;
      continue;
    }

    // Opening or closing tag.
    let j = lt + 1;
    let isClosing = false;
    if (source[j] === '/') {
      isClosing = true;
      j += 1;
    }
    const nameStart = j;
    while (j < len && /[a-zA-Z0-9:_-]/.test(source[j]!)) j += 1;
    if (j === nameStart) {
      pushToken(out, 'plain', '<');
      i = lt + 1;
      continue;
    }

    const rawName = source.slice(nameStart, j);
    const lowerName = rawName.toLowerCase();
    pushToken(out, 'punctuation', isClosing ? '</' : '<');
    pushToken(out, 'tag', rawName);

    let selfClosing = false;
    while (j < len) {
      const wsStart = j;
      while (j < len && /\s/.test(source[j]!)) j += 1;
      if (j > wsStart) pushToken(out, 'plain', source.slice(wsStart, j));
      if (j >= len) break;

      if (source[j] === '>') {
        pushToken(out, 'punctuation', '>');
        j += 1;
        break;
      }
      if (source[j] === '/' && source[j + 1] === '>') {
        selfClosing = true;
        pushToken(out, 'punctuation', '/>');
        j += 2;
        break;
      }

      const attrStart = j;
      while (j < len && !/[\s=/>"'<]/.test(source[j]!)) j += 1;
      if (j === attrStart) {
        pushToken(out, 'plain', source[j]!);
        j += 1;
        continue;
      }
      pushToken(out, 'attr', source.slice(attrStart, j));

      const eqWsStart = j;
      while (j < len && /\s/.test(source[j]!)) j += 1;
      if (j > eqWsStart) pushToken(out, 'plain', source.slice(eqWsStart, j));

      if (j < len && source[j] === '=') {
        pushToken(out, 'punctuation', '=');
        j += 1;
        const valWsStart = j;
        while (j < len && /\s/.test(source[j]!)) j += 1;
        if (j > valWsStart) pushToken(out, 'plain', source.slice(valWsStart, j));

        if (j < len && (source[j] === '"' || source[j] === "'")) {
          const quote = source[j]!;
          let k = j + 1;
          while (k < len && source[k] !== quote) k += 1;
          const stop = k < len ? k + 1 : len;
          pushToken(out, 'string', source.slice(j, stop));
          j = stop;
        } else {
          const valStart = j;
          while (j < len && !/[\s>]/.test(source[j]!)) j += 1;
          pushToken(out, 'string', source.slice(valStart, j));
        }
      }
    }

    i = j;

    // Highlight embedded `<style>` CSS and `<script>` JS in HTML documents.
    if (lang !== 'svg' && !isClosing && !selfClosing && (lowerName === 'style' || lowerName === 'script')) {
      const closeStart = findRawCloseStart(source, lowerName, i);
      const bodyEnd = closeStart === -1 ? len : closeStart;
      const body = source.slice(i, bodyEnd);
      const innerTokens = lowerName === 'style' ? tokenizeCss(body) : tokenizeJs(body);
      for (const tok of innerTokens) {
        pushToken(out, tok.kind, tok.text);
      }
      i = bodyEnd;
    }
  }

  return out;
}
