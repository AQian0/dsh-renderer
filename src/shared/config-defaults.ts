/**
 * Zero-dependency configuration types, defaults, and browser-safe normalizer.
 *
 * Kept separate from `src/config.ts` (which imports `@deepseek-ai/schemastery`)
 * so the browser Client bundle stays 100% dependency-free.
 *
 * @module dsh-renderer/shared/config-defaults
 */

/** Supported Markdown fence languages rendered by Phase 1 of `@aqian0/dsh-renderer`. */
export const SUPPORTED_FENCE_LANGUAGES = ['html', 'svg'] as const;

/** Lowercased fence language key supported by the built-in fence renderers. */
export type FenceLanguage = (typeof SUPPORTED_FENCE_LANGUAGES)[number];

/** Initial presentation mode for a settled visual code fence. */
export type DefaultViewMode = 'preview' | 'code';

/** Global property name written by the Host `webserver/index-inject` hook and read by the Client. */
export const RENDERER_CONFIG_GLOBAL = '__DSH_RENDERER_CONFIG__';

/** Normalized plugin configuration shared by the Host and Client halves. */
export interface RendererPluginConfig {
  /** Enable Markdown fence visualization layers in the Chat flow. */
  readonly enableFencePreview: boolean;
  /** Lowercased fence languages handled by the renderer. */
  readonly fenceLanguages: readonly FenceLanguage[];
  /** Initial tab shown for a settled visual fence (`preview` or `code`). */
  readonly defaultView: DefaultViewMode;
  /** Whether HTML sandboxes may fetch external HTTPS resources. */
  readonly allowExternalResources: boolean;
  /** Enable opening visual artifacts in the right Sidebar workbench (falls back to a modal). */
  readonly enableWorkbench: boolean;
  /** Collapse overly complex HTML, SVG, or code/document fences into a DSH Document Expand Card that opens in the right Sidebar. */
  readonly complexContentToSidebar: boolean;
  /** Register the `render_artifact` Host tool and prompt guidance so models emit standalone documents directly as streaming cards. */
  readonly enableArtifactTool: boolean;
  /** Register the bundled `visual-artifact` DSH skill so agents load visual craft guidance on demand and users can invoke `/visual-artifact`. */
  readonly enableArtifactSkill: boolean;
  /** Automatically open newly completed live `render_artifact` results in the right Sidebar (historical replays stay click-to-open). */
  readonly autoOpenArtifact: boolean;
  /** Enable the non-destructive `turnTail` fallback for raw HTML/SVG and `data:image/*` prose media. */
  readonly enableTurnMediaFallback: boolean;
  /** Convert `data:image/*` strings in tool results into durable DSH image attachments on the Host. */
  readonly bridgeToolDataImages: boolean;
  /** Maximum UTF-8 byte size accepted per visual fence or extracted media item. */
  readonly maxContentBytes: number;
  /** Maximum inline preview height in CSS pixels before scrolling or expanding. */
  readonly inlineMaxHeight: number;
  /** Maximum number of concurrently mounted interactive iframe sandboxes (LRU eviction). */
  readonly maxActiveSandboxes: number;
}

/** Baseline defaults used when configuration fields or Host injections are absent. */
export const DEFAULT_RENDERER_CONFIG: RendererPluginConfig = Object.freeze({
  enableFencePreview: true,
  fenceLanguages: Object.freeze([...SUPPORTED_FENCE_LANGUAGES]),
  defaultView: 'preview',
  allowExternalResources: false,
  enableWorkbench: true,
  complexContentToSidebar: true,
  enableArtifactTool: true,
  enableArtifactSkill: true,
  autoOpenArtifact: true,
  enableTurnMediaFallback: true,
  bridgeToolDataImages: false,
  maxContentBytes: 524_288,
  inlineMaxHeight: 480,
  maxActiveSandboxes: 6,
});

/**
 * Safely coerce an untrusted global config payload (e.g. `globalThis.__DSH_RENDERER_CONFIG__`)
 * into a complete {@link RendererPluginConfig} without requiring Schemastery in the browser bundle.
 *
 * @param raw - untrusted value read from the browser global object.
 */
export function normalizeClientConfig(raw: unknown): RendererPluginConfig {
  if (raw === null || typeof raw !== 'object') {
    return DEFAULT_RENDERER_CONFIG;
  }
  const input = raw as Record<string, unknown>;
  const supported = new Set<string>(SUPPORTED_FENCE_LANGUAGES);

  let fenceLanguages: FenceLanguage[] = [...DEFAULT_RENDERER_CONFIG.fenceLanguages];
  if (Array.isArray(input['fenceLanguages'])) {
    const filtered: FenceLanguage[] = [];
    for (const item of input['fenceLanguages']) {
      if (typeof item === 'string' && supported.has(item) && !filtered.includes(item as FenceLanguage)) {
        filtered.push(item as FenceLanguage);
      }
    }
    fenceLanguages = filtered;
  }

  const defaultView: DefaultViewMode = input['defaultView'] === 'code' ? 'code' : 'preview';

  const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isInteger(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  };

  return {
    enableFencePreview:
      typeof input['enableFencePreview'] === 'boolean'
        ? input['enableFencePreview']
        : DEFAULT_RENDERER_CONFIG.enableFencePreview,
    fenceLanguages,
    defaultView,
    allowExternalResources:
      typeof input['allowExternalResources'] === 'boolean'
        ? input['allowExternalResources']
        : DEFAULT_RENDERER_CONFIG.allowExternalResources,
    enableWorkbench:
      typeof input['enableWorkbench'] === 'boolean'
        ? input['enableWorkbench']
        : DEFAULT_RENDERER_CONFIG.enableWorkbench,
    complexContentToSidebar:
      typeof input['complexContentToSidebar'] === 'boolean'
        ? input['complexContentToSidebar']
        : DEFAULT_RENDERER_CONFIG.complexContentToSidebar,
    enableArtifactTool:
      typeof input['enableArtifactTool'] === 'boolean'
        ? input['enableArtifactTool']
        : DEFAULT_RENDERER_CONFIG.enableArtifactTool,
    enableArtifactSkill:
      typeof input['enableArtifactSkill'] === 'boolean'
        ? input['enableArtifactSkill']
        : DEFAULT_RENDERER_CONFIG.enableArtifactSkill,
    autoOpenArtifact:
      typeof input['autoOpenArtifact'] === 'boolean'
        ? input['autoOpenArtifact']
        : DEFAULT_RENDERER_CONFIG.autoOpenArtifact,
    enableTurnMediaFallback:
      typeof input['enableTurnMediaFallback'] === 'boolean'
        ? input['enableTurnMediaFallback']
        : DEFAULT_RENDERER_CONFIG.enableTurnMediaFallback,
    bridgeToolDataImages:
      typeof input['bridgeToolDataImages'] === 'boolean'
        ? input['bridgeToolDataImages']
        : DEFAULT_RENDERER_CONFIG.bridgeToolDataImages,
    maxContentBytes: clampInt(input['maxContentBytes'], 1024, 16_777_216, DEFAULT_RENDERER_CONFIG.maxContentBytes),
    inlineMaxHeight: clampInt(input['inlineMaxHeight'], 120, 2400, DEFAULT_RENDERER_CONFIG.inlineMaxHeight),
    maxActiveSandboxes: clampInt(input['maxActiveSandboxes'], 1, 32, DEFAULT_RENDERER_CONFIG.maxActiveSandboxes),
  };
}
