/**
 * Pure runtime state primitives shared by the sandbox iframe host and Artifact workbench:
 * - LRU pool capping concurrently active interactive sandboxes
 * - Strict `postMessage` frame parser with token verification and height clamping
 * - Session-aware in-memory Artifact store with subscription support
 *
 * @module dsh-renderer/shared/sandbox-core
 */

/** Parsed, validated message emitted by a sandboxed interactive iframe. */
export type ParsedSandboxMessage =
  | { readonly type: 'resize'; readonly height: number }
  | { readonly type: 'error'; readonly message: string };

/**
 * Validate and parse a `MessageEvent.data` payload from a sandboxed iframe.
 *
 * Rejects anything whose `token` does not match the instance's secret token or
 * whose `type` is outside the explicit two-event allowlist (`resize` / `error`).
 */
export function parseSandboxMessage(
  data: unknown,
  expectedToken: string,
  minHeight: number,
  maxHeight: number,
): ParsedSandboxMessage | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (record['token'] !== expectedToken) return null;

  if (record['type'] === 'dsh-renderer:resize') {
    const rawHeight = record['height'];
    if (typeof rawHeight !== 'number' || !Number.isFinite(rawHeight) || rawHeight <= 0) {
      return null;
    }
    const clamped = Math.min(maxHeight, Math.max(minHeight, Math.ceil(rawHeight)));
    return { type: 'resize', height: clamped };
  }

  if (record['type'] === 'dsh-renderer:error') {
    const rawMessage = record['message'];
    if (typeof rawMessage !== 'string') return null;
    const trimmed = rawMessage.trim().slice(0, 500);
    return trimmed.length > 0 ? { type: 'error', message: trimmed } : null;
  }

  return null;
}

/**
 * LRU pool that bounds the number of simultaneously live interactive iframe sandboxes.
 *
 * Activating a new sandbox past `capacity` puts the least-recently-used sandbox
 * to sleep via its registered `onSleep` callback so memory and Blob URLs stay bounded
 * across long conversations.
 */
export class SandboxLruPool {
  private readonly capacity: number;
  private readonly active = new Map<string, () => void>();

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity));
  }

  /** Mark `id` active (or refresh its recency) and evict the oldest entry when full. */
  activate(id: string, onSleep: () => void): void {
    if (this.active.has(id)) {
      this.active.delete(id);
      this.active.set(id, onSleep);
      return;
    }
    while (this.active.size >= this.capacity) {
      const oldestKey = this.active.keys().next().value;
      if (oldestKey === undefined) break;
      const sleep = this.active.get(oldestKey);
      this.active.delete(oldestKey);
      try {
        sleep?.();
      } catch {
        // One misbehaving callback must never stall eviction of other sandboxes.
      }
    }
    this.active.set(id, onSleep);
  }

  /** Refresh recency of an already active sandbox without changing its callback. */
  touch(id: string): void {
    const existing = this.active.get(id);
    if (existing === undefined) return;
    this.active.delete(id);
    this.active.set(id, existing);
  }

  /** Remove `id` from the pool without invoking its sleep callback (e.g. normal unmount). */
  release(id: string): void {
    this.active.delete(id);
  }

  /** Put every active sandbox to sleep and clear the pool (e.g. plugin teardown). */
  sleepAll(): void {
    const callbacks = [...this.active.values()];
    this.active.clear();
    for (const sleep of callbacks) {
      try {
        sleep();
      } catch {
        // Keep tearing down remaining sandboxes even if one throws.
      }
    }
  }

  /** Whether `id` is currently active in the pool. */
  isActive(id: string): boolean {
    return this.active.has(id);
  }

  /** Current number of active sandboxes. */
  size(): number {
    return this.active.size;
  }
}

/** Presentation kind of an artifact opened inside the right Sidebar workbench or fullscreen modal. */
export type ArtifactKind = 'html' | 'svg' | 'code';

/** Stored artifact payload opened inside the right Sidebar workbench or fullscreen modal. */
export interface ArtifactRecord {
  readonly id: string;
  readonly address: string;
  readonly kind: ArtifactKind;
  readonly lang?: string | undefined;
  readonly title: string;
  readonly code: string;
  readonly sessionId?: string | undefined;
}

/** Resource protocol name owned by `@aqian0/dsh-renderer` (`dsh-resource://dsh-renderer/...`). */
export const ARTIFACT_RESOURCE_PROTOCOL = 'dsh-renderer';

/** Resource URI prefix used for in-memory / fence-backed right-Sidebar artifact tabs. */
export const ARTIFACT_RESOURCE_PREFIX = 'dsh-resource://dsh-renderer/artifact/';

/** Resource URI prefix used for durable Session-backed `render_artifact` tool-call tabs. */
export const ARTIFACT_CALL_RESOURCE_PREFIX = 'dsh-resource://dsh-renderer/call/';

/** Session coordinate encoding used in durable `render_artifact` resource addresses. */
export type ArtifactSessionAddress =
  | { readonly kind: 'session'; readonly sessionId: string }
  | {
      readonly kind: 'subagent';
      readonly parentSessionId: string;
      readonly childSessionId: string;
      readonly mode: 'one-shot' | 'continuable' | 'unknown';
    };

/** Parsed durable `render_artifact` call resource address. */
export interface ArtifactCallAddress {
  readonly session: ArtifactSessionAddress;
  readonly callId: string;
}

/** Build a canonical `dsh-resource://` address for one Artifact id. */
export function artifactAddressFor(id: string): string {
  return `${ARTIFACT_RESOURCE_PREFIX}${encodeURIComponent(id)}`;
}

/** Extract the Artifact id from a `dsh-resource://dsh-renderer/artifact/<id>` address. */
export function parseArtifactAddress(address: string): string | null {
  if (!address.startsWith(ARTIFACT_RESOURCE_PREFIX)) return null;
  const raw = address.slice(ARTIFACT_RESOURCE_PREFIX.length);
  if (raw.length === 0 || raw.includes('/') || raw.includes('?') || raw.includes('#')) return null;
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

/** Build a durable Session-backed `dsh-resource://` address for one `render_artifact` call. */
export function artifactCallAddressFor(target: ArtifactCallAddress): string {
  const { session, callId } = target;
  const parts =
    session.kind === 'session'
      ? [session.sessionId, callId]
      : ['subagent', session.parentSessionId, session.childSessionId, session.mode, callId];
  return `${ARTIFACT_CALL_RESOURCE_PREFIX}${parts.map(encodeURIComponent).join('/')}`;
}

/** Parse and validate a durable `dsh-resource://dsh-renderer/call/...` address. */
export function parseArtifactCallAddress(address: string): ArtifactCallAddress | null {
  if (!address.startsWith(ARTIFACT_CALL_RESOURCE_PREFIX)) return null;
  const raw = address.slice(ARTIFACT_CALL_RESOURCE_PREFIX.length);
  if (raw.length === 0 || raw.includes('?') || raw.includes('#')) return null;
  try {
    const parts = raw.split('/').map((part) => decodeURIComponent(part));
    if (parts.some((part) => part.length === 0)) return null;
    if (parts.length === 2) {
      return {
        session: { kind: 'session', sessionId: parts[0]! },
        callId: parts[1]!,
      };
    }
    if (
      parts.length === 5 &&
      parts[0] === 'subagent' &&
      (parts[3] === 'one-shot' || parts[3] === 'continuable' || parts[3] === 'unknown')
    ) {
      return {
        session: {
          kind: 'subagent',
          parentSessionId: parts[1]!,
          childSessionId: parts[2]!,
          mode: parts[3],
        },
        callId: parts[4]!,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Return whether `address` is a well-formed artifact or call resource owned by `@aqian0/dsh-renderer`. */
export function isArtifactResourceAddress(address: string): boolean {
  return parseArtifactAddress(address) !== null || parseArtifactCallAddress(address) !== null;
}

/**
 * Bounded in-memory store for Artifacts opened in the right Sidebar workbench
 * or fullscreen modal fallback.
 */
export class ArtifactStore {
  private readonly maxEntries: number;
  private readonly records = new Map<string, ArtifactRecord>();
  private readonly addressIndex = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private modalArtifactId: string | null = null;
  private seq = 0;

  constructor(maxEntries = 64) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  /** Insert or update an artifact, returning the stored record. */
  put(input: {
    readonly id?: string | undefined;
    readonly address?: string | undefined;
    readonly kind: ArtifactKind;
    readonly lang?: string | undefined;
    readonly title: string;
    readonly code: string;
    readonly sessionId?: string | undefined;
  }): ArtifactRecord {
    const id = input.id ?? `a-${++this.seq}`;
    const address = input.address ?? artifactAddressFor(id);
    const record: ArtifactRecord = {
      id,
      address,
      kind: input.kind,
      lang: input.lang,
      title: input.title,
      code: input.code,
      sessionId: input.sessionId,
    };
    const previous = this.records.get(id);
    if (previous !== undefined) {
      this.records.delete(id);
      if (this.addressIndex.get(previous.address) === id) {
        this.addressIndex.delete(previous.address);
      }
    } else {
      while (this.records.size >= this.maxEntries) {
        const oldest = this.records.keys().next().value;
        if (oldest === undefined) break;
        const evicted = this.records.get(oldest);
        this.records.delete(oldest);
        if (evicted !== undefined && this.addressIndex.get(evicted.address) === oldest) {
          this.addressIndex.delete(evicted.address);
        }
      }
    }
    this.records.set(id, record);
    this.addressIndex.set(address, id);
    this.emit();
    return record;
  }

  /** Look up one artifact by id. */
  get(id: string): ArtifactRecord | undefined {
    return this.records.get(id);
  }

  /** Look up one artifact by its `dsh-resource://` address (`/artifact/...` or `/call/...`). */
  getByAddress(address: string): ArtifactRecord | undefined {
    const indexedId = this.addressIndex.get(address);
    if (indexedId !== undefined) {
      return this.records.get(indexedId);
    }
    const id = parseArtifactAddress(address);
    return id === null ? undefined : this.records.get(id);
  }

  /** Open an artifact inside the fullscreen modal fallback. */
  openModal(id: string): void {
    if (!this.records.has(id)) return;
    this.modalArtifactId = id;
    this.emit();
  }

  /** Close the fullscreen modal fallback. */
  closeModal(): void {
    if (this.modalArtifactId === null) return;
    this.modalArtifactId = null;
    this.emit();
  }

  /** Current artifact displayed in the fullscreen modal fallback, if any. */
  getModalArtifact(): ArtifactRecord | undefined {
    return this.modalArtifactId === null ? undefined : this.records.get(this.modalArtifactId);
  }

  /** Subscribe to store updates (`useSyncExternalStore` compatible). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Drop all artifacts and listeners on plugin teardown. */
  clear(): void {
    this.records.clear();
    this.addressIndex.clear();
    this.modalArtifactId = null;
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Isolate subscriber errors.
      }
    }
  }
}
