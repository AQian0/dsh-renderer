/**
 * dsh-renderer — browser half (classic script, no module syntax).
 *
 * DSH serves third-party client plugins as classic scripts that register a lazy
 * CommonJS factory through `window.__ModuleLoader__.load({ id, factory })`. The id
 * must match this package's manifest name. Keeping everything inside one IIFE
 * prevents top-level binding collisions when the host re-executes the bundle at a
 * new revision (HMR or plugin upgrade) and avoids leaking globals onto `window`.
 *
 * @module dsh-renderer/client
 */

(() => {
  /** Module id the host resolves this client bundle under (must equal package name). */
  const CLIENT_BUNDLE_ID = '@aqian0/dsh-renderer';
  /** Client locale namespace registered with `ctx.locale`. */
  const LOCALE_NAMESPACE = 'dshRenderer';

  /** The host's module factory signature. */
  type RequireFn = (id: string) => unknown;

  /** Structural view of the client plugin context. */
  interface ClientContext {
    readonly slots?: {
      inject?(name: string, callback: () => unknown): unknown;
      register?(definition: Record<string, unknown>, component: unknown): unknown;
    };
    readonly locale?: {
      register?(namespace: string, dictionaries: Record<string, Record<string, string>>): unknown;
      bind?(namespace: string): (key: string) => string;
    };
    effect?(body: () => unknown, label?: string): unknown;
  }

  /**
   * Baseline translation dictionaries registered with the client locale service.
   *
   * Both `zh` and `en` must carry the exact same keys (`test/build.test.ts` enforces this).
   */
  const DICTIONARIES: Record<string, Record<string, string>> = {
    zh: {
      title: '自定义渲染器',
    },
    en: {
      title: 'Custom renderer',
    },
  };

  /** Cordis client services this bundle waits for before `apply` runs. */
  const inject = ['slots', 'locale'] as const;

  function apply(ctx: ClientContext): void {
    try {
      ctx.locale?.register?.(LOCALE_NAMESPACE, DICTIONARIES);
    } catch {
      // Locale registration failures stay contained inside this bundle.
    }
  }

  interface LoaderGlobal {
    __ModuleLoader__?: {
      load(module: { id: string; factory: (require: RequireFn) => unknown }): void;
    };
  }

  const loader = (globalThis as unknown as LoaderGlobal).__ModuleLoader__;
  loader?.load({
    id: CLIENT_BUNDLE_ID,
    factory: () => ({
      inject,
      apply,
    }),
  });
})();
