/**
 * Unit tests for the Host plugin entry, configuration schema, index injection,
 * and optional tool data-image attachment bridge.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import {
  Config,
  DEFAULT_RENDERER_CONFIG,
  RENDERER_CONFIG_GLOBAL,
  apply,
  inject,
  name,
  normalizeClientConfig,
  resolveConfig,
} from '../src/index.ts';
import { bridgeToolResultDataImages, type HostAttachmentsService } from '../src/host/media-bridge.ts';

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('host entry exports Cordis plugin metadata and normalizes config defaults', () => {
  assert.equal(name, 'renderer');
  assert.deepEqual([...inject], []);
  assert.ok(Config !== undefined);
  assert.deepEqual(resolveConfig(), DEFAULT_RENDERER_CONFIG);
  assert.deepEqual(resolveConfig({}), DEFAULT_RENDERER_CONFIG);
});

test('resolveConfig deduplicates fenceLanguages and validates bounds', () => {
  const resolved = resolveConfig({
    fenceLanguages: ['svg', 'html', 'svg'],
    defaultView: 'code',
    htmlInteractiveMode: 'auto',
    allowExternalResources: true,
    inlineMaxHeight: 640,
    maxActiveSandboxes: 10,
  });
  assert.deepEqual(resolved.fenceLanguages, ['svg', 'html']);
  assert.equal(resolved.defaultView, 'code');
  assert.equal(resolved.htmlInteractiveMode, 'auto');
  assert.equal(resolved.allowExternalResources, true);
  assert.equal(resolved.inlineMaxHeight, 640);
  assert.equal(resolved.maxActiveSandboxes, 10);

  assert.throws(() => resolveConfig({ maxContentBytes: 100 }), /expected/);
  assert.throws(() => resolveConfig({ maxActiveSandboxes: 0 }), /expected/);
});

test('normalizeClientConfig safely coerces untrusted browser global payloads', () => {
  assert.deepEqual(normalizeClientConfig(undefined), DEFAULT_RENDERER_CONFIG);
  assert.deepEqual(normalizeClientConfig('invalid'), DEFAULT_RENDERER_CONFIG);

  const normalized = normalizeClientConfig({
    enableFencePreview: false,
    fenceLanguages: ['html', 'evil', 'html', 'svg'],
    defaultView: 'code',
    htmlInteractiveMode: 'off',
    allowExternalResources: true,
    enableWorkbench: false,
    enableTurnMediaFallback: false,
    bridgeToolDataImages: true,
    maxContentBytes: 999_999_999,
    inlineMaxHeight: 10,
    maxActiveSandboxes: 100,
  });
  assert.equal(normalized.enableFencePreview, false);
  assert.deepEqual(normalized.fenceLanguages, ['html', 'svg']);
  assert.equal(normalized.defaultView, 'code');
  assert.equal(normalized.htmlInteractiveMode, 'off');
  assert.equal(normalized.allowExternalResources, true);
  assert.equal(normalized.enableWorkbench, false);
  assert.equal(normalized.enableTurnMediaFallback, false);
  assert.equal(normalized.bridgeToolDataImages, true);
  assert.equal(normalized.maxContentBytes, 16_777_216);
  assert.equal(normalized.inlineMaxHeight, 120);
  assert.equal(normalized.maxActiveSandboxes, 32);
});

test('apply injects normalized config into webserver/index-inject table', () => {
  const ctx = new Context();
  apply(ctx, { htmlInteractiveMode: 'off', inlineMaxHeight: 360 });

  const table: Array<{ kind: string; name: string; value: unknown }> = [];
  (ctx as unknown as { emit(event: string, ...args: unknown[]): void }).emit('webserver/index-inject', table, {});

  assert.equal(table.length, 1);
  assert.equal(table[0]?.kind, 'global');
  assert.equal(table[0]?.name, RENDERER_CONFIG_GLOBAL);
  const injected = table[0]?.value as typeof DEFAULT_RENDERER_CONFIG;
  assert.equal(injected.htmlInteractiveMode, 'off');
  assert.equal(injected.inlineMaxHeight, 360);
});

test('bridgeToolResultDataImages persists base64 images via attachments service', async () => {
  const saved: Array<{ mediaType: string; bytes: number; name?: string }> = [];
  const attachments: HostAttachmentsService = {
    imageLimits: { maxImageBytes: 65_536 },
    async saveImage(input) {
      saved.push({ mediaType: input.mediaType, bytes: input.data.byteLength, name: input.name });
      return { attachmentId: `sha256:mock-${saved.length}`, mediaType: input.mediaType, bytes: input.data.byteLength };
    },
  };

  const result = {
    isError: false,
    content: [
      {
        type: 'text',
        text: `Generated preview: data:image/png;base64,${TINY_PNG_BASE64} and duplicate data:image/png;base64,${TINY_PNG_BASE64}`,
      },
    ],
  };

  const enriched = await bridgeToolResultDataImages('chart_tool', result, attachments, { maxBytes: 524_288 });
  assert.ok(enriched !== null);
  assert.equal(enriched.length, 2);
  assert.equal(enriched[1]?.type, 'image');
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.mediaType, 'image/png');
  assert.equal(saved[0]?.name, 'chart_tool-image-1.png');
});

test('bridgeToolResultDataImages skips errors, oversized payloads, and aborted signals', async () => {
  let called = 0;
  const attachments: HostAttachmentsService = {
    async saveImage() {
      called += 1;
      return {};
    },
  };

  assert.equal(
    await bridgeToolResultDataImages(
      't',
      { isError: true, content: [{ type: 'text', text: `data:image/png;base64,${TINY_PNG_BASE64}` }] },
      attachments,
      { maxBytes: 524_288 },
    ),
    null,
  );

  assert.equal(
    await bridgeToolResultDataImages(
      't',
      { isError: false, content: [{ type: 'text', text: `data:image/png;base64,${TINY_PNG_BASE64}` }] },
      attachments,
      { maxBytes: 8 },
    ),
    null,
  );

  const ac = new AbortController();
  ac.abort();
  assert.equal(
    await bridgeToolResultDataImages(
      't',
      { isError: false, content: [{ type: 'text', text: `data:image/png;base64,${TINY_PNG_BASE64}` }] },
      attachments,
      { maxBytes: 524_288, signal: ac.signal },
    ),
    null,
  );

  assert.equal(called, 0);
});

test('apply activates tools/post-execute bridge only when bridgeToolDataImages is true', async () => {
  const ctx = new Context();
  const saved: unknown[] = [];
  const fakeAttachments: HostAttachmentsService = {
    async saveImage(input) {
      const ref = { attachmentId: 'sha256:test', mediaType: input.mediaType, bytes: input.data.byteLength };
      saved.push(ref);
      return ref;
    },
  };

  // Expose fake attachments on the context without needing the real service package.
  const ext = ctx as unknown as {
    get(name: string): unknown;
    waterfall(event: string, ...args: unknown[]): Promise<unknown>;
  };
  const originalGet = ext.get.bind(ctx);
  (ctx as unknown as { get(name: string): unknown }).get = (key: string) =>
    key === 'attachments' ? fakeAttachments : originalGet(key);

  apply(ctx, { bridgeToolDataImages: true });

  const outcome = (await ext.waterfall(
    'tools/post-execute',
    { name: 'mcp_plot', signal: new AbortController().signal },
    { isError: false, content: [{ type: 'text', text: `data:image/png;base64,${TINY_PNG_BASE64}` }] },
    async () => ({ kind: 'accept' }),
  )) as { kind: string; content?: Array<{ type: string }> };

  assert.equal(outcome.kind, 'accept');
  assert.equal(outcome.content?.length, 2);
  assert.equal(outcome.content?.[1]?.type, 'image');
  assert.equal(saved.length, 1);
});
