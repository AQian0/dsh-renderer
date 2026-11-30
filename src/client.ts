/**
 * dsh-renderer — browser half entry (bundled into a classic IIFE script).
 *
 * DSH serves third-party client plugins as classic scripts that register a lazy
 * CommonJS factory through `window.__ModuleLoader__.load({ id, factory })`. The id
 * must match this package's manifest name (`@aqian0/dsh-renderer`).
 *
 * @module dsh-renderer/client
 */

import { RENDERER_CONFIG_GLOBAL, normalizeClientConfig } from './shared/config-defaults.ts';
import { ArtifactStore, SandboxLruPool } from './shared/sandbox-core.ts';
import { ARTIFACT_TOOL_NAME, createArtifactToolViewComponent } from './client/artifact-toolview.ts';
import { createComplexOverflowLayerComponent, createFenceLayerComponent } from './client/fence-layer.ts';
import { DICTIONARIES, EN_DICT, LOCALE_NAMESPACE, type LocaleKey } from './client/locales.ts';
import { injectRendererStyles } from './client/styles.ts';
import { createThemeBridge } from './client/theme.ts';
import { createTurnMediaComponent } from './client/turn-media.ts';
import type { ClientContext, ClientEnv, ClientSidebarRightService, ReactRuntime } from './client/types.ts';
import { registerWorkbench } from './client/workbench.ts';

/** Module id the host resolves this client bundle under (must equal package name). */
const CLIENT_BUNDLE_ID = '@aqian0/dsh-renderer';

/** Cordis client services this bundle waits for before `apply` runs. */
const inject = ['slots', 'locale'] as const;

/** Host module loader signature exposed on `globalThis.__ModuleLoader__`. */
type RequireFn = (id: string) => unknown;

interface LoaderGlobal {
  readonly __ModuleLoader__?: {
    load(module: { readonly id: string; readonly factory: (require: RequireFn) => unknown }): void;
  };
  readonly [key: string]: unknown;
}

/** Register an effect with Cordis when `ctx.effect` exists, otherwise run immediately. */
function runOwnedEffect(ctx: ClientContext, body: () => (() => void) | void, label: string): void {
  if (typeof ctx.effect === 'function') {
    ctx.effect(body, label);
  } else {
    body();
  }
}

/** Read the normalized plugin configuration published by Host `webserver/index-inject`. */
function readClientConfig() {
  const g = globalThis as unknown as LoaderGlobal;
  return normalizeClientConfig(g[RENDERER_CONFIG_GLOBAL]);
}

/** Resolve React lazily from DSH's browser module table without bundling a second React copy. */
function resolveReact(hostRequire: RequireFn): ReactRuntime | undefined {
  try {
    const mod = hostRequire('react') as Partial<ReactRuntime> | undefined;
    if (mod !== undefined && typeof mod.createElement === 'function' && typeof mod.useState === 'function') {
      return mod as ReactRuntime;
    }
  } catch {
    // Allow graceful no-op in headless/minimal smoke environments without React.
  }
  return undefined;
}

function createApply(hostRequire: RequireFn) {
  return function apply(ctx: ClientContext): void {
    const config = readClientConfig();

    // 1. Register localized copy (`dshRenderer` namespace).
    runOwnedEffect(
      ctx,
      () => {
        try {
          return ctx.locale?.register?.(LOCALE_NAMESPACE, DICTIONARIES);
        } catch {
          return undefined;
        }
      },
      'dsh-renderer: locale',
    );

    const React = resolveReact(hostRequire);
    if (React === undefined || ctx.slots === undefined) {
      return;
    }

    // 2. Bind localized translator with English fallback.
    const boundTranslate = (() => {
      try {
        return ctx.locale?.bind?.(LOCALE_NAMESPACE);
      } catch {
        return undefined;
      }
    })();
    const interpolate = (template: string, params?: Record<string, string | number>): string => {
      if (params === undefined) return template;
      return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match,
      );
    };
    const t = (key: LocaleKey, params?: Record<string, string | number>): string => {
      try {
        const translated = boundTranslate?.(key, params);
        if (typeof translated === 'string' && translated.length > 0 && translated !== key) {
          return interpolate(translated, params);
        }
      } catch {
        // Fall back to baseline English string.
      }
      return interpolate(EN_DICT[key], params);
    };

    // 3. Inject scoped plugin stylesheet and tear it down on plugin unload.
    runOwnedEffect(ctx, () => injectRendererStyles(), 'dsh-renderer: styles');

    // 4. Create live theme bridge, LRU sandbox pool, and Artifact store.
    const themeHandle = createThemeBridge(ctx);
    const sandboxPool = new SandboxLruPool(config.maxActiveSandboxes);
    const artifacts = new ArtifactStore(64);
    runOwnedEffect(
      ctx,
      () => () => {
        themeHandle.dispose();
        sandboxPool.sleepAll();
        artifacts.clear();
      },
      'dsh-renderer: runtime-state',
    );

    const openArtifact: ClientEnv['openArtifact'] = (input) => {
      const record = artifacts.put({
        id: input.id,
        kind: input.kind,
        lang: input.lang,
        title: input.title,
        code: input.code,
        sessionId: input.sessionId,
      });

      const wantSidebar = input.destination !== 'modal' && config.enableWorkbench;
      if (wantSidebar) {
        try {
          const sidebarRight = ctx.get?.('sidebarRight') as ClientSidebarRightService | undefined;
          if (sidebarRight !== undefined && typeof sidebarRight.openResource === 'function') {
            sidebarRight.openResource(record.address, {
              destination: input.destination === 'float' ? 'float' : 'sidebar',
            });
            return;
          }
        } catch {
          // Fall back to fullscreen modal if sidebarRight refuses or is unmounted.
        }
      }
      artifacts.openModal(record.id);
    };

    const env: ClientEnv = {
      React,
      config,
      t,
      theme: themeHandle.bridge,
      sandboxPool,
      artifacts,
      openArtifact,
    };

    // 5. Register Markdown fence HOC layers (`html`, `svg`) and wildcard complex-content overflow.
    const handledVisualLangs = new Set<string>();
    if (config.enableFencePreview && config.fenceLanguages.length > 0) {
      const FenceLayer = createFenceLayerComponent(env);
      for (const lang of config.fenceLanguages) {
        handledVisualLangs.add(lang);
        runOwnedEffect(
          ctx,
          () =>
            ctx.slots?.inject('conversation.chat.markdown.fence', () =>
              ctx.slots?.register(
                {
                  name: 'conversation.chat.markdown.fence',
                  key: lang,
                  id: `@aqian0/dsh-renderer/fence/${lang}`,
                },
                FenceLayer,
              ),
            ),
          `dsh-renderer: fence/${lang}`,
        );
      }
    }

    if (config.complexContentToSidebar) {
      const ComplexOverflowLayer = createComplexOverflowLayerComponent(env, handledVisualLangs);
      runOwnedEffect(
        ctx,
        () =>
          ctx.slots?.inject('conversation.chat.markdown.fence', () =>
            ctx.slots?.register(
              {
                name: 'conversation.chat.markdown.fence',
                id: '@aqian0/dsh-renderer/fence/complex',
                order: -10,
              },
              ComplexOverflowLayer,
            ),
          ),
        'dsh-renderer: fence/complex',
      );
    }

    // 6. Register custom `tool.call.toolview` card for `render_artifact`.
    if (config.enableArtifactTool) {
      const ArtifactToolView = createArtifactToolViewComponent(env);
      runOwnedEffect(
        ctx,
        () =>
          ctx.slots?.inject('tool.call.toolview', () =>
            ctx.slots?.register(
              {
                name: 'tool.call.toolview',
                key: ARTIFACT_TOOL_NAME,
              },
              ArtifactToolView,
            ),
          ),
        'dsh-renderer: artifact-toolview',
      );
    }

    // 7. Register right-Sidebar Artifact workbench + fullscreen modal fallback.
    runOwnedEffect(ctx, () => registerWorkbench(ctx, env), 'dsh-renderer: workbench');

    // 8. Register non-destructive `turnTail` fallback for raw HTML/SVG and data:image/* prose.
    if (config.enableTurnMediaFallback) {
      const TurnMedia = createTurnMediaComponent(env);
      runOwnedEffect(
        ctx,
        () =>
          ctx.slots?.inject('conversation.chat.turnTail', () =>
            ctx.slots?.register(
              {
                name: 'conversation.chat.turnTail',
                id: '@aqian0/dsh-renderer/turn-media',
                order: 30,
              },
              TurnMedia,
            ),
          ),
        'dsh-renderer: turn-media',
      );
    }
  };
}

const loader = (globalThis as unknown as LoaderGlobal).__ModuleLoader__;
loader?.load({
  id: CLIENT_BUNDLE_ID,
  factory: (hostRequire: RequireFn) => ({
    inject,
    apply: createApply(hostRequire),
  }),
});
