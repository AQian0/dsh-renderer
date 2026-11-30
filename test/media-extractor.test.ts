/**
 * Unit tests for prose fallback media extraction (`turnTail` compatibility layer).
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { extractFallbackMedia, stripMarkdownCode } from '../src/shared/media-extractor.ts';

const DATA_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('stripMarkdownCode blanks fenced blocks and inline code spans while preserving prose', () => {
  const md = [
    'Before `<img src="https://ignored.example/inline.png">` prose.',
    '```html',
    '<img src="https://ignored.example/fenced.png">',
    '```',
    '~~~svg',
    '<svg><circle r="10"/></svg>',
    '~~~',
    'After prose.',
  ].join('\n');

  const stripped = stripMarkdownCode(md);
  assert.doesNotMatch(stripped, /ignored\.example/);
  assert.doesNotMatch(stripped, /<svg>/);
  assert.match(stripped, /Before/);
  assert.match(stripped, /After prose\./);
});

test('extractFallbackMedia recovers data:image/*, raw <img>, and raw <svg> outside code fences', () => {
  const md = [
    'Here is a fenced SVG (must NOT be duplicated):',
    '```svg',
    '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    '```',
    '',
    `Inline markdown data URI: ![Chart preview](${DATA_PNG})`,
    '',
    'Raw HTML image: <img src="https://example.com/diagram.png" alt="Architecture">',
    'Unsafe HTML image (must be ignored): <img src="javascript:alert(1)" alt="bad">',
    '',
    'Inline raw SVG: <svg viewBox="0 0 20 20"><title>Badge</title><circle cx="10" cy="10" r="8"/></svg>',
  ].join('\n');

  const items = extractFallbackMedia(md, { maxContentBytes: 524_288 });
  assert.equal(items.length, 3);

  assert.equal(items[0]?.kind, 'image');
  assert.equal(items[0]?.alt, 'Chart preview');
  assert.equal(items[0]?.source, DATA_PNG);

  assert.equal(items[1]?.kind, 'image');
  assert.equal(items[1]?.alt, 'Architecture');
  assert.equal(items[1]?.source, 'https://example.com/diagram.png');

  assert.equal(items[2]?.kind, 'svg');
  assert.equal(items[2]?.alt, 'Badge');
  assert.match(items[2]!.source, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
});

test('extractFallbackMedia deduplicates repeated items and enforces byte and count caps', () => {
  const md = `![A](${DATA_PNG}) and again ![B](${DATA_PNG})`;
  const deduped = extractFallbackMedia(md, { maxContentBytes: 524_288 });
  assert.equal(deduped.length, 1);

  const oversized = extractFallbackMedia(md, { maxContentBytes: 16 });
  assert.equal(oversized.length, 0);

  const many = Array.from({ length: 5 }, (_, i) => `<img src="https://example.com/${i}.png" alt="img-${i}">`).join(
    '\n',
  );
  const capped = extractFallbackMedia(many, { maxContentBytes: 524_288, maxItems: 2 });
  assert.equal(capped.length, 2);
});
