/**
 * Unit tests for the zero-dependency HTML/SVG/CSS/JS syntax tokenizer.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { tokenizeCss, tokenizeJs, tokenizeMarkup } from '../src/shared/highlight.ts';

test('tokenizeMarkup highlights SVG camelCase tags, attributes, strings, and preserves exact text', () => {
  const svg =
    '<!-- demo --><svg viewBox="0 0 320 120"><defs><linearGradient id="g"><stop offset="0%" /></linearGradient></defs></svg>';
  const tokens = tokenizeMarkup(svg, 'svg');

  // Concatenating all tokens must reproduce the exact original source byte-for-byte.
  assert.equal(tokens.map((t) => t.text).join(''), svg);
  assert.ok(tokens.some((t) => t.kind === 'comment' && t.text === '<!-- demo -->'));
  assert.ok(tokens.some((t) => t.kind === 'tag' && t.text === 'linearGradient'));
  assert.ok(tokens.some((t) => t.kind === 'attr' && t.text === 'viewBox'));
  assert.ok(tokens.some((t) => t.kind === 'string' && t.text === '"0 0 320 120"'));
});

test('tokenizeMarkup highlights HTML with embedded CSS and JavaScript losslessly', () => {
  const html = [
    '<!doctype html>',
    '<html>',
    '<style>body { padding: 16px; color: #fff; /* note */ }</style>',
    '<script>',
    'const n = 42; // init',
    'document.getElementById("val").textContent = String(n);',
    '</script>',
    '</html>',
  ].join('\n');

  const tokens = tokenizeMarkup(html, 'html');
  assert.equal(tokens.map((t) => t.text).join(''), html);
  assert.ok(tokens.some((t) => t.kind === 'keyword' && t.text === 'const'));
  assert.ok(tokens.some((t) => t.kind === 'number' && t.text === '42'));
  assert.ok(tokens.some((t) => t.kind === 'function' && t.text === 'getElementById'));
  assert.ok(tokens.some((t) => t.kind === 'comment' && t.text === '// init'));
  assert.ok(tokens.some((t) => t.kind === 'comment' && t.text === '/* note */'));
  assert.ok(tokens.some((t) => t.kind === 'number' && t.text === '16px'));
});

test('tokenizeCss and tokenizeJs handle empty strings and comments cleanly', () => {
  assert.deepEqual(tokenizeMarkup('', 'html'), []);
  const css = '.card { background: var(--dsh-bg); }';
  assert.equal(
    tokenizeCss(css)
      .map((t) => t.text)
      .join(''),
    css,
  );
  const js = 'const fn = (x) => `v=${x}`;';
  const jsTokens = tokenizeJs(js);
  assert.equal(jsTokens.map((t) => t.text).join(''), js);
  assert.ok(jsTokens.some((t) => t.kind === 'keyword' && t.text === '=>'));
  assert.ok(jsTokens.some((t) => t.kind === 'string' && t.text === '`v=${x}`'));
});

test('tokenizeMarkup falls back to a single plain token above size cap', () => {
  const huge = 'a'.repeat(100_005);
  const tokens = tokenizeMarkup(huge, 'html');
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0]?.kind, 'plain');
  assert.equal(tokens[0]?.text.length, huge.length);
});
