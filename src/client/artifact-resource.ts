/**
 * Client `ctx.resources` provider for `dsh-resource://dsh-renderer/**`.
 *
 * Supports two address spaces:
 * 1. `dsh-resource://dsh-renderer/artifact/<id>` — live in-memory / fence-backed
 *    artifacts served reactively from `ArtifactStore`.
 * 2. `dsh-resource://dsh-renderer/call/...` — durable `render_artifact` tool calls:
 *    instant hit from `ArtifactStore` when warm, and automatic backwards paging
 *    through `remote:session`'s `events` method on cold browser reload.
 *
 * @module dsh-renderer/client/artifact-resource
 */

import { extractLoggedRenderArtifact } from '../shared/artifact-stream.ts';
import {
  ARTIFACT_RESOURCE_PROTOCOL,
  parseArtifactAddress,
  parseArtifactCallAddress,
  type ArtifactRecord,
  type ArtifactStore,
} from '../shared/sandbox-core.ts';
import type { ClientResourceFrame, ClientSessionHistoryRemote } from './types.ts';

/** Options for constructing the `dsh-renderer` client resource provider. */
export interface ArtifactResourceProviderOptions {
  readonly artifacts: ArtifactStore;
  readonly getRemoteSession?: () => ClientSessionHistoryRemote | undefined;
  readonly maxContentBytes: number;
}

/**
 * Wait for either the next `ArtifactStore` notification or `signal` abort.
 * Returns `false` if aborted before the next store update.
 */
function waitForStoreUpdate(artifacts: ArtifactStore, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      unsubscribe();
      signal.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = (): void => finish(false);
    const unsubscribe = artifacts.subscribe(() => finish(true));
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Create the `ResourceProvider` registered on `ctx.resources` under protocol
 * `'dsh-renderer'`.
 */
export function createArtifactResourceProvider(options: ArtifactResourceProviderOptions): {
  readonly protocol: string;
  open(address: string, context: { readonly signal: AbortSignal }): AsyncIterable<ClientResourceFrame<ArtifactRecord>>;
} {
  const { artifacts, getRemoteSession, maxContentBytes } = options;

  return {
    protocol: ARTIFACT_RESOURCE_PROTOCOL,
    async *open(address, { signal }): AsyncIterable<ClientResourceFrame<ArtifactRecord>> {
      if (signal.aborted) return;

      // 1. In-memory / fence-backed artifact address: stream live store updates.
      const artifactId = parseArtifactAddress(address);
      if (artifactId !== null) {
        let lastRecord = artifacts.get(artifactId);
        if (lastRecord !== undefined) {
          yield { ok: true, value: lastRecord };
        } else {
          yield {
            ok: false,
            error: {
              code: 'dsh-renderer/not-found',
              message: 'Artifact is not currently loaded in memory.',
            },
          };
        }
        while (!signal.aborted) {
          const updated = await waitForStoreUpdate(artifacts, signal);
          if (!updated || signal.aborted) return;
          const next = artifacts.get(artifactId);
          if (next !== undefined && next !== lastRecord) {
            lastRecord = next;
            yield { ok: true, value: next };
          }
        }
        return;
      }

      // 2. Durable `render_artifact` tool-call address: warm cache first, then Session log replay.
      const callTarget = parseArtifactCallAddress(address);
      if (callTarget === null) {
        yield {
          ok: false,
          error: {
            code: 'dsh-renderer/invalid-address',
            message: 'Invalid artifact resource address.',
          },
        };
        return;
      }

      const cached = artifacts.getByAddress(address);
      if (cached !== undefined) {
        yield { ok: true, value: cached };
        return;
      }

      try {
        const remoteSession = getRemoteSession?.();
        if (typeof remoteSession?.events !== 'function') {
          yield {
            ok: false,
            error: {
              code: 'dsh-renderer/unavailable',
              message: 'Session history reader is unavailable.',
            },
          };
          return;
        }

        const { session } = callTarget;
        const sessionId = session.kind === 'session' ? session.sessionId : session.childSessionId;
        let range: { throughSeq: number; beforeSeq: number } | undefined;

        while (!signal.aborted) {
          const result = await remoteSession.events({ address: session, ...range }, signal);
          if (signal.aborted) return;
          if (!result.ok) {
            yield {
              ok: false,
              error: {
                code: result.error.code ?? 'dsh-renderer/read-failed',
                message: result.error.message ?? 'Failed to read Session history.',
              },
            };
            return;
          }
          const page = result.value;
          for (const entry of page.records) {
            const logged = extractLoggedRenderArtifact(entry.event);
            if (logged !== undefined && logged.callId === callTarget.callId) {
              if (logged.bytes > maxContentBytes) {
                yield {
                  ok: false,
                  error: {
                    code: 'dsh-renderer/oversize',
                    message: 'Artifact exceeds configured maxContentBytes.',
                  },
                };
                return;
              }
              const record = artifacts.put({
                id: logged.artifactId,
                address,
                kind: logged.kind,
                lang: logged.lang,
                title: logged.title,
                code: logged.content,
                sessionId,
              });
              yield { ok: true, value: record };
              return;
            }
          }

          const beforeSeq = page.records[0]?.event.seq;
          if (!page.hasMore || beforeSeq === undefined) break;
          if (range && beforeSeq >= range.beforeSeq) {
            throw new Error('Session history did not advance to an earlier page.');
          }
          // Keep the original log cut even when the Session grows during recovery.
          range = { throughSeq: range?.throughSeq ?? page.cursor, beforeSeq };
        }

        if (!signal.aborted) {
          yield {
            ok: false,
            error: {
              code: 'dsh-renderer/not-found',
              message: 'Artifact call was not found in this Session.',
            },
          };
        }
      } catch (error) {
        if (!signal.aborted) {
          yield {
            ok: false,
            error: {
              code: 'dsh-renderer/read-failed',
              message: error instanceof Error ? error.message : String(error),
            },
          };
        }
      }
    },
  };
}
