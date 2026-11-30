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

/** Stored artifact payload opened inside the right Sidebar workbench or fullscreen modal. */
export interface ArtifactRecord {
  readonly id: string;
  readonly address: string;
  readonly kind: 'html' | 'svg';
  readonly title: string;
  readonly code: string;
  readonly interactive: boolean;
  readonly sessionId?: string | undefined;
}

/** Resource URI prefix used for right-Sidebar artifact tabs. */
export const ARTIFACT_RESOURCE_PREFIX = 'dsh-resource://dsh-renderer/artifact/';

/** Build a canonical `dsh-resource://` address for one Artifact id. */
export function artifactAddressFor(id: string): string {
  return `${ARTIFACT_RESOURCE_PREFIX}${encodeURIComponent(id)}`;
}

/** Extract the Artifact id from a `dsh-resource://dsh-renderer/artifact/<id>` address. */
export function parseArtifactAddress(address: string): string | null {
  if (!address.startsWith(ARTIFACT_RESOURCE_PREFIX)) return null;
  const raw = address.slice(ARTIFACT_RESOURCE_PREFIX.length);
  if (raw.length === 0) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/**
 * Bounded in-memory store for Artifacts opened in the right Sidebar workbench
 * or fullscreen modal fallback.
 */
export class ArtifactStore {
  private readonly maxEntries: number;
  private readonly records = new Map<string, ArtifactRecord>();
  private readonly listeners = new Set<() => void>();
  private modalArtifactId: string | null = null;
  private seq = 0;

  constructor(maxEntries = 64) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  /** Insert or update an artifact, returning the stored record. */
  put(input: {
    readonly id?: string | undefined;
    readonly kind: 'html' | 'svg';
    readonly title: string;
    readonly code: string;
    readonly interactive: boolean;
    readonly sessionId?: string | undefined;
  }): ArtifactRecord {
    const id = input.id ?? `a-${++this.seq}`;
    const record: ArtifactRecord = {
      id,
      address: artifactAddressFor(id),
      kind: input.kind,
      title: input.title,
      code: input.code,
      interactive: input.interactive,
      sessionId: input.sessionId,
    };
    if (this.records.has(id)) {
      this.records.delete(id);
    } else {
      while (this.records.size >= this.maxEntries) {
        const oldest = this.records.keys().next().value;
        if (oldest === undefined) break;
        this.records.delete(oldest);
      }
    }
    this.records.set(id, record);
    this.emit();
    return record;
  }

  /** Update interactive mode for one stored artifact. */
  setInteractive(id: string, interactive: boolean): ArtifactRecord | undefined {
    const current = this.records.get(id);
    if (current === undefined) return undefined;
    const next: ArtifactRecord = { ...current, interactive };
    this.records.set(id, next);
    this.emit();
    return next;
  }

  /** Look up one artifact by id. */
  get(id: string): ArtifactRecord | undefined {
    return this.records.get(id);
  }

  /** Look up one artifact by its `dsh-resource://` address. */
  getByAddress(address: string): ArtifactRecord | undefined {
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
