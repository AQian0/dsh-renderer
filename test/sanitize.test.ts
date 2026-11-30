/**
 * Security and correctness tests for HTML/SVG sanitization, CSP construction,
 * and interactive sandbox document wrapping.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  buildInteractiveHtmlDocument,
  buildSandboxCsp,
  buildStaticHtmlDocument,
  isSafeStaticUrl,
  prepareSvgForImage,
  sanitizeCss,
  sanitizeStaticHtml,
} from '../src/shared/sanitize.ts';

test('sanitizeStaticHtml strips executable tags, shadow roots, and event handlers', () => {
  const payload = [
    '<!doctype html>',
    '<base href="https://evil.example/">',
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    '<link rel="stylesheet" href="https://evil.example/x.css">',
    '<script>alert(1)</script>',
    '<noscript><img src=x onerror=alert(2)></noscript>',
    '<iframe srcdoc="<script>alert(3)</script>"></iframe>',
    '<object data="https://evil.example/a.swf"></object>',
    '<embed src="https://evil.example/a.swf">',
    '<template shadowrootmode="open"><script>alert(4)</script></template>',
    '<div onclick="alert(5)" ONMOUSEOVER="alert(6)" class="card">Hello</div>',
    '<a href="javascript:alert(7)">Bad link</a>',
    '<a href="&#x6a;&#x61;vascript:alert(8)">Encoded bad link</a>',
    '<a href="#section-1">Anchor</a>',
    '<img src="data:image/png;base64,AAAA" onerror="alert(9)" alt="ok">',
    '<img src="https://tracker.example/pixel.png" alt="ext">',
    '<svg><foreignObject><body onload="alert(10)"></body></foreignObject><animate attributeName="href" to="javascript:alert(11)" /><circle r="5" /></svg>',
  ].join('\n');

  const clean = sanitizeStaticHtml(payload, false);

  assert.doesNotMatch(clean, /<script\b/i);
  assert.doesNotMatch(clean, /<noscript\b/i);
  assert.doesNotMatch(clean, /<iframe\b/i);
  assert.doesNotMatch(clean, /<object\b/i);
  assert.doesNotMatch(clean, /<embed\b/i);
  assert.doesNotMatch(clean, /<template\b/i);
  assert.doesNotMatch(clean, /<base\b/i);
  assert.doesNotMatch(clean, /<meta\b/i);
  assert.doesNotMatch(clean, /<link\b/i);
  assert.doesNotMatch(clean, /<foreignObject\b/i);
  assert.doesNotMatch(clean, /<animate\b/i);
  assert.doesNotMatch(clean, /\bon(?:click|mouseover|error|load)\s*=/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.doesNotMatch(clean, /tracker\.example/i);

  assert.match(clean, /<div class="card">Hello<\/div>/);
  assert.match(clean, /<a href="#section-1" rel="noopener noreferrer">Anchor<\/a>/);
  assert.match(clean, /<img src="data:image\/png;base64,AAAA" alt="ok">/);
  assert.match(clean, /<circle r="5" \/>/);
});

test('sanitizeCss neutralizes @import, expression(), and external url() when disabled', () => {
  const dirty = `
    @import url("https://evil.example/a.css");
    .a { background: url(https://evil.example/bg.png); }
    .b { background: url(data:image/png;base64,AAAA); }
    .c { width: exp/* */ression(alert(1)); behavior: url(x.htc); }
  `;
  const strict = sanitizeCss(dirty, false);
  assert.doesNotMatch(strict, /@import/i);
  assert.doesNotMatch(strict, /evil\.example/i);
  assert.doesNotMatch(strict, /\bexpression\s*\(/i);
  assert.doesNotMatch(strict, /\bbehavior\s*:/i);
  assert.match(strict, /url\("data:image\/png;base64,AAAA"\)/);

  const permissive = sanitizeCss('.a { background: url(https://cdn.example/bg.png); }', true);
  assert.match(permissive, /https:\/\/cdn\.example\/bg\.png/);
});

test('isSafeStaticUrl enforces strict protocol and attribute allowlists', () => {
  assert.equal(isSafeStaticUrl('src', 'data:image/png;base64,AAAA', false), true);
  assert.equal(isSafeStaticUrl('src', 'data:text/html,<script>alert(1)</script>', false), false);
  assert.equal(isSafeStaticUrl('href', 'data:image/png;base64,AAAA', false), false);
  assert.equal(isSafeStaticUrl('href', '#details', false), true);
  assert.equal(isSafeStaticUrl('src', 'https://example.com/a.png', false), false);
  assert.equal(isSafeStaticUrl('src', 'https://example.com/a.png', true), true);
  assert.equal(isSafeStaticUrl('href', '  java\tscript:alert(1)', true), false);
});

test('buildStaticHtmlDocument prepends strict script-free CSP and theme variables', () => {
  const doc = buildStaticHtmlDocument('<p>Hello</p><script>alert(1)</script>', {
    allowExternalResources: false,
    theme: { scheme: 'dark', bg: '#111', fg: '#eee', border: '#333', accent: '#3b82f6' },
  });
  assert.match(doc, /^<!doctype html>/i);
  assert.match(doc, /http-equiv="Content-Security-Policy"/);
  assert.match(doc, /script-src &#39;none&#39;/);
  assert.match(doc, /color-scheme:dark/);
  assert.doesNotMatch(doc, /alert\(1\)/);
});

test('buildStaticHtmlDocument with staticBridge locks scripts to nonce-only bridge and strips author scripts/nonces', () => {
  const doc = buildStaticHtmlDocument(
    '<div nonce="spoof">Hi</div><script nonce="spoof">alert(1)</script><img src="data:image/png;base64,AA" onerror="alert(2)">',
    {
      allowExternalResources: false,
      staticBridge: { token: 'tok-static', nonce: 'nonce-abc123' },
    },
  );
  assert.match(doc, /script-src &#39;nonce-nonce-abc123&#39;/);
  assert.match(doc, /<script nonce="nonce-abc123" data-dsh-renderer-bridge>/);
  assert.doesNotMatch(doc, /alert\(1\)/);
  assert.doesNotMatch(doc, /alert\(2\)/);
  assert.doesNotMatch(doc, /nonce="spoof"/);
  assert.match(doc, /<div>Hi<\/div>/);
});

test('buildInteractiveHtmlDocument enforces CSP, strips base/refresh, and embeds token bridge', () => {
  const doc = buildInteractiveHtmlDocument(
    '<html><head><base href="https://evil.example"><meta http-equiv="refresh" content="0;url=/x"></head><body><button>Click</button><script>console.log(1)</script></body></html>',
    {
      allowExternalResources: false,
      token: 'tok-123',
      theme: { scheme: 'light', bg: '#fff', fg: '#111', border: '#ddd', accent: '#2563eb' },
    },
  );
  assert.doesNotMatch(doc, /<base\b/i);
  assert.doesNotMatch(doc, /http-equiv="refresh"/i);
  assert.match(doc, /http-equiv="Content-Security-Policy"/);
  assert.match(doc, /connect-src &#39;none&#39;/);
  assert.match(doc, /data-dsh-renderer-bridge/);
  assert.match(doc, /"tok-123"/);
  assert.match(doc, /console\.log\(1\)/);
});

test('buildSandboxCsp differentiates static vs interactive and offline vs external modes', () => {
  const staticOffline = buildSandboxCsp('static', false);
  assert.match(staticOffline, /script-src 'none'/);
  assert.doesNotMatch(staticOffline, /https:/);

  const interactiveOffline = buildSandboxCsp('interactive', false);
  assert.match(interactiveOffline, /script-src 'unsafe-inline' blob:/);
  assert.match(interactiveOffline, /connect-src 'none'/);

  const interactiveExternal = buildSandboxCsp('interactive', true);
  assert.match(interactiveExternal, /connect-src https:/);
});

test('prepareSvgForImage injects missing xmlns, preserves XML casing, and strips embedded scripts', () => {
  const raw =
    '<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" onload="alert(1)"><defs><linearGradient id="g"><stop offset="0%" stop-color="#3b82f6"/></linearGradient></defs><script>alert(2)</script><circle cx="50" cy="50" r="40" fill="url(#g)"/></svg>';
  const prepared = prepareSvgForImage(raw);
  assert.ok(prepared !== null);
  assert.match(prepared, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(prepared, /viewBox="0 0 100 100"/);
  assert.match(prepared, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(prepared, /<linearGradient id="g">[\s\S]*<\/linearGradient>/);
  assert.doesNotMatch(prepared, /<script\b/i);
  assert.doesNotMatch(prepared, /onload=/i);
  assert.match(prepared, /<circle cx="50" cy="50" r="40" fill="url\(#g\)" \/>/);

  // Existing xmlns is preserved without duplication.
  const withXmlns = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
  const prepared2 = prepareSvgForImage(withXmlns);
  assert.ok(prepared2 !== null);
  assert.equal(prepared2.match(/xmlns=/g)?.length, 1);

  // Non-SVG content returns null.
  assert.equal(prepareSvgForImage('<div>not svg</div>'), null);
});
