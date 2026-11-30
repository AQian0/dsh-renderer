/**
 * dsh-renderer Host entry (`renderer` bundle row).
 *
 * @module dsh-renderer
 */

import type { Context } from '@deepseek-ai/cordis';
import { Config, resolveConfig, type RendererPluginConfig } from './config.ts';

/** Cordis plugin name. */
export const name = 'renderer';

/** Host services required before {@link apply} runs. */
export const inject = [] as const;

export { Config, resolveConfig };
export type { RendererPluginConfig };

/**
 * Activate the Host side of `@aqian0/dsh-renderer`.
 *
 * @param _ctx - live Cordis context.
 * @param config - partial plugin configuration.
 */
export function apply(_ctx: Context, config: Partial<RendererPluginConfig> = {}): void {
  resolveConfig(config);
}
