/**
 * Plugin configuration schema and normalization helpers.
 *
 * @module dsh-renderer/config
 */

import z from '@deepseek-ai/schemastery';

/** Configuration schema of the `renderer` bundle entry. */
export const Config = z.object({});

/** Normalized plugin configuration accepted by the Host entry. */
export type RendererPluginConfig = Record<string, never>;

/**
 * Validate and normalize partial plugin configuration through {@link Config}.
 *
 * @param config - raw configuration object from Cordis.
 */
export function resolveConfig(config: Partial<RendererPluginConfig> = {}): RendererPluginConfig {
  return Config(config) as RendererPluginConfig;
}
