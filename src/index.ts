/**
 * dsh-renderer Host entry (`renderer` bundle row).
 *
 * Responsibilities on the Host:
 * 1. Validate and normalize plugin configuration through Schemastery.
 * 2. Publish normalized configuration to the Web GUI via `webserver/index-inject`
 *    (`globalThis.__DSH_RENDERER_CONFIG__`) so the browser half stays in sync
 *    without duplicating configuration storage.
 * 3. Optionally bridge base64 `data:image/*` payloads returned by third-party
 *    tools into durable DSH `ImageBlock` attachments when `bridgeToolDataImages`
 *    is enabled and `ctx.attachments` is mounted.
 *
 * @module dsh-renderer
 */

import type { Context } from '@deepseek-ai/cordis';
import {
  Config,
  DEFAULT_RENDERER_CONFIG,
  RENDERER_CONFIG_GLOBAL,
  SUPPORTED_FENCE_LANGUAGES,
  normalizeClientConfig,
  resolveConfig,
  type DefaultViewMode,
  type FenceLanguage,
  type RendererPluginConfig,
} from './config.ts';
import { ARTIFACT_SKILL_REGISTRATION, type HostSkillsService } from './host/artifact-skill.ts';
import {
  createArtifactPromptSection,
  createRenderArtifactToolDefinition,
  type HostSystemPromptService,
  type HostToolsService,
} from './host/artifact-tool.ts';
import {
  bridgeToolResultDataImages,
  type HostAttachmentsService,
  type PostToolAcceptDecision,
  type ToolExecutionOutcome,
} from './host/media-bridge.ts';

/** Cordis plugin name. */
export const name = 'renderer';

/** Host services required before {@link apply} runs (none: optional hooks bind lazily). */
export const inject = [] as const;

export {
  Config,
  DEFAULT_RENDERER_CONFIG,
  RENDERER_CONFIG_GLOBAL,
  SUPPORTED_FENCE_LANGUAGES,
  normalizeClientConfig,
  resolveConfig,
};
export type { DefaultViewMode, FenceLanguage, RendererPluginConfig };

/** Minimal structural view of Cordis event/service hooks not declared in `@deepseek-ai/cordis`. */
interface HostExtensionContext {
  on(event: string, listener: (...args: unknown[]) => unknown): () => void;
  get?(name: string): unknown;
  inject?(deps: readonly string[], callback: (ctx: HostExtensionContext) => void): unknown;
  effect?(body: () => (() => void) | void, label?: string): () => void;
}

/** Structured index injection row consumed by `@deepseek-ai/dsh-host-webserver`. */
interface GlobalIndexInjectionRow {
  readonly kind: 'global';
  readonly name: string;
  readonly value: unknown;
}

/**
 * Activate the Host side of `@aqian0/dsh-renderer`.
 *
 * @param ctx - live Cordis context.
 * @param config - partial plugin configuration.
 */
export function apply(ctx: Context, config: Partial<RendererPluginConfig> = {}): void {
  const resolved = resolveConfig(config);
  const ext = ctx as unknown as HostExtensionContext;

  // Publish normalized configuration into every served Web GUI boot HTML.
  ext.on('webserver/index-inject', (rawTable: unknown) => {
    if (!Array.isArray(rawTable)) return;
    const row: GlobalIndexInjectionRow = {
      kind: 'global',
      name: RENDERER_CONFIG_GLOBAL,
      value: resolved,
    };
    (rawTable as GlobalIndexInjectionRow[]).push(row);
  });

  // Register first-class `render_artifact` tool, tool-aware prompt guidance, and bundled skill.
  if (resolved.enableArtifactTool) {
    const toolDef = createRenderArtifactToolDefinition({ maxContentBytes: resolved.maxContentBytes });
    const registerOnTools = (target: HostExtensionContext): void => {
      const tools = target.get?.('tools') as HostToolsService | undefined;
      if (tools === undefined || typeof tools.register !== 'function') return;
      if (typeof target.effect === 'function') {
        target.effect(() => tools.register(toolDef), 'dsh-renderer: render_artifact tool');
      } else {
        tools.register(toolDef);
      }
    };
    const registerPrompt = (target: HostExtensionContext): void => {
      const prompt = target.get?.('systemPrompt') as HostSystemPromptService | undefined;
      if (prompt === undefined || typeof prompt.section !== 'function') return;
      const section = createArtifactPromptSection(() => target.get?.('tools') as HostToolsService | undefined);
      if (typeof target.effect === 'function') {
        target.effect(() => prompt.section(section), 'dsh-renderer: artifact prompt section');
      } else {
        prompt.section(section);
      }
    };
    const registerSkill = (target: HostExtensionContext): void => {
      const skills = target.get?.('skills') as HostSkillsService | undefined;
      if (skills === undefined || typeof skills.register !== 'function') return;
      if (typeof target.effect === 'function') {
        target.effect(() => skills.register(ARTIFACT_SKILL_REGISTRATION), 'dsh-renderer: visual-artifact skill');
      } else {
        skills.register(ARTIFACT_SKILL_REGISTRATION);
      }
    };

    if (typeof ext.inject === 'function') {
      ext.inject(['tools'], registerOnTools);
      ext.inject(['systemPrompt'], registerPrompt);
      if (resolved.enableArtifactSkill) {
        ext.inject(['skills'], registerSkill);
      }
    } else {
      registerOnTools(ext);
      registerPrompt(ext);
      if (resolved.enableArtifactSkill) {
        registerSkill(ext);
      }
    }
  }

  // Optional tool output image bridge: stays inactive unless explicitly enabled.
  if (resolved.bridgeToolDataImages) {
    ext.on(
      'tools/post-execute',
      async (exec: unknown, result: unknown, next: unknown): Promise<PostToolAcceptDecision | unknown> => {
        const nextFn = typeof next === 'function' ? (next as () => Promise<unknown>) : undefined;
        const attachments = ext.get?.('attachments') as HostAttachmentsService | undefined;
        if (
          attachments === undefined ||
          typeof attachments.saveImage !== 'function' ||
          result === null ||
          typeof result !== 'object'
        ) {
          return nextFn?.();
        }
        const execObj = exec !== null && typeof exec === 'object' ? (exec as Record<string, unknown>) : {};
        const toolName = typeof execObj['name'] === 'string' ? execObj['name'] : 'tool';
        const signal = execObj['signal'] instanceof AbortSignal ? execObj['signal'] : undefined;

        const enriched = await bridgeToolResultDataImages(toolName, result as ToolExecutionOutcome, attachments, {
          maxBytes: resolved.maxContentBytes,
          signal,
        });
        if (enriched === null) {
          return nextFn?.();
        }
        return { kind: 'accept', content: enriched } satisfies PostToolAcceptDecision;
      },
    );
  }
}
