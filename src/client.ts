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
import { ArtifactStore, SandboxLruPool, artifactCallAddressFor } from './shared/sandbox-core.ts';
import {
  ARTIFACT_CHAT_NODE_KIND,
  createArtifactChatNodeComponent,
  createArtifactNodeDefinition,
} from './client/artifact-node.ts';
import { createArtifactResourceProvider } from './client/artifact-resource.ts';
import { ARTIFACT_TOOL_NAME, createArtifactToolViewComponent } from './client/artifact-toolview.ts';
import { createComplexOverflowLayerComponent, createFenceLayerComponent } from './client/fence-layer.ts';
import { DICTIONARIES, EN_DICT, LOCALE_NAMESPACE, type LocaleKey } from './client/locales.ts';
import { injectRendererStyles } from './client/styles.ts';
import { createThemeBridge } from './client/theme.ts';
import { createTurnMediaComponent } from './client/turn-media.ts';
import type {
  ClientContext,
  ClientEnv,
  ClientRemoteService,
  ClientResourcesService,
  ClientSessionsService,
  ClientSidebarRightService,
  ClientUiConversationService,
  ReactRuntime,
} from './client/types.ts';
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

    let artifactNodePromoted = false;

    const resolveCallAddress: NonNullable<ClientEnv['resolveCallAddress']> = (sessionId, callId) => {
      if (sessionId === undefined || sessionId.length === 0 || callId.length === 0) return undefined;
      try {
        const sessions = ctx.get?.('sessions') as ClientSessionsService | undefined;
        const child = sessions?.subagentAddress?.(sessionId);
        const session =
          child === undefined
            ? ({ kind: 'session', sessionId } as const)
            : ({
                kind: 'subagent',
                parentSessionId: child.parentSessionId,
                childSessionId: child.childSessionId,
                mode: child.mode,
              } as const);
        return artifactCallAddressFor({ session, callId });
      } catch {
        return artifactCallAddressFor({ session: { kind: 'session', sessionId }, callId });
      }
    };

    const isSessionOnScreen: NonNullable<ClientEnv['isSessionOnScreen']> = (sessionId) => {
      if (sessionId === undefined || sessionId.length === 0) return true;
      try {
        const sidebarRight = ctx.get?.('sidebarRight') as ClientSidebarRightService | undefined;
        if (sidebarRight?.mounted === undefined) return true;
        const mounted = sidebarRight.mounted.getSnapshot();
        if (mounted === undefined) return false;
        if (mounted === sessionId) return true;
        const sessions = ctx.get?.('sessions') as ClientSessionsService | undefined;
        const child = sessions?.subagentAddress?.(sessionId);
        return child !== undefined && child.parentSessionId === mounted;
      } catch {
        return true;
      }
    };

    const subscribeSessionOnScreen: NonNullable<ClientEnv['subscribeSessionOnScreen']> = (listener) => {
      try {
        const sidebarRight = ctx.get?.('sidebarRight') as ClientSidebarRightService | undefined;
        if (sidebarRight?.mounted !== undefined) {
          return sidebarRight.mounted.subscribe(listener);
        }
      } catch {
        // Optional service unavailable.
      }
      return () => {};
    };

    const openArtifact: ClientEnv['openArtifact'] = (input) => {
      const record = artifacts.put({
        id: input.id,
        address: input.address,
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
      resolveCallAddress,
      isSessionOnScreen,
      subscribeSessionOnScreen,
      isArtifactNodePromoted: () => artifactNodePromoted,
    };

    // 5. Register Markdown fence HOC layers (`html`/`htm`/`xhtml`, `svg`/`svg+xml`/`xml`)
    //    and wildcard complex-content overflow.
    const handledVisualLangs = new Set<string>();
    if (config.enableFencePreview && config.fenceLanguages.length > 0) {
      const FenceLayer = createFenceLayerComponent(env);
      const registeredSlotKeys = new Set<string>();
      const registerFenceKey = (slotKey: string): void => {
        if (registeredSlotKeys.has(slotKey)) return;
        registeredSlotKeys.add(slotKey);
        runOwnedEffect(
          ctx,
          () =>
            ctx.slots?.inject('conversation.chat.markdown.fence', () =>
              ctx.slots?.register(
                {
                  name: 'conversation.chat.markdown.fence',
                  key: slotKey,
                  id: `@aqian0/dsh-renderer/fence/${slotKey}`,
                },
                FenceLayer,
              ),
            ),
          `dsh-renderer: fence/${slotKey}`,
        );
      };

      for (const lang of config.fenceLanguages) {
        handledVisualLangs.add(lang);
        registerFenceKey(lang);
        if (lang === 'html') {
          registerFenceKey('htm');
          registerFenceKey('xhtml');
        } else if (lang === 'svg') {
          registerFenceKey('svg+xml');
          registerFenceKey('xml');
        }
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

    // 6. Promote `render_artifact` to a top-level `groupTree: 'turn'` Chat node so it stays
    //    visible outside DSH Process Grouping / Whole-Turn Folding, and keep `tool.call.toolview`
    //    as a compact receipt (or full fallback when `uiConversation` is absent).
    if (config.enableArtifactTool) {
      const ArtifactChatNode = createArtifactChatNodeComponent(env);
      const registerPromotedNode = (
        targetCtx: ClientContext,
        uiConversation: ClientUiConversationService,
      ): (() => void) => {
        if (typeof uiConversation.events?.register !== 'function') return () => {};
        const disposers: Array<() => void> = [];
        const definition = createArtifactNodeDefinition();
        disposers.push(uiConversation.events.register(definition));
        artifactNodePromoted = true;

        const slots = targetCtx.slots ?? ctx.slots;
        const stopNodeView = slots?.inject('conversation.chat.node', () =>
          slots?.register(
            {
              name: 'conversation.chat.node',
              key: ARTIFACT_CHAT_NODE_KIND,
            },
            ArtifactChatNode,
          ),
        );
        if (typeof stopNodeView === 'function') {
          disposers.push(stopNodeView);
        }

        return () => {
          artifactNodePromoted = false;
          for (const dispose of disposers.reverse()) {
            try {
              dispose();
            } catch {
              // Keep unwinding remaining registrations.
            }
          }
        };
      };

      const uiConversation = ctx.get?.('uiConversation') as ClientUiConversationService | undefined;
      if (uiConversation !== undefined && typeof uiConversation.events?.register === 'function') {
        runOwnedEffect(ctx, () => registerPromotedNode(ctx, uiConversation), 'dsh-renderer: artifact-node');
      } else if (typeof ctx.inject === 'function') {
        runOwnedEffect(
          ctx,
          () => {
            const fiber = ctx.inject?.(['uiConversation'], (scopedCtx) => {
              const lateConv = scopedCtx.get?.('uiConversation') as ClientUiConversationService | undefined;
              if (lateConv === undefined || typeof lateConv.events?.register !== 'function') return;
              const cleanup = registerPromotedNode(scopedCtx, lateConv);
              if (typeof scopedCtx.effect === 'function') {
                scopedCtx.effect(() => cleanup, 'dsh-renderer: artifact-node');
              }
            }) as { dispose?: () => void } | undefined;
            return () => {
              fiber?.dispose?.();
            };
          },
          'dsh-renderer: artifact-node-inject',
        );
      }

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

    // 7. Register durable `ctx.resources` provider for `dsh-resource://dsh-renderer/**`.
    const registerResourcesProvider = (targetCtx: ClientContext, resources: ClientResourcesService): (() => void) => {
      if (typeof resources.register !== 'function') return () => {};
      const provider = createArtifactResourceProvider({
        artifacts,
        maxContentBytes: config.maxContentBytes,
        getRemoteSession: () => {
          const remote = (targetCtx.get?.('remote') ?? ctx.get?.('remote')) as ClientRemoteService | undefined;
          return remote?.session;
        },
      });
      return resources.register(provider);
    };

    const resources = ctx.get?.('resources') as ClientResourcesService | undefined;
    if (resources !== undefined && typeof resources.register === 'function') {
      runOwnedEffect(ctx, () => registerResourcesProvider(ctx, resources), 'dsh-renderer: resources');
    } else if (typeof ctx.inject === 'function') {
      runOwnedEffect(
        ctx,
        () => {
          const fiber = ctx.inject?.(['resources'], (scopedCtx) => {
            const lateResources = scopedCtx.get?.('resources') as ClientResourcesService | undefined;
            if (lateResources === undefined || typeof lateResources.register !== 'function') return;
            const cleanup = registerResourcesProvider(scopedCtx, lateResources);
            if (typeof scopedCtx.effect === 'function') {
              scopedCtx.effect(() => cleanup, 'dsh-renderer: resources');
            }
          }) as { dispose?: () => void } | undefined;
          return () => {
            fiber?.dispose?.();
          };
        },
        'dsh-renderer: resources-inject',
      );
    }

    // 8. Register right-Sidebar Artifact workbench + fullscreen modal fallback.
    runOwnedEffect(ctx, () => registerWorkbench(ctx, env), 'dsh-renderer: workbench');

    // 9. Register non-destructive `turnTail` fallback for raw HTML/SVG and data:image/* prose.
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
