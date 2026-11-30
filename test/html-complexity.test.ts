/**
 * Unit tests for HTML complexity classification, document title extraction,
 * byte-size formatting, and deterministic artifact id generation.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  COMPLEX_HTML_SCORE_THRESHOLD,
  analyzeHtmlComplexity,
  computeArtifactId,
  deriveHtmlDocumentTitle,
  formatByteSize,
} from '../src/shared/html-complexity.ts';

test('analyzeHtmlComplexity keeps lightweight HTML snippets inline', () => {
  const badge = '<div style="padding:12px;border-radius:8px;background:#eef">Build passing</div>';
  assert.equal(analyzeHtmlComplexity(badge).isComplex, false);

  const simpleCounter = `
<style>
  .box { display: inline-flex; gap: 8px; padding: 12px; border: 1px solid #ddd; border-radius: 8px; }
</style>
<div class="box">
  <button id="dec">-</button>
  <span id="val">0</span>
  <button id="inc">+</button>
</div>
<script>
  let count = 0;
  const val = document.getElementById('val');
  document.getElementById('inc').onclick = () => { val.textContent = String(++count); };
  document.getElementById('dec').onclick = () => { val.textContent = String(--count); };
</script>
`;
  const counterResult = analyzeHtmlComplexity(simpleCounter);
  assert.equal(counterResult.isComplex, false);
  assert.ok(counterResult.score < COMPLEX_HTML_SCORE_THRESHOLD);

  const simpleTable = `
<style>table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:6px}</style>
<table>
  <thead><tr><th>Item</th><th>Qty</th><th>Price</th></tr></thead>
  <tbody>
    <tr><td>Apples</td><td>4</td><td>$3.20</td></tr>
    <tr><td>Bread</td><td>1</td><td>$2.50</td></tr>
    <tr><td>Milk</td><td>2</td><td>$4.80</td></tr>
  </tbody>
</table>
`;
  assert.equal(analyzeHtmlComplexity(simpleTable).isComplex, false);
});

test('analyzeHtmlComplexity flags complex HTML apps, dashboards, and large documents for Sidebar display', () => {
  const interactiveCanvasApp = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Particle Physics Playground</title>
  <style>
    html, body { margin: 0; height: 100vh; overflow: hidden; background: #090d16; color: #e2e8f0; }
    .hud { position: fixed; top: 16px; left: 16px; display: flex; gap: 12px; padding: 12px 16px; }
  </style>
</head>
<body>
  <header class="hud"><h1>Particle Physics</h1><button id="reset">Reset</button></header>
  <canvas id="stage"></canvas>
  <script>
    const canvas = document.getElementById('stage');
    const ctx = canvas.getContext('2d');
    const particles = Array.from({ length: 120 }, (_, i) => ({ x: i * 5, y: i * 3, vx: 1.2, vy: 0.8 }));
    function step() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        ctx.fillRect(p.x, p.y, 3, 3);
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  </script>
</body>
</html>`;
  const canvasResult = analyzeHtmlComplexity(interactiveCanvasApp);
  assert.equal(canvasResult.isComplex, true);
  assert.ok(canvasResult.reasons.includes('full-document'));
  assert.ok(canvasResult.reasons.includes('viewport-layout'));
  assert.ok(canvasResult.reasons.includes('heavy-runtime-api'));
  assert.ok(canvasResult.reasons.includes('interactive-graphics'));

  const sections = Array.from(
    { length: 12 },
    (_, i) =>
      `  <section class="panel"><h2>Section ${i + 1}</h2><p>Detailed telemetry breakdown for cluster ${i + 1}.</p><div class="metric"><span>Latency</span><strong>${12 + i}ms</strong></div></section>`,
  ).join('\n');
  const richDashboard = `<!doctype html>
<html>
<head>
  <title>Operations Dashboard</title>
  <style>
    ${Array.from({ length: 30 }, (_, i) => `.rule-${i} { padding: ${i}px; border-radius: 8px; background: #fff; }`).join('\n')}
  </style>
</head>
<body>
  <nav><a href="#a">Overview</a><a href="#b">Metrics</a></nav>
  <main>
${sections}
  </main>
  <footer>Generated report</footer>
</body>
</html>`;
  const dashboardResult = analyzeHtmlComplexity(richDashboard);
  assert.equal(dashboardResult.isComplex, true);
  assert.ok(dashboardResult.metrics.tagCount >= 60);
  assert.ok(dashboardResult.metrics.landmarkCount >= 3);
});

test('analyzeHtmlComplexity honors explicit fence meta overrides', () => {
  const tiny = '<p>Hello</p>';
  assert.equal(analyzeHtmlComplexity(tiny, 'sidebar title="Forced Card"').isComplex, true);
  assert.equal(analyzeHtmlComplexity(tiny, 'artifact').isComplex, true);
  assert.equal(analyzeHtmlComplexity(tiny, 'document').isComplex, true);

  const huge = `<!doctype html><html><body>${'<section><p>Item</p></section>'.repeat(120)}</body></html>`;
  assert.equal(analyzeHtmlComplexity(huge).isComplex, true);
  assert.equal(analyzeHtmlComplexity(huge, 'inline title="Keep Inline"').isComplex, false);
});

test('deriveHtmlDocumentTitle prioritizes meta title, specific <title>, and <h1>', () => {
  assert.equal(
    deriveHtmlDocumentTitle('<title>Page</title><h1>Heading</h1>', 'title="Custom Dashboard" sidebar', 'HTML Document'),
    'Custom Dashboard',
  );
  assert.equal(
    deriveHtmlDocumentTitle('<title>Q4 Revenue &amp; Growth</title><h1>Ignored</h1>', undefined, 'HTML Document'),
    'Q4 Revenue & Growth',
  );
  assert.equal(
    deriveHtmlDocumentTitle('<title>Document</title><h1>Interactive <span>Map</span></h1>', undefined, 'HTML Document'),
    'Interactive Map',
  );
  assert.equal(deriveHtmlDocumentTitle('<div>No title here</div>', undefined, 'HTML Document'), 'HTML Document');
});

test('formatByteSize and computeArtifactId produce stable, readable outputs', () => {
  assert.equal(formatByteSize(0), '0 B');
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(9626), '9.4 KB');
  assert.equal(formatByteSize(128 * 1024), '128 KB');
  assert.equal(formatByteSize(1.5 * 1024 * 1024), '1.5 MB');

  const id1 = computeArtifactId('html', '<h1>Hello</h1>');
  const id2 = computeArtifactId('html', '<h1>Hello</h1>');
  const id3 = computeArtifactId('html', '<h1>World</h1>');
  const idSvg = computeArtifactId('svg', '<h1>Hello</h1>');
  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
  assert.notEqual(id1, idSvg);
  assert.match(id1, /^html-[0-9a-f]{16}-[0-9a-z]+$/);
});
