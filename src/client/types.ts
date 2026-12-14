/**
 * Structural browser runtime types for `@aqian0/dsh-renderer/client`.
 *
 * Keeps the client bundle free of `@types/react` and internal DSH UI package
 * imports while maintaining strict TypeScript checking.
 *
 * @module dsh-renderer/client/types
 */

import type { RendererPluginConfig } from '../shared/config-defaults.ts';
import type {
  ArtifactKind,
  ArtifactRecord,
  ArtifactSessionAddress,
  ArtifactStore,
  SandboxLruPool,
} from '../shared/sandbox-core.ts';
import type { SandboxThemeTokens } from '../shared/sanitize.ts';
import type { LocaleKey } from './locales.ts';

/** Minimal structural subset of React 19 provided by DSH's browser module table. */
export interface ReactRuntime {
  readonly Fragment: unknown;
  createElement(type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): unknown;
  useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
  useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T;
  useRef<T>(initial: T): { current: T };
  useSyncExternalStore?<T>(subscribe: (onStoreChange: () => void) => () => void, getSnapshot: () => T): T;
}

/** Structural subset of the browser Cordis `slots` service. */
export interface ClientSlotsService {
  inject(name: string, callback: () => unknown): () => void;
  register(definition: Record<string, unknown>, component: unknown): () => void;
}

/** Structural subset of the browser Cordis `locale` service. */
export interface ClientLocaleService {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void;
  bind(namespace: string): (key: string, params?: Record<string, unknown>) => string;
}

/** Structural subset of DSH's `ThemeSnapshot` published by `@deepseek-ai/dsh-client-ui-theme`. */
export interface ClientThemeSnapshot {
  readonly preference?: string;
  readonly active?: {
    readonly id?: string;
    readonly colorScheme?: 'light' | 'dark';
  };
}

/** Structural subset of the browser Cordis `theme` service. */
export interface ClientThemeService {
  getTheme?(): ClientThemeSnapshot | undefined;
}

/** Minimal observable snapshot interface shared across DSH client services. */
export interface ClientObservable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

/** Structural subset of the optional right-Sidebar navigation service (`ctx.get('sidebarRight')`). */
export interface ClientSidebarRightService {
  openResource(address: string, options?: Record<string, unknown>): void;
  readonly mounted?: ClientObservable<string | undefined>;
}

/** Structural subset of the optional right-Sidebar tab registry (`ctx.get('sidebarRightTabs')`). */
export interface ClientSidebarRightTabsService {
  register(definition: {
    readonly id: string;
    readonly kind: string;
    readonly patterns?: readonly string[];
    readonly priority?: 'extension' | 'builtin' | 'fallback';
    readonly canOpen?: (address: string) => boolean;
    readonly title: (address: string) => string;
    readonly keepMounted?: boolean;
  }): () => void;
}

/** Structural subset of DSH's `ctx.uiConversation` service (`@deepseek-ai/dsh-client-ui-conversation`). */
export interface ClientUiConversationService {
  readonly events?: {
    register(definition: Record<string, unknown>): () => void;
  };
}

/** Structural subset of DSH's `ctx.sessions` service (`@deepseek-ai/dsh-client-ui-session`). */
export interface ClientSessionsService {
  subagentAddress?(sessionId: string):
    | {
        readonly parentSessionId: string;
        readonly childSessionId: string;
        readonly mode: 'one-shot' | 'continuable' | 'unknown';
      }
    | undefined;
}

/** Structural subset of DSH's `ctx.remote.session` read API for durable history recovery. */
export interface ClientSessionHistoryRemote {
  events(
    input: { readonly address: ArtifactSessionAddress },
    signal?: AbortSignal,
  ): Promise<
    | {
        readonly ok: true;
        readonly value: {
          readonly cursor: number;
          readonly hasMore: boolean;
          readonly records: readonly {
            readonly event: { readonly type: string; readonly seq: number; readonly data: unknown };
          }[];
        };
      }
    | { readonly ok: false; readonly error: { readonly code?: string; readonly message?: string } }
  >;
  page(
    input: { readonly address: ArtifactSessionAddress; readonly throughSeq: number; readonly beforeSeq: number },
    signal?: AbortSignal,
  ): Promise<
    | {
        readonly ok: true;
        readonly value: {
          readonly hasMore: boolean;
          readonly records: readonly {
            readonly event: { readonly type: string; readonly seq: number; readonly data: unknown };
          }[];
        };
      }
    | { readonly ok: false; readonly error: { readonly code?: string; readonly message?: string } }
  >;
}

/** Structural subset of DSH's `ctx.remote` namespace container. */
export interface ClientRemoteService {
  readonly session?: ClientSessionHistoryRemote;
}

/** Frame yielded by a `ctx.resources` provider stream. */
export type ClientResourceFrame<T = unknown> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

/** Structural subset of DSH's `ctx.resources` service (`@deepseek-ai/dsh-client-resources`). */
export interface ClientResourcesService {
  register(provider: {
    readonly protocol: string;
    open(
      address: string,
      context: { readonly signal: AbortSignal },
    ): AsyncIterable<ClientResourceFrame<ArtifactRecord>>;
  }): () => void;
}

/** Snapshot returned by DSH's root-injected `useResource(address)` hook. */
export interface ClientResourceSnapshot<T = unknown> {
  readonly status: 'none' | 'loading' | 'live' | 'failed';
  readonly value?: T | undefined;
  readonly failure?: { readonly code?: string; readonly message?: string } | undefined;
}

/** Structural view of the browser Cordis plugin context. */
export interface ClientContext {
  readonly slots?: ClientSlotsService;
  readonly locale?: ClientLocaleService;
  get?(name: string): unknown;
  inject?(deps: readonly string[], callback: (ctx: ClientContext) => void): unknown;
  on?(event: string, listener: (...args: unknown[]) => void): () => void;
  effect?(body: () => unknown, label?: string): () => void;
}

/** Owner + standard props passed to `conversation.chat.markdown.fence` HOC layers. */
export interface FenceSlotProps {
  readonly lang: string;
  readonly code: string;
  readonly streaming: boolean;
  readonly meta?: string | undefined;
  readonly children?: unknown;
  readonly sessionId?: string | undefined;
}

/** Owner + standard props passed to `conversation.chat.turnTail` list entries. */
export interface TurnTailSlotProps {
  readonly turn?: { readonly turn?: number; readonly status?: string };
  readonly seq?: number;
  readonly sessionId?: string | undefined;
  readonly useChat?: <T>(selector: (snapshot: ChatSnapshotLike) => T) => T;
}

/** Minimal Chat snapshot slice read by the `turnTail` media fallback. */
export interface ChatSnapshotLike {
  readonly locations?: {
    getTurn?(turn: number): readonly string[];
  };
  readonly nodes?: {
    get?(key: string): ChatNodeLike | undefined;
  };
}

/** Minimal Chat node shape inspected for settled Assistant text blocks. */
export interface ChatNodeLike {
  readonly kind?: string;
  readonly data?: {
    readonly status?: string;
    readonly blocks?: readonly { readonly kind?: string; readonly text?: string }[];
  };
}

/** Structural subset of DSH's `PartialArguments` lazy reader shared across tool phases. */
export interface PartialArgumentsLike {
  has?(key: string): boolean;
  complete?(key: string): boolean;
  text?(key: string): string | undefined;
  stringLength?(key: string, options?: { readonly step?: number; readonly offset?: number }): number | undefined;
}

/** Structural subset of `tool.call.toolview` owner + standard props across preparing/start/result. */
export interface ToolCallSlotProps {
  readonly phase: 'preparing' | 'start' | 'result';
  readonly callId: string;
  readonly toolName: string;
  readonly sessionId?: string | undefined;
  readonly block: {
    readonly callId?: string;
    readonly kind?: string;
    readonly name?: string;
    readonly args?: PartialArgumentsLike;
    readonly argsRaw?: string;
    readonly call?: { readonly name?: string; readonly argsRaw?: string } | null;
    readonly content?: readonly { readonly type?: string; readonly text?: string }[];
    readonly isError?: boolean;
    readonly error?: { readonly name?: string; readonly code?: string; readonly reason?: string };
  };
}

/** Props passed to `sidebar.right.pane.tab` and `sidebar.right.pane.tab.title` keyed entries. */
export interface SidebarRightTabProps {
  readonly useTabInfo?: () => {
    readonly tab?: {
      readonly id?: string;
      readonly title?: string;
      readonly contentId?: string;
      readonly visible?: boolean;
      readonly navigation?: {
        readonly address?: string;
      };
    };
  };
  readonly useResource?: <T = ArtifactRecord>(address: string) => ClientResourceSnapshot<T>;
}

/** Theme observer facade shared across all Client components. */
export interface ClientThemeBridge {
  getSnapshot(): SandboxThemeTokens;
  subscribe(listener: () => void): () => void;
}

/** Shared client runtime environment passed into component factories. */
export interface ClientEnv {
  readonly React: ReactRuntime;
  readonly config: RendererPluginConfig;
  readonly t: (key: LocaleKey, params?: Record<string, string | number>) => string;
  readonly theme: ClientThemeBridge;
  readonly sandboxPool: SandboxLruPool;
  readonly artifacts: ArtifactStore;
  readonly openArtifact: (input: {
    readonly id?: string | undefined;
    readonly address?: string | undefined;
    readonly kind: ArtifactKind;
    readonly lang?: string | undefined;
    readonly title: string;
    readonly code: string;
    readonly sessionId?: string | undefined;
    readonly destination?: 'sidebar' | 'float' | 'modal';
  }) => void;
  /** Build a durable `dsh-resource://dsh-renderer/call/...` address for one `render_artifact` invocation. */
  readonly resolveCallAddress?: (sessionId: string | undefined, callId: string) => string | undefined;
  /** Return whether `sessionId` currently owns the on-screen right Sidebar. */
  readonly isSessionOnScreen?: (sessionId: string | undefined) => boolean;
  /** Subscribe to on-screen Session changes (drives deferred live auto-open). */
  readonly subscribeSessionOnScreen?: (listener: () => void) => () => void;
  /** Return whether the standalone `dsh-renderer:artifact` Chat node definition is active. */
  readonly isArtifactNodePromoted?: () => boolean;
}
