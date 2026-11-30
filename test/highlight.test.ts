/**
 * Unit tests for the Shiki-backed client syntax highlighter.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { highlightCode } from '../src/client/highlight.ts';

test('highlightCode highlights SVG via Shiki XML grammar with DSH --shiki-* CSS variables', () => {
  const svg = [
    '<!-- demo -->',
    '<svg viewBox="0 0 320 120">',
    '  <defs><linearGradient id="g"><stop offset="0%" /></linearGradient></defs>',
    '</svg>',
  ].join('\n');

  const lines = highlightCode(svg, 'svg');
  assert.equal(lines.length, 4);
  assert.equal(lines.map((line) => line.map((tok) => tok.text).join('')).join('\n'), svg);

  const flat = lines.flat();
  assert.ok(
    flat.some((tok) => tok.text.includes('linearGradient') && tok.style?.['color']?.startsWith('var(--shiki-')),
  );
  assert.ok(flat.some((tok) => tok.text.includes('viewBox') && tok.style?.['color']?.startsWith('var(--shiki-')));
  assert.ok(flat.some((tok) => tok.text.includes('demo') && tok.style?.['color'] === 'var(--shiki-token-comment)'));
});

test('highlightCode highlights HTML including embedded CSS and JavaScript losslessly', () => {
  const html = [
    '<!doctype html>',
    '<html>',
    '<style>body { padding: 16px; color: #fff; }</style>',
    '<script>',
    'const n = 42;',
    'document.getElementById("val").textContent = String(n);',
    '</script>',
    '</html>',
  ].join('\n');

  const lines = highlightCode(html, 'html');
  assert.equal(lines.map((line) => line.map((tok) => tok.text).join('')).join('\n'), html);

  const flat = lines.flat();
  assert.ok(flat.some((tok) => tok.text.trim() === 'const' && tok.style?.['color'] === 'var(--shiki-token-keyword)'));
  assert.ok(
    flat.some((tok) => tok.text.includes('getElementById') && tok.style?.['color'] === 'var(--shiki-token-function)'),
  );
  assert.ok(flat.some((tok) => tok.text.includes('padding') && tok.style?.['color'] === 'var(--shiki-token-constant)'));
});

test('highlightCode supports additional bundled languages and falls back cleanly for unknown ones', () => {
  const ts = 'export interface User {\n  readonly id: string;\n}';
  const tsLines = highlightCode(ts, 'ts');
  assert.equal(tsLines.map((line) => line.map((tok) => tok.text).join('')).join('\n'), ts);
  assert.ok(
    tsLines.flat().some((tok) => tok.text.trim() === 'interface' && tok.style?.['color']?.startsWith('var(--shiki-')),
  );

  const unknown = 'fn custom_lang() -> 42';
  const unknownLines = highlightCode(unknown, 'some-unbundled-lang');
  assert.equal(unknownLines.length, 1);
  assert.equal(unknownLines[0]?.[0]?.text, unknown);
  assert.equal(unknownLines[0]?.[0]?.style, undefined);
});

test('highlightCode handles empty input and falls back cleanly past size limit', () => {
  assert.deepEqual(highlightCode('', 'html'), []);
  const huge = 'a'.repeat(120_010);
  const lines = highlightCode(huge, 'html');
  assert.equal(lines.length, 1);
  assert.equal(lines[0]?.[0]?.text.length, huge.length);
  assert.equal(lines[0]?.[0]?.style, undefined);
});
