/**
 * Unit tests for incremental streaming JSON extraction, durable artifact call
 * resource addresses, and visual fence language / XML `<svg>` sniffing.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  extractLoggedRenderArtifact,
  extractStreamingArtifactFields,
  parseArtifactToolArguments,
} from '../src/shared/artifact-stream.ts';
import {
  analyzeFenceComplexity,
  classifyContentCategory,
  deriveFenceDocumentTitle,
  resolveVisualFenceKind,
} from '../src/shared/content-complexity.ts';
import {
  ArtifactStore,
  artifactCallAddressFor,
  isArtifactResourceAddress,
  parseArtifactCallAddress,
} from '../src/shared/sandbox-core.ts';

test('extractStreamingArtifactFields decodes partial JSON fields including escapes and UTF-8', () => {
  const partial1 = '{"title":"系统架构图 \\"v2\\"","kind":"svg","content":"<svg viewBox=\\"0 0 800 600\\">\\n<rect';
  const fields1 = extractStreamingArtifactFields(partial1);
  assert.equal(fields1.title, '系统架构图 "v2"');
  assert.equal(fields1.kind, 'svg');
  assert.ok((fields1.contentBytes ?? 0) > 20);
  assert.equal(fields1.contentLines, 2);

  // Truncated mid-unicode escape and non-string extra fields are tolerated cleanly.
  const partial2 = '{"extra":{"nested":[1,2,3]},"kind":"code","lang":"TS","title":"API \\u4e2d';
  const fields2 = extractStreamingArtifactFields(partial2);
  assert.equal(fields2.kind, 'code');
  assert.equal(fields2.lang, 'ts');
  assert.equal(fields2.title, 'API 中');

  // Non-object prefixes return empty fields without throwing.
  assert.deepEqual(extractStreamingArtifactFields(''), {});
  assert.deepEqual(extractStreamingArtifactFields('[1,2,3]'), {});
});

test('parseArtifactToolArguments and extractLoggedRenderArtifact handle native and PTC events', () => {
  const parsed = parseArtifactToolArguments(
    JSON.stringify({
      title: 'Architecture Flow',
      kind: 'svg',
      content: '<svg viewBox="0 0 400 200"><rect width="100" height="50"/></svg>',
    }),
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.title, 'Architecture Flow');
  assert.equal(parsed.kind, 'svg');
  assert.equal(parsed.lang, 'svg');
  assert.match(parsed.artifactId, /^svg-/);

  const nativeLogged = extractLoggedRenderArtifact({
    type: 'tool/call',
    data: {
      callId: 'call-native-1',
      name: 'render_artifact',
      arguments: JSON.stringify({ title: 'Demo', kind: 'html', content: '<p>Hello</p>' }),
    },
  });
  assert.equal(nativeLogged?.callId, 'call-native-1');
  assert.equal(nativeLogged?.kind, 'html');

  const ptcLogged = extractLoggedRenderArtifact({
    type: 'tool/ptc-dispatch',
    data: {
      subCallId: 'sub-ptc-1',
      name: 'render_artifact',
      arguments: { title: 'Spec', kind: 'code', lang: 'md', content: '# Title\nBody' },
    },
  });
  assert.equal(ptcLogged?.callId, 'sub-ptc-1');
  assert.equal(ptcLogged?.kind, 'code');
  assert.equal(ptcLogged?.lang, 'md');

  assert.equal(
    extractLoggedRenderArtifact({
      type: 'tool/call',
      data: { callId: 'c2', name: 'bash', arguments: '{"command":"ls"}' },
    }),
    undefined,
  );
});

test('artifactCallAddressFor and parseArtifactCallAddress round-trip ordinary and subagent addresses', () => {
  const ordinary = artifactCallAddressFor({
    session: { kind: 'session', sessionId: 'sess/1' },
    callId: 'call:42',
  });
  assert.equal(isArtifactResourceAddress(ordinary), true);
  assert.deepEqual(parseArtifactCallAddress(ordinary), {
    session: { kind: 'session', sessionId: 'sess/1' },
    callId: 'call:42',
  });

  const subagent = artifactCallAddressFor({
    session: {
      kind: 'subagent',
      parentSessionId: 'parent-1',
      childSessionId: 'child-2',
      mode: 'continuable',
    },
    callId: 'sub-9',
  });
  assert.equal(isArtifactResourceAddress(subagent), true);
  assert.deepEqual(parseArtifactCallAddress(subagent), {
    session: {
      kind: 'subagent',
      parentSessionId: 'parent-1',
      childSessionId: 'child-2',
      mode: 'continuable',
    },
    callId: 'sub-9',
  });

  assert.equal(parseArtifactCallAddress('dsh-resource://dsh-renderer/call/only-one'), null);
  assert.equal(parseArtifactCallAddress('dsh-resource://dsh-renderer/call/%E0%A4%A/c1'), null);
  assert.equal(parseArtifactCallAddress('dsh-resource://dsh-renderer/call/s1/c1?foo=bar'), null);
  assert.equal(isArtifactResourceAddress('dsh-resource://other/artifact/x'), false);

  // ArtifactStore indexes custom durable call addresses and cleans them up on eviction.
  const store = new ArtifactStore(2);
  const rec = store.put({
    id: 'html-abc',
    address: ordinary,
    kind: 'html',
    lang: 'html',
    title: 'Saved',
    code: '<p>ok</p>',
  });
  assert.equal(store.getByAddress(ordinary), rec);
  store.put({ id: 'a2', kind: 'svg', title: 'S2', code: '<svg/>' });
  store.put({ id: 'a3', kind: 'svg', title: 'S3', code: '<svg/>' });
  assert.equal(store.getByAddress(ordinary), undefined, 'evicted record also clears its address index');
});

test('resolveVisualFenceKind handles html/svg aliases and xml root <svg> sniffing accurately', () => {
  assert.equal(resolveVisualFenceKind('html', '<div>hi</div>'), 'html');
  assert.equal(resolveVisualFenceKind('htm', '<div>hi</div>'), 'html');
  assert.equal(resolveVisualFenceKind('XHTML', '<html></html>'), 'html');
  assert.equal(resolveVisualFenceKind('svg', '<svg></svg>'), 'svg');
  assert.equal(resolveVisualFenceKind('svg+xml', '<svg></svg>'), 'svg');

  const xmlWithSvg =
    '<?xml version="1.0" encoding="UTF-8"?>\n<!-- diagram -->\n<svg viewBox="0 0 200 100"><title>Flow</title><rect width="50" height="50"/></svg>';
  assert.equal(resolveVisualFenceKind('xml', xmlWithSvg), 'svg');
  assert.equal(classifyContentCategory('xml', xmlWithSvg), 'svg');
  assert.equal(deriveFenceDocumentTitle('xml', xmlWithSvg), 'Flow');
  assert.equal(analyzeFenceComplexity('xml', xmlWithSvg).category, 'svg');

  const plainXml = '<?xml version="1.0"?><project><name>demo</name></project>';
  assert.equal(resolveVisualFenceKind('xml', plainXml), null);
  assert.equal(classifyContentCategory('xml', plainXml), 'data');
  assert.equal(analyzeFenceComplexity('xml', plainXml).category, 'data');
});
