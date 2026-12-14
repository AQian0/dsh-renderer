/**
 * Unit tests for the client Host theme bridge (`ThemeSnapshot.active.colorScheme`
 * contract, `theme/change` subscriptions, DOM/media fallback, and disposal).
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { createThemeBridge } from '../src/client/theme.ts';
import type { ClientContext, ClientThemeSnapshot } from '../src/client/types.ts';

function withMockedWindowMatchMedia(matchesDark: boolean, body: () => void): void {
  const g = globalThis as unknown as Record<string, unknown>;
  const hadWindow = Object.hasOwn(g, 'window');
  const previousWindow = g['window'];
  g['window'] = {
    matchMedia: (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)' && matchesDark,
    }),
  };
  try {
    body();
  } finally {
    if (hadWindow) {
      g['window'] = previousWindow;
    } else {
      delete g['window'];
    }
  }
}

test('createThemeBridge reads authoritative active.colorScheme from ThemeSnapshot', () => {
  const ctx: ClientContext = {
    get: (name: string) =>
      name === 'theme'
        ? {
            getTheme: (): ClientThemeSnapshot => ({
              preference: 'system',
              active: { id: 'custom-midnight', colorScheme: 'dark' },
            }),
          }
        : undefined,
  };

  const handle = createThemeBridge(ctx);
  assert.equal(handle.bridge.getSnapshot().scheme, 'dark');
  handle.dispose();
});

test('createThemeBridge honors light active.colorScheme even when OS prefers dark', () => {
  withMockedWindowMatchMedia(true, () => {
    const ctx: ClientContext = {
      get: (name: string) =>
        name === 'theme'
          ? {
              getTheme: (): ClientThemeSnapshot => ({
                preference: 'light',
                active: { id: 'light', colorScheme: 'light' },
              }),
            }
          : undefined,
    };

    const handle = createThemeBridge(ctx);
    assert.equal(handle.bridge.getSnapshot().scheme, 'light');
    handle.dispose();
  });
});

test('createThemeBridge updates subscribers on theme/change and stops after dispose', async () => {
  let currentSnap: ClientThemeSnapshot = {
    preference: 'light',
    active: { id: 'light', colorScheme: 'light' },
  };
  const listeners = new Set<(...args: unknown[]) => void>();
  const ctx: ClientContext = {
    get: (name: string) => (name === 'theme' ? { getTheme: () => currentSnap } : undefined),
    on: (event: string, listener: (...args: unknown[]) => void) => {
      if (event === 'theme/change') listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  const handle = createThemeBridge(ctx);
  assert.equal(handle.bridge.getSnapshot().scheme, 'light');

  const observed: string[] = [];
  const unsubscribe = handle.bridge.subscribe(() => {
    observed.push(handle.bridge.getSnapshot().scheme);
  });

  currentSnap = { preference: 'dark', active: { id: 'dark', colorScheme: 'dark' } };
  for (const listener of listeners) {
    listener(currentSnap);
  }
  await Promise.resolve();
  assert.deepEqual(observed, ['dark']);
  assert.equal(handle.bridge.getSnapshot().scheme, 'dark');

  // Queued update cancelled once disposed.
  const nextLight: ClientThemeSnapshot = { preference: 'light', active: { id: 'light', colorScheme: 'light' } };
  currentSnap = nextLight;
  for (const listener of listeners) {
    listener(nextLight);
  }
  handle.dispose();
  await Promise.resolve();
  assert.deepEqual(observed, ['dark']);
  assert.equal(listeners.size, 0);
  unsubscribe();
});

test('createThemeBridge falls back to matchMedia when theme service is unavailable', () => {
  withMockedWindowMatchMedia(true, () => {
    const handle = createThemeBridge({});
    assert.equal(handle.bridge.getSnapshot().scheme, 'dark');
    handle.dispose();
  });

  withMockedWindowMatchMedia(false, () => {
    const handle = createThemeBridge({});
    assert.equal(handle.bridge.getSnapshot().scheme, 'light');
    handle.dispose();
  });
});
