/**
 * Plugin configuration schema and normalization helpers.
 *
 * @module dsh-renderer/config
 */

import z from '@deepseek-ai/schemastery';
import {
  DEFAULT_RENDERER_CONFIG,
  RENDERER_CONFIG_GLOBAL,
  SUPPORTED_FENCE_LANGUAGES,
  normalizeClientConfig,
  type DefaultViewMode,
  type FenceLanguage,
  type RendererPluginConfig,
} from './shared/config-defaults.ts';

export { DEFAULT_RENDERER_CONFIG, RENDERER_CONFIG_GLOBAL, SUPPORTED_FENCE_LANGUAGES, normalizeClientConfig };
export type { DefaultViewMode, FenceLanguage, RendererPluginConfig };

const FenceLanguageSchema = z.union([z.const('html'), z.const('svg')]);

/** Configuration schema of the `renderer` bundle entry. */
export const Config = z.object({
  enableFencePreview: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.enableFencePreview)
    .description('Enable visual preview layers for supported Markdown code fences.'),
  fenceLanguages: z
    .array(FenceLanguageSchema)
    .default([...DEFAULT_RENDERER_CONFIG.fenceLanguages])
    .description('Markdown fence languages enhanced with inline visual previews.'),
  defaultView: z
    .union([z.const('preview'), z.const('code')])
    .default(DEFAULT_RENDERER_CONFIG.defaultView)
    .description('Initial view shown once a visual code fence finishes streaming.'),
  allowExternalResources: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.allowExternalResources)
    .description('Allow HTML previews to load external HTTPS scripts, styles, fonts, and images.'),
  enableWorkbench: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.enableWorkbench)
    .description('Allow opening previews in the right Sidebar workbench (or fullscreen modal fallback).'),
  complexContentToSidebar: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.complexContentToSidebar)
    .description(
      'Collapse overly complex HTML, SVG, or code/document fences into a Document Expand Card in Chat that opens in the right Sidebar.',
    ),
  enableArtifactTool: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.enableArtifactTool)
    .description(
      'Register the render_artifact tool and prompt guidance so models emit visual/interactive documents directly as cards.',
    ),
  enableArtifactSkill: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.enableArtifactSkill)
    .description(
      'Register the bundled visual-artifact skill in DSH so models load diagram/UI craft guidance on demand and users can invoke /visual-artifact.',
    ),
  autoOpenArtifact: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.autoOpenArtifact)
    .description(
      'Automatically open newly completed live render_artifact results in the right Sidebar (historical replays remain click-to-open).',
    ),
  enableTurnMediaFallback: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.enableTurnMediaFallback)
    .description('Render inline data:image/* URIs and raw <img>/<svg> prose fragments in the turn footer.'),
  bridgeToolDataImages: z
    .boolean()
    .default(DEFAULT_RENDERER_CONFIG.bridgeToolDataImages)
    .description('Convert data:image/* payloads in Host tool results into durable DSH image attachments.'),
  maxContentBytes: z
    .natural()
    .min(1024)
    .max(16_777_216)
    .default(DEFAULT_RENDERER_CONFIG.maxContentBytes)
    .description('Maximum UTF-8 byte length accepted for one previewed HTML/SVG snippet.'),
  inlineMaxHeight: z
    .natural()
    .min(120)
    .max(2400)
    .default(DEFAULT_RENDERER_CONFIG.inlineMaxHeight)
    .description('Maximum height in CSS pixels for inline Chat previews.'),
  maxActiveSandboxes: z
    .natural()
    .min(1)
    .max(32)
    .default(DEFAULT_RENDERER_CONFIG.maxActiveSandboxes)
    .description('Maximum number of concurrently active HTML iframe sandboxes before LRU sleep.'),
});

/**
 * Validate and normalize partial plugin configuration through {@link Config}.
 *
 * Deduplicates `fenceLanguages` while preserving declared order so downstream
 * slot registrations never attempt duplicate keys.
 *
 * @param config - raw configuration object from Cordis.
 */
export function resolveConfig(config: Partial<RendererPluginConfig> = {}): RendererPluginConfig {
  const { fenceLanguages: rawLanguages, ...rest } = config;
  const parsed = Config(
    rawLanguages === undefined ? rest : { ...rest, fenceLanguages: [...rawLanguages] },
  ) as RendererPluginConfig;
  const uniqueLanguages: FenceLanguage[] = [];
  for (const lang of parsed.fenceLanguages) {
    if (!uniqueLanguages.includes(lang)) {
      uniqueLanguages.push(lang);
    }
  }
  return {
    ...parsed,
    fenceLanguages: uniqueLanguages,
  };
}
