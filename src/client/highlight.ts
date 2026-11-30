/**
 * Shiki-backed synchronous syntax highlighter for the browser Client bundle.
 *
 * Uses `@shikijs/core` + `@shikijs/engine-javascript` (no WASM) with the exact
 * same `css-variables` (`--shiki-*`) theme contract that DSH's own
 * `dsh-client-ui-theme/src/styles/shiki.css` provides, initialized lazily on
 * first Code view render so page boot stays zero-cost.
 *
 * @module dsh-renderer/client/highlight
 */

import {
  createCssVariablesTheme,
  createHighlighterCoreSync,
  type HighlighterCore,
  type ThemedToken,
} from '@shikijs/core';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';
import langHtml from '@shikijs/langs/html';
import langXml from '@shikijs/langs/xml';

/** One rendered token span with inline CSS style mapped to `--shiki-*` variables. */
export interface ShikiTokenSpan {
  readonly text: string;
  readonly style?: Readonly<Record<string, string>> | undefined;
}

const MAX_HIGHLIGHT_CHARS = 120_000;
const MAX_LINE_LENGTH = 2000;

let cachedHighlighter: HighlighterCore | null = null;

function getHighlighter(): HighlighterCore {
  if (cachedHighlighter === null) {
    const theme = createCssVariablesTheme({
      name: 'css-variables',
      variablePrefix: '--shiki-',
      fontStyle: true,
    });
    cachedHighlighter = createHighlighterCoreSync({
      themes: [theme],
      langs: [langHtml, langXml],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    });
  }
  return cachedHighlighter;
}

/** Convert Shiki's numeric `fontStyle` bitmask and `--shiki-*` color into React inline styles. */
function tokenStyle(token: ThemedToken): Readonly<Record<string, string>> | undefined {
  const style: Record<string, string> = {};
  if (token.color !== undefined && token.color.length > 0 && token.color !== 'var(--shiki-foreground)') {
    style['color'] = token.color;
  }
  const fontStyle = token.fontStyle ?? 0;
  if ((fontStyle & 1) !== 0) style['fontStyle'] = 'italic';
  if ((fontStyle & 2) !== 0) style['fontWeight'] = 'bold';
  const decorations: string[] = [];
  if ((fontStyle & 4) !== 0) decorations.push('underline');
  if ((fontStyle & 8) !== 0) decorations.push('line-through');
  if (decorations.length > 0) style['textDecoration'] = decorations.join(' ');
  return Object.keys(style).length > 0 ? style : undefined;
}

/**
 * Tokenize HTML or SVG source into per-line Shiki spans using DSH's `--shiki-*` variables.
 *
 * Maps `svg` to Shiki's `xml` grammar and `html` to Shiki's `html` grammar (which
 * includes embedded `css` and `javascript` grammars).
 */
export function highlightCode(source: string, lang: 'html' | 'svg'): readonly (readonly ShikiTokenSpan[])[] {
  if (source.length === 0) return [];
  if (source.length > MAX_HIGHLIGHT_CHARS) {
    return source.split('\n').map((line) => [{ text: line }]);
  }

  const shikiLang = lang === 'svg' ? 'xml' : 'html';
  try {
    const lines = getHighlighter().codeToTokensBase(source, {
      lang: shikiLang,
      theme: 'css-variables',
      tokenizeMaxLineLength: MAX_LINE_LENGTH,
    });
    return lines.map((line) =>
      line.map((token) => {
        const style = tokenStyle(token);
        return style === undefined ? { text: token.content } : { text: token.content, style };
      }),
    );
  } catch {
    return source.split('\n').map((line) => [{ text: line }]);
  }
}
