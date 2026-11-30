/**
 * Host theme token reader and `theme/change` subscription bridge for sandbox iframes.
 *
 * DSH defines `--dsw-alias-*` tokens on `body` and toggles dark mode through
 * `body[data-ds-dark-theme]`. We sample `document.body` (falling back to
 * `document.documentElement`) and watch both `theme/change` and body attributes
 * so sandboxed iframes always stay synchronized with DSH's exact palette.
 *
 * @module dsh-renderer/client/theme
 */

import type { SandboxThemeTokens } from '../shared/sanitize.ts';
import type { ClientContext, ClientThemeBridge, ClientThemeService } from './types.ts';

/** Read resolved light/dark scheme and `--dsw-alias-*` colors from the live DOM/theme service. */
function sampleHostTheme(ctx: ClientContext): SandboxThemeTokens {
  let scheme: 'light' | 'dark' = 'light';
  try {
    const themeService = ctx.get?.('theme') as ClientThemeService | undefined;
    const snap = themeService?.getTheme?.();
    const resolved = snap?.resolved ?? snap?.mode ?? snap?.id;
    if (typeof resolved === 'string' && resolved.toLowerCase().includes('dark')) {
      scheme = 'dark';
    } else if (typeof document !== 'undefined' && document.body?.hasAttribute('data-ds-dark-theme')) {
      scheme = 'dark';
    } else if (
      typeof document !== 'undefined' &&
      (document.documentElement.dataset['theme']?.toLowerCase().includes('dark') ||
        document.documentElement.classList.contains('dark'))
    ) {
      scheme = 'dark';
    } else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        scheme = 'dark';
      }
    }
  } catch {
    // Fall back to light palette when theme service is unavailable.
  }

  const readVar = (name: string, fallback: string): string => {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
    try {
      const target = document.body ?? document.documentElement;
      const value = getComputedStyle(target).getPropertyValue(name).trim();
      if (value.length > 0) return value;
      const rootValue = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return rootValue.length > 0 ? rootValue : fallback;
    } catch {
      return fallback;
    }
  };

  return {
    scheme,
    bg: readVar('--dsw-alias-bg-base', scheme === 'dark' ? '#151517' : '#ffffff'),
    fg: readVar('--dsw-alias-label-primary', scheme === 'dark' ? '#f9fafb' : '#0f1115'),
    border: readVar('--dsw-alias-border-l2', scheme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'),
    accent: readVar('--dsw-alias-state-business-primary', scheme === 'dark' ? '#7aaaff' : '#4176e6'),
  };
}

/**
 * Create a live {@link ClientThemeBridge} tied to the plugin's Cordis lifecycle.
 *
 * Returns both the bridge and a `dispose` callback to register inside `ctx.effect`.
 */
export function createThemeBridge(ctx: ClientContext): {
  readonly bridge: ClientThemeBridge;
  readonly dispose: () => void;
} {
  let current = sampleHostTheme(ctx);
  const listeners = new Set<() => void>();

  const refresh = (): void => {
    const next = sampleHostTheme(ctx);
    if (
      next.scheme === current.scheme &&
      next.bg === current.bg &&
      next.fg === current.fg &&
      next.border === current.border &&
      next.accent === current.accent
    ) {
      return;
    }
    current = next;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // Isolate subscriber errors.
      }
    }
  };

  const offTheme = ctx.on?.('theme/change', () => {
    // Wait a microtask so CSS variables on body settle before sampling.
    queueMicrotask(refresh);
  });

  let observer: MutationObserver | null = null;
  if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.body !== null) {
    try {
      observer = new MutationObserver(() => refresh());
      observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'class'] });
    } catch {
      observer = null;
    }
  }

  return {
    bridge: {
      getSnapshot: () => current,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    dispose: () => {
      offTheme?.();
      observer?.disconnect();
      listeners.clear();
    },
  };
}
