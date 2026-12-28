/**
 * Unit tests for the Host plugin entry, configuration schema, index injection,
 * and optional tool data-image attachment bridge.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import { SystemPrompt } from '@deepseek-ai/dsh-system-prompt';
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
import { ARTIFACT_SKILL_NAME } from '../src/host/artifact-skill.ts';
import {
  ARTIFACT_PROMPT_SECTION_NAME,
  ARTIFACT_TOOL_GUIDANCE,
  ARTIFACT_TOOL_NAME,
  createRenderArtifactToolDefinition,
  type RenderArtifactOutput,
} from '../src/host/artifact-tool.ts';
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
    allowExternalResources: true,
    inlineMaxHeight: 640,
    maxActiveSandboxes: 10,
  });
  assert.deepEqual(resolved.fenceLanguages, ['svg', 'html']);
  assert.equal(resolved.defaultView, 'code');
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
    allowExternalResources: true,
    enableWorkbench: false,
    complexContentToSidebar: false,
    enableArtifactTool: false,
    enableArtifactSkill: false,
    autoOpenArtifact: false,
    enableTurnMediaFallback: false,
    bridgeToolDataImages: true,
    maxContentBytes: 999_999_999,
    inlineMaxHeight: 10,
    maxActiveSandboxes: 100,
  });
  assert.equal(normalized.enableFencePreview, false);
  assert.deepEqual(normalized.fenceLanguages, ['html', 'svg']);
  assert.equal(normalized.defaultView, 'code');
  assert.equal(normalized.allowExternalResources, true);
  assert.equal(normalized.enableWorkbench, false);
  assert.equal(normalized.complexContentToSidebar, false);
  assert.equal(normalized.enableArtifactTool, false);
  assert.equal(normalized.enableArtifactSkill, false);
  assert.equal(normalized.autoOpenArtifact, false);
  assert.equal(normalized.enableTurnMediaFallback, false);
  assert.equal(normalized.bridgeToolDataImages, true);
  assert.equal(normalized.maxContentBytes, 16_777_216);
  assert.equal(normalized.inlineMaxHeight, 120);
  assert.equal(normalized.maxActiveSandboxes, 32);

  assert.equal(DEFAULT_RENDERER_CONFIG.autoOpenArtifact, true);
  assert.equal(DEFAULT_RENDERER_CONFIG.enableArtifactSkill, true);
});

test('apply injects normalized config into webserver/index-inject table', () => {
  const ctx = new Context();
  apply(ctx, { allowExternalResources: true, inlineMaxHeight: 360 });

  const table: Array<{ kind: string; name: string; value: unknown }> = [];
  (ctx as unknown as { emit(event: string, ...args: unknown[]): void }).emit('webserver/index-inject', table, {});

  assert.equal(table.length, 1);
  assert.equal(table[0]?.kind, 'global');
  assert.equal(table[0]?.name, RENDERER_CONFIG_GLOBAL);
  const injected = table[0]?.value as typeof DEFAULT_RENDERER_CONFIG;
  assert.equal(injected.allowExternalResources, true);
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

test('createRenderArtifactToolDefinition validates inputs and returns deterministic artifact metadata', async () => {
  const def = createRenderArtifactToolDefinition({ maxContentBytes: 1024 });
  assert.equal(def['name'], ARTIFACT_TOOL_NAME);
  assert.equal(def['host'], 'independent');
  assert.deepEqual(def['guidance'], ARTIFACT_TOOL_GUIDANCE);

  const execute = def['execute'] as (args: unknown, exec?: { signal?: AbortSignal }) => Promise<RenderArtifactOutput>;
  const output = def['output'] as { render(args: unknown, value: RenderArtifactOutput): Array<{ text: string }> };

  const res = await execute({
    title: 'Solar System Demo',
    kind: 'html',
    content: '<!doctype html><html><body><h1>Solar</h1></body></html>',
  });
  assert.equal(res.title, 'Solar System Demo');
  assert.equal(res.kind, 'html');
  assert.equal(res.lang, 'html');
  assert.equal(res.lines, 1);
  assert.match(res.artifactId, /^html-/);

  const rendered = output.render({}, res);
  assert.match(rendered[0]?.text ?? '', /Solar System Demo/);

  await assert.rejects(() => execute({ title: '', kind: 'html', content: '<p>x</p>' }), /title/);
  await assert.rejects(() => execute({ title: 'Bad', kind: 'pdf', content: 'x' }), /kind/);
  await assert.rejects(() => execute({ title: 'Big', kind: 'code', content: 'x'.repeat(2000) }), /maxContentBytes/);

  const ac = new AbortController();
  ac.abort(new Error('cancelled'));
  await assert.rejects(
    () => execute({ title: 'A', kind: 'html', content: '<p>a</p>' }, { signal: ac.signal }),
    /cancelled/,
  );
});

test('should resolve a finite order after file delivery when DSH registers artifact guidance', () => {
  const prompt = SystemPrompt.prototype;
  const order = prompt.getSectionOrder(ARTIFACT_TOOL_GUIDANCE.order);
  assert.ok(Number.isFinite(order), 'DSH rejects guidance with an unknown section order');
  assert.ok(order > prompt.getSectionOrder('DELIVERABLE_FILE_REFERENCES'));
  const sourceOrder = prompt.getSectionOrder('HARNESS_SOURCE');
  // DSH breaks ties by the section name in code-unit order.
  assert.ok(order < sourceOrder || (order === sourceOrder && ARTIFACT_TOOL_GUIDANCE.section < 'harness:source'));
});

test('apply registers render_artifact tool with native guidance and bundled skill when Host services exist', async () => {
  const registeredTools: Array<Record<string, unknown>> = [];
  const registeredSections: Array<Record<string, unknown>> = [];
  const registeredSkills: Array<Record<string, unknown>> = [];
  let disposedCount = 0;

  const ctx = new Context();
  (ctx as unknown as { provide(name: string, value: unknown): void }).provide('tools', {
    register: (def: Record<string, unknown>) => {
      registeredTools.push(def);
      return () => {
        disposedCount += 1;
      };
    },
  });
  (ctx as unknown as { provide(name: string, value: unknown): void }).provide('systemPrompt', {
    section: (sec: Record<string, unknown>) => {
      registeredSections.push(sec);
      return () => {
        disposedCount += 1;
      };
    },
  });
  (ctx as unknown as { provide(name: string, value: unknown): void }).provide('skills', {
    register: (skill: Record<string, unknown>) => {
      registeredSkills.push(skill);
      return () => {
        disposedCount += 1;
      };
    },
  });

  apply(ctx, { enableArtifactTool: true, enableArtifactSkill: true });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(registeredTools.length, 1);
  assert.equal(registeredTools[0]?.['name'], ARTIFACT_TOOL_NAME);
  assert.equal(registeredTools[0]?.['host'], 'independent');
  const guidance = registeredTools[0]?.['guidance'] as
    | { readonly section?: string; readonly order?: string; readonly text?: string }
    | undefined;
  assert.ok(guidance !== undefined, 'tool definition must carry DSH native guidance');
  assert.equal(guidance.section, ARTIFACT_PROMPT_SECTION_NAME);
  assert.equal(guidance.order, ARTIFACT_TOOL_GUIDANCE.order);
  assert.match(guidance.text ?? '', /render_artifact/);
  assert.equal(
    registeredSections.length,
    0,
    'prompt guidance is owned by ToolDefinition.guidance rather than a separate systemPrompt.section call',
  );
  assert.equal(registeredSkills.length, 1);
  assert.equal(registeredSkills[0]?.['name'], ARTIFACT_SKILL_NAME);
  await ctx.fiber.dispose();
  assert.equal(disposedCount, 2);

  const noSkillCtx = new Context();
  let skillCalls = 0;
  (noSkillCtx as unknown as { provide(name: string, value: unknown): void }).provide('skills', {
    register: () => {
      skillCalls += 1;
      return () => {};
    },
  });
  apply(noSkillCtx, { enableArtifactTool: true, enableArtifactSkill: false });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(skillCalls, 0);
  await noSkillCtx.fiber.dispose();

  const disabledCtx = new Context();
  let disabledCalls = 0;
  (disabledCtx as unknown as { provide(name: string, value: unknown): void }).provide('tools', {
    register: () => {
      disabledCalls += 1;
      return () => {};
    },
  });
  apply(disabledCtx, { enableArtifactTool: false });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(disabledCalls, 0);
  await disabledCtx.fiber.dispose();
});
