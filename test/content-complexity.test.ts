/**
 * Unit tests for unified content complexity classification (HTML, SVG, Markdown,
 * structured data, diffs, and general code), title extraction, and deterministic IDs.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  COMPLEX_CONTENT_SCORE_THRESHOLD,
  analyzeCodeComplexity,
  analyzeFenceComplexity,
  analyzeHtmlComplexity,
  analyzeSvgComplexity,
  computeArtifactId,
  deriveFenceDocumentTitle,
  fileExtensionForFence,
  formatByteSize,
  formatFenceLanguageLabel,
  shouldCollapseWhileStreaming,
} from '../src/shared/content-complexity.ts';

test('analyzeHtmlComplexity keeps lightweight HTML snippets inline and moves complex apps to Sidebar', () => {
  const badge = '<div style="padding:12px;border-radius:8px;background:#eef">Build passing</div>';
  assert.equal(analyzeHtmlComplexity(badge).isComplex, false);

  const simpleCounter = `
<style>.box{display:inline-flex;gap:8px;padding:12px;border:1px solid #ddd}</style>
<div class="box"><button id="dec">-</button><span id="val">0</span><button id="inc">+</button></div>
<script>let n=0;inc.onclick=()=>val.textContent=++n;dec.onclick=()=>val.textContent=--n;</script>
`;
  const counterResult = analyzeHtmlComplexity(simpleCounter);
  assert.equal(counterResult.isComplex, false);
  assert.ok(counterResult.score < COMPLEX_CONTENT_SCORE_THRESHOLD);

  const interactiveCanvasApp = `<!doctype html>
<html>
<head>
  <title>Particle Physics Playground</title>
  <style>html,body{margin:0;height:100vh;overflow:hidden}.hud{position:fixed;top:16px}</style>
</head>
<body>
  <header class="hud"><h1>Particle Physics</h1></header>
  <canvas id="stage"></canvas>
  <script>
    const ctx = document.getElementById('stage').getContext('2d');
    function step() { ctx.clearRect(0, 0, 800, 600); requestAnimationFrame(step); }
    requestAnimationFrame(step);
  </script>
</body>
</html>`;
  const canvasResult = analyzeFenceComplexity('html', interactiveCanvasApp);
  assert.equal(canvasResult.isComplex, true);
  assert.equal(canvasResult.category, 'html');
  assert.ok(canvasResult.reasons.includes('viewport-layout'));
  assert.ok(canvasResult.reasons.includes('interactive-graphics'));
});

test('analyzeSvgComplexity keeps simple icons inline and flags dense architecture diagrams', () => {
  const simpleIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">
  <rect x="2" y="2" width="32" height="32" rx="8" fill="#4176e6"/>
  <circle cx="18" cy="18" r="8" fill="#fff"/>
</svg>`;
  assert.equal(analyzeSvgComplexity(simpleIcon).isComplex, false);

  const nodes = Array.from(
    { length: 18 },
    (_, i) =>
      `  <g transform="translate(${(i % 6) * 190}, ${Math.floor(i / 6) * 200})">\n    <rect width="160" height="80" rx="10" fill="url(#g1)" filter="url(#shadow)"/>\n    <text x="80" y="45" text-anchor="middle">Service ${i + 1}</text>\n    <path d="M160 40 L190 40" stroke="#666" marker-end="url(#arrow)"/>\n  </g>`,
  ).join('\n');
  const architectureDiagram = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720">
  <title>Distributed Architecture</title>
  <defs>
    <linearGradient id="g1"><stop offset="0%" stop-color="#fff"/></linearGradient>
    <filter id="shadow"><feDropShadow dx="0" dy="2" stdDeviation="2"/></filter>
    <marker id="arrow"><path d="M0 0 L6 3 L0 6 Z"/></marker>
  </defs>
${nodes}
</svg>`;
  const svgResult = analyzeFenceComplexity('svg', architectureDiagram);
  assert.equal(svgResult.isComplex, true);
  assert.equal(svgResult.category, 'svg');
  assert.ok(svgResult.reasons.includes('rich-vector'));
  assert.ok(svgResult.reasons.includes('large-canvas'));
  assert.ok(svgResult.reasons.includes('text-heavy-diagram'));
});

test('analyzeCodeComplexity keeps normal code/math inline and flags overly complex code, Markdown, JSON, and diffs', () => {
  const shortTs = `export function add(a: number, b: number): number {\n  return a + b;\n}`;
  assert.equal(analyzeFenceComplexity('typescript', shortTs).isComplex, false);

  // Math stays inline unless explicitly opted in via meta.
  const longMath = Array.from({ length: 200 }, (_, i) => `x_{${i}} = \\sum_{k=0}^{n} a_{k}`).join(' \\\\\n');
  assert.equal(analyzeFenceComplexity('math', longMath).isComplex, false);
  assert.equal(analyzeFenceComplexity('math', longMath, 'sidebar').isComplex, true);

  // Large multi-symbol TypeScript module -> Sidebar
  const longTs = Array.from(
    { length: 20 },
    (_, i) =>
      `export interface Record${i} {\n  readonly id: string;\n  readonly value: number;\n  readonly payload: string;\n}\nexport function handleRecord${i}(input: Record${i}): string {\n  return \`\${input.id}:\${input.value}:\${input.payload}\`;\n}\n`,
  ).join('\n');
  const tsResult = analyzeFenceComplexity('ts', longTs);
  assert.equal(tsResult.isComplex, true);
  assert.equal(tsResult.category, 'code');
  assert.ok(tsResult.reasons.includes('dense-code'));

  // Large structured Markdown spec -> Sidebar
  const longMd = Array.from(
    { length: 10 },
    (_, i) =>
      `## Section ${i + 1}: Subsystem Design\n\n${'Detailed architectural rationale and edge-case specification for this subsystem. '.repeat(6)}\n\n- Requirement A${i}\n- Requirement B${i}\n- Requirement C${i}\n- Requirement D${i}\n`,
  ).join('\n');
  const mdResult = analyzeCodeComplexity('markdown', `# Platform RFC\n\n${longMd}`);
  assert.equal(mdResult.isComplex, true);
  assert.equal(mdResult.category, 'markdown');
  assert.ok(mdResult.reasons.includes('multi-section-doc'));

  // Large JSON payload -> Sidebar
  const largeJson = JSON.stringify(
    Object.fromEntries(
      Array.from({ length: 140 }, (_, i) => [`service_${i}`, { host: `10.0.0.${i}`, port: 8000 + i }]),
    ),
    null,
    2,
  );
  const jsonResult = analyzeFenceComplexity('json', largeJson);
  assert.equal(jsonResult.isComplex, true);
  assert.equal(jsonResult.category, 'data');

  // Explicit meta overrides across languages
  assert.equal(analyzeFenceComplexity('python', 'print(1)', 'sidebar title="run.py"').isComplex, true);
  assert.equal(analyzeFenceComplexity('ts', longTs, 'inline').isComplex, false);
});

test('deriveFenceDocumentTitle extracts meaningful titles across HTML, SVG, Markdown, diffs, and code', () => {
  assert.equal(
    deriveFenceDocumentTitle('html', '<title>Page</title>', 'title="Custom Dashboard" sidebar'),
    'Custom Dashboard',
  );
  assert.equal(deriveFenceDocumentTitle('ts', 'export const x = 1;', 'src/server/index.ts'), 'src/server/index.ts');
  assert.equal(
    deriveFenceDocumentTitle('html', '<title>Document</title><h1>Interactive <span>Map</span></h1>'),
    'Interactive Map',
  );
  assert.equal(deriveFenceDocumentTitle('svg', '<svg aria-label="Network Topology"><rect/></svg>'), 'Network Topology');
  assert.equal(
    deriveFenceDocumentTitle('markdown', '# Architecture Walkthrough\n\nBody text'),
    'Architecture Walkthrough',
  );
  assert.equal(deriveFenceDocumentTitle('diff', '--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1 +1 @@'), 'src/app.ts');
  assert.equal(deriveFenceDocumentTitle('python', '# scripts/train_model.py\nimport math\n'), 'scripts/train_model.py');
});

test('formatting helpers and deterministic artifact IDs stay stable and distinct', () => {
  assert.equal(formatByteSize(0), '0 B');
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(9626), '9.4 KB');
  assert.equal(formatByteSize(128 * 1024), '128 KB');
  assert.equal(formatByteSize(1.5 * 1024 * 1024), '1.5 MB');

  assert.equal(formatFenceLanguageLabel('ts'), 'TypeScript');
  assert.equal(formatFenceLanguageLabel('py'), 'Python');
  assert.equal(formatFenceLanguageLabel('md'), 'Markdown');
  assert.equal(fileExtensionForFence('html'), 'html');
  assert.equal(fileExtensionForFence('svg'), 'svg');
  assert.equal(fileExtensionForFence('code', 'typescript'), 'ts');
  assert.equal(fileExtensionForFence('code', 'unknownlang'), 'txt');

  const id1 = computeArtifactId('code', 'const x = 1;', 'ts');
  const id2 = computeArtifactId('code', 'const x = 1;', 'ts');
  const id3 = computeArtifactId('code', 'const x = 1;', 'py');
  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
  assert.match(id1, /^ts-[0-9a-f]{16}-[0-9a-z]+$/);
});

test('shouldCollapseWhileStreaming collapses full HTML, large SVG, and meta-tagged fences mid-stream', () => {
  assert.equal(shouldCollapseWhileStreaming('html', '<div>Hello'), false);
  assert.equal(shouldCollapseWhileStreaming('html', '<!doctype html>\n<html><head><title>App'), true);
  assert.equal(shouldCollapseWhileStreaming('html', '<!doctype html><html>', 'inline'), false);

  assert.equal(shouldCollapseWhileStreaming('svg', '<svg viewBox="0 0 36 36"><rect'), false);
  assert.equal(shouldCollapseWhileStreaming('svg', '<svg viewBox="0 0 1200 720"><title>Arch'), true);

  assert.equal(shouldCollapseWhileStreaming('ts', 'export const a = 1;'), false);
  assert.equal(shouldCollapseWhileStreaming('ts', 'export const a = 1;', 'sidebar'), true);
  assert.equal(shouldCollapseWhileStreaming('math', 'x^2 + y^2 = z^2'), false);
});
