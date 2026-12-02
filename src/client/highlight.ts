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
import langBash from '@shikijs/langs/bash';
import langDiff from '@shikijs/langs/diff';
import langGo from '@shikijs/langs/go';
import langHtml from '@shikijs/langs/html';
import langJson from '@shikijs/langs/json';
import langMarkdown from '@shikijs/langs/markdown';
import langPython from '@shikijs/langs/python';
import langRust from '@shikijs/langs/rust';
import langSql from '@shikijs/langs/sql';
import langTypescript from '@shikijs/langs/typescript';
import langXml from '@shikijs/langs/xml';
import langYaml from '@shikijs/langs/yaml';

/** One rendered token span with inline CSS style mapped to `--shiki-*` variables. */
export interface ShikiTokenSpan {
  readonly text: string;
  readonly style?: Readonly<Record<string, string>> | undefined;
}

const MAX_HIGHLIGHT_CHARS = 120_000;
const MAX_LINE_LENGTH = 2000;

const SHIKI_LANG_ALIASES: Readonly<Record<string, string>> = {
  html: 'html',
  htm: 'html',
  svg: 'xml',
  'svg+xml': 'xml',
  xml: 'xml',
  xhtml: 'xml',
  xsl: 'xml',
  css: 'css',
  scss: 'css',
  less: 'css',
  js: 'javascript',
  javascript: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  py: 'python',
  python: 'python',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  shell: 'shellscript',
  shellscript: 'shellscript',
  sql: 'sql',
  go: 'go',
  golang: 'go',
  rs: 'rust',
  rust: 'rust',
  diff: 'diff',
  patch: 'diff',
};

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
      langs: [
        langHtml,
        langXml,
        langTypescript,
        langJson,
        langYaml,
        langMarkdown,
        langPython,
        langBash,
        langSql,
        langGo,
        langRust,
        langDiff,
      ],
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

/** Resolve an arbitrary Markdown fence language tag to a bundled Shiki grammar name, if supported. */
export function resolveShikiLanguage(lang: string): string | undefined {
  return SHIKI_LANG_ALIASES[lang.trim().toLowerCase()];
}

/**
 * Tokenize source text into per-line Shiki spans using DSH's `--shiki-*` variables.
 *
 * Falls back cleanly to plain monospace lines when a language has no bundled grammar
 * or when content exceeds the synchronous highlight length cap.
 */
export function highlightCode(source: string, lang: string): readonly (readonly ShikiTokenSpan[])[] {
  if (source.length === 0) return [];
  const shikiLang = resolveShikiLanguage(lang);
  if (shikiLang === undefined || source.length > MAX_HIGHLIGHT_CHARS) {
    return source.split('\n').map((line) => [{ text: line }]);
  }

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
