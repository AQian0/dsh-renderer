/**
 * Integration tests for the promoted `dsh-renderer:artifact` Chat Conversation Node
 * (`groupTree: 'turn'`), live-only single auto-open policy, and `ctx.resources`
 * cold session-history recovery provider.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  ARTIFACT_CHAT_NODE_KIND,
  createArtifactChatNodeComponent,
  createArtifactNodeDefinition,
  type ArtifactChatNodeData,
} from '../src/client/artifact-node.ts';
import { createArtifactResourceProvider } from '../src/client/artifact-resource.ts';
import type { ClientEnv, ClientSessionHistoryRemote, ReactRuntime } from '../src/client/types.ts';
import { DEFAULT_RENDERER_CONFIG } from '../src/shared/config-defaults.ts';
import {
  ArtifactStore,
  SandboxLruPool,
  artifactAddressFor,
  artifactCallAddressFor,
} from '../src/shared/sandbox-core.ts';

interface DefLike {
  readonly kind: string;
  readonly target: string;
  readonly match: Record<string, (event: Record<string, unknown>) => { id: string; role: 'start' | 'update' } | null>;
  start(context: Record<string, unknown>, match: Record<string, unknown>): unknown;
  update(context: Record<string, unknown>, match: Record<string, unknown>): unknown;
  buildViewNode(context: Record<string, unknown>): Record<string, unknown> | null;
}

function runDefinitionSequence(
  def: DefLike,
  events: Array<{
    readonly type: string;
    readonly seq: number;
    readonly data: unknown;
    readonly surfaceOp?: string;
    readonly location?: Record<string, unknown>;
  }>,
): Map<string, Record<string, unknown> | null> {
  const states = new Map<
    string,
    {
      start?: Record<string, unknown>;
      matches: Array<Record<string, unknown>>;
      state?: unknown;
      current: Map<string, Record<string, unknown> | null>;
    }
  >();

  for (const event of events) {
    const matcher = def.match[event.type];
    if (matcher === undefined) continue;
    const hit = matcher(event);
    if (hit === null) continue;
    let bucket = states.get(hit.id);
    if (bucket === undefined) {
      bucket = { matches: [], current: new Map() };
      states.set(hit.id, bucket);
    }
    const matchObj = {
      event,
      role: hit.role,
      location: event.location ?? { kind: 'turn', turn: { turn: 1, status: 'open' } },
    };
    bucket.matches.push(matchObj);
    const context = {
      key: `${def.kind}:${hit.id}`,
      kind: def.kind,
      id: hit.id,
      matches: bucket.matches,
      start: bucket.start,
      state: bucket.state,
      current: bucket.current,
    };
    if (bucket.start === undefined && hit.role === 'start') {
      bucket.start = matchObj;
      bucket.state = def.start({ ...context, start: matchObj }, matchObj);
    } else if (bucket.state !== undefined) {
      bucket.state = def.update(context, matchObj);
    }
    const viewNode = def.buildViewNode({
      ...context,
      start: bucket.start,
      state: bucket.state,
    });
    bucket.current.set('chat', viewNode);
  }

  const out = new Map<string, Record<string, unknown> | null>();
  for (const [id, bucket] of states) {
    out.set(id, bucket.current.get('chat') ?? null);
  }
  return out;
}

test('createArtifactNodeDefinition promotes native live & PTC render_artifact calls with groupTree: turn', () => {
  const def = createArtifactNodeDefinition() as unknown as DefLike;
  assert.equal(def.kind, ARTIFACT_CHAT_NODE_KIND);
  assert.equal(def.target, 'chat');

  // 1. Live streaming native call -> durable tool/call -> tool/result.
  const liveNodes = runDefinitionSequence(def, [
    {
      type: 'assistant/live-chunk',
      seq: 10,
      data: {
        chunk: {
          type: 'tool-call-delta',
          id: 'c-live',
          name: 'render_artifact',
          argumentsDelta: '{"title":"Architecture","kind":"svg","content":"<svg ',
        },
      },
    },
    {
      type: 'assistant/live-chunk',
      seq: 10.1,
      data: {
        // Subsequent unnamed delta still matches by tracked callId.
        chunk: {
          type: 'tool-call-delta',
          id: 'c-live',
          argumentsDelta: 'viewBox=\\"0 0 100 100\\"><circle r=\\"10\\"/></svg>"}',
        },
      },
    },
    {
      type: 'tool/call',
      seq: 11,
      data: {
        callId: 'c-live',
        name: 'render_artifact',
        arguments: JSON.stringify({
          title: 'Architecture',
          kind: 'svg',
          content: '<svg viewBox="0 0 100 100"><circle r="10"/></svg>',
        }),
      },
    },
    {
      type: 'tool/result',
      seq: 12,
      surfaceOp: 'append',
      data: {
        message: {
          source: { callId: 'c-live' },
          isError: false,
          content: [{ type: 'text', text: 'Rendered artifact' }],
        },
      },
    },
  ]);

  const liveNode = liveNodes.get('c-live');
  assert.ok(liveNode !== null && liveNode !== undefined);
  assert.equal(liveNode['groupTree'], 'turn');
  assert.equal(liveNode['visibility'], 'visible');
  const liveData = liveNode['data'] as ArtifactChatNodeData;
  assert.equal(liveData.phase, 'ready');
  assert.equal(liveData.sawStreaming, true);
  assert.equal(liveData.title, 'Architecture');
  assert.equal(liveData.kind, 'svg');

  // 2. Historical replay without live chunks sets sawStreaming: false.
  const histNodes = runDefinitionSequence(def, [
    {
      type: 'tool/call',
      seq: 20,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      data: {
        callId: 'c-hist',
        name: 'render_artifact',
        arguments: JSON.stringify({ title: 'Old Chart', kind: 'html', content: '<p>chart</p>' }),
      },
    },
  ]);
  const histNode = histNodes.get('c-hist');
  assert.ok(histNode !== null && histNode !== undefined);
  assert.equal(histNode['groupTree'], 'turn');
  assert.equal((histNode['data'] as ArtifactChatNodeData).sawStreaming, false);

  // 3. Abandoned streaming delta in a closed turn hides its ghost node.
  const ghostNodes = runDefinitionSequence(def, [
    {
      type: 'assistant/live-chunk',
      seq: 30,
      location: { kind: 'turn', turn: { turn: 2, status: 'closed' } },
      data: {
        chunk: {
          type: 'tool-call-delta',
          id: 'c-ghost',
          name: 'render_artifact',
          argumentsDelta: '{"title":"Interrupted',
        },
      },
    },
  ]);
  assert.equal(ghostNodes.get('c-ghost')?.['visibility'], 'hidden');

  // 4. PTC dispatch start + settled result (and error case).
  const ptcNodes = runDefinitionSequence(def, [
    {
      type: 'tool/ptc-dispatch-start',
      seq: 40,
      data: {
        subCallId: 'ptc-1',
        name: 'render_artifact',
        arguments: { title: 'PTC App', kind: 'html', content: '<h1>PTC</h1>' },
      },
    },
    {
      type: 'tool/ptc-dispatch',
      seq: 41,
      data: {
        subCallId: 'ptc-1',
        name: 'render_artifact',
        arguments: { title: 'PTC App', kind: 'html', content: '<h1>PTC</h1>' },
        isError: false,
      },
    },
    {
      type: 'tool/ptc-dispatch',
      seq: 42,
      data: {
        subCallId: 'ptc-err',
        name: 'render_artifact',
        arguments: { title: 'Too Big', kind: 'code', content: 'x' },
        isError: true,
        error: { code: 'LIMIT', reason: 'exceeds maxContentBytes' },
      },
    },
  ]);
  const ptcOk = ptcNodes.get('ptc-1')?.['data'] as ArtifactChatNodeData;
  assert.equal(ptcOk.phase, 'ready');
  assert.equal(ptcOk.sawStreaming, true);
  assert.equal(ptcOk.title, 'PTC App');

  const ptcErr = ptcNodes.get('ptc-err')?.['data'] as ArtifactChatNodeData;
  assert.equal(ptcErr.phase, 'error');
  assert.equal(ptcErr.errorMessage, 'exceeds maxContentBytes');
});

test('createArtifactResourceProvider serves warm cache and recovers cold call addresses by paging history', async () => {
  const artifacts = new ArtifactStore(16);
  const ac1 = new AbortController();
  const requests: Array<Parameters<ClientSessionHistoryRemote['events']>[0]> = [];
  const session = { kind: 'session', sessionId: 'sess-9' } as const;

  const remoteSession: ClientSessionHistoryRemote = {
    async events(input, signal) {
      assert.equal(signal, ac1.signal);
      requests.push(input);
      if (requests.length <= 2) {
        const seq = requests.length === 1 ? 95 : 73;
        return {
          ok: true,
          value: {
            cursor: requests.length === 1 ? 100 : 110,
            hasMore: true,
            records: [{ event: { type: 'assistant/message', seq, data: {} } }],
          },
        };
      }
      return {
        ok: true,
        value: {
          cursor: 100,
          hasMore: false,
          records: [
            {
              event: {
                type: 'tool/call',
                seq: 42,
                data: {
                  callId: 'call-recovered',
                  name: 'render_artifact',
                  arguments: JSON.stringify({
                    title: 'Recovered Dashboard',
                    kind: 'html',
                    content: '<!doctype html><html><body>Recovered</body></html>',
                  }),
                },
              },
            },
          ],
        },
      };
    },
  };

  const provider = createArtifactResourceProvider({
    artifacts,
    getRemoteSession: () => remoteSession,
    maxContentBytes: 524_288,
  });

  // 1. Cold call address pages backwards and caches into ArtifactStore.
  const callAddr = artifactCallAddressFor({
    session,
    callId: 'call-recovered',
  });
  const frames1: unknown[] = [];
  for await (const frame of provider.open(callAddr, { signal: ac1.signal })) {
    frames1.push(frame);
  }
  assert.deepEqual(requests, [
    { address: session },
    { address: session, throughSeq: 100, beforeSeq: 95 },
    { address: session, throughSeq: 100, beforeSeq: 73 },
  ]);
  assert.equal(frames1.length, 1);
  const okFrame = frames1[0] as { ok: true; value: { title: string; address: string } };
  assert.equal(okFrame.ok, true);
  assert.equal(okFrame.value.title, 'Recovered Dashboard');
  assert.equal(okFrame.value.address, callAddr);

  // 2. Second open hits warm ArtifactStore without another RPC.
  const frames2: unknown[] = [];
  for await (const frame of provider.open(callAddr, { signal: new AbortController().signal })) {
    frames2.push(frame);
  }
  assert.equal(requests.length, 3);
  assert.equal((frames2[0] as { ok: true; value: { title: string } }).value.title, 'Recovered Dashboard');

  // 3. In-memory `/artifact/<id>` streams initial record and stops cleanly on abort.
  const mem = artifacts.put({ id: 'svg-mem1', kind: 'svg', lang: 'svg', title: 'Mem SVG', code: '<svg/>' });
  const ac3 = new AbortController();
  const memFrames: unknown[] = [];
  for await (const frame of provider.open(artifactAddressFor(mem.id), { signal: ac3.signal })) {
    memFrames.push(frame);
    ac3.abort();
  }
  assert.equal(memFrames.length, 1);
  assert.equal((memFrames[0] as { ok: true; value: { title: string } }).value.title, 'Mem SVG');

  // 4. Invalid address yields error frame immediately.
  const badFrames: unknown[] = [];
  for await (const frame of provider.open('dsh-resource://dsh-renderer/call/bad', {
    signal: new AbortController().signal,
  })) {
    badFrames.push(frame);
  }
  assert.equal((badFrames[0] as { ok: false; error: { code: string } }).ok, false);
  assert.equal((badFrames[0] as { ok: false; error: { code: string } }).error.code, 'dsh-renderer/invalid-address');
});

test('history recovery preserves the subagent address, stops on abort and reports page errors', async () => {
  const session = { kind: 'subagent', parentSessionId: 'root', childSessionId: 'child', mode: 'one-shot' } as const;
  const address = artifactCallAddressFor({ session, callId: 'missing' });
  for (const scenario of ['abort', 'error', 'stalled']) {
    const controller = new AbortController();
    let calls = 0;
    const provider = createArtifactResourceProvider({
      artifacts: new ArtifactStore(4),
      maxContentBytes: 1024,
      getRemoteSession: () => ({
        async events(input, signal) {
          calls += 1;
          assert.deepEqual(input.address, session);
          assert.equal(signal, controller.signal);
          if (calls === 2 && scenario === 'abort') controller.abort();
          if (calls === 2 && scenario === 'error') {
            return { ok: false, error: { code: 'session/unavailable', message: 'Unavailable' } };
          }
          assert.ok(calls <= 2, 'never retry an unchanged page boundary');
          return {
            ok: true,
            value: { cursor: 10, hasMore: true, records: [{ event: { type: 'assistant/message', seq: 8, data: {} } }] },
          };
        },
      }),
    });
    const frames = [];
    for await (const frame of provider.open(address, { signal: controller.signal })) frames.push(frame);
    assert.equal(calls, 2);
    if (scenario === 'abort') {
      assert.deepEqual(frames, []);
    } else {
      assert.equal(frames.length, 1);
      const frame = frames[0];
      assert.ok(frame && !frame.ok);
      assert.equal(frame.error.code, scenario === 'error' ? 'session/unavailable' : 'dsh-renderer/read-failed');
    }
  }
});

test('ArtifactChatNode auto-opens live artifacts once when on-screen and skips historical replays', () => {
  const opened: Array<{ address?: string; title: string; destination?: string }> = [];
  const artifacts = new ArtifactStore(16);

  // Minimal synchronous React runtime that executes useEffect immediately for assertion.
  const refs: Array<{ current: unknown }> = [];
  let refCursor = 0;
  const mockReact: ReactRuntime = {
    Fragment: Symbol.for('react.fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: <T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] => [
      typeof initial === 'function' ? (initial as () => T)() : initial,
      () => {},
    ],
    useEffect: (effect) => {
      effect();
    },
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn,
    useRef: <T>(initial: T): { current: T } => {
      const idx = refCursor++;
      if (refs[idx] === undefined) refs[idx] = { current: initial };
      return refs[idx] as { current: T };
    },
  };

  let onScreenSession: string | undefined = 'sess-live';
  const env: ClientEnv = {
    React: mockReact,
    config: { ...DEFAULT_RENDERER_CONFIG, autoOpenArtifact: true, enableWorkbench: true },
    t: (key) => key,
    theme: {
      getSnapshot: () => ({
        scheme: 'light',
        bg: '#fff',
        fg: '#111',
        border: '#ddd',
        accent: '#4176e6',
      }),
      subscribe: () => () => {},
    },
    sandboxPool: new SandboxLruPool(4),
    artifacts,
    openArtifact: (input) => {
      opened.push({ address: input.address, title: input.title, destination: input.destination });
    },
    resolveCallAddress: (sessionId, callId) =>
      sessionId !== undefined ? artifactCallAddressFor({ session: { kind: 'session', sessionId }, callId }) : undefined,
    isSessionOnScreen: (sessionId) => sessionId === onScreenSession,
    subscribeSessionOnScreen: () => () => {},
  };

  const ArtifactChatNode = createArtifactChatNodeComponent(env);

  // Historical closed-turn artifact does NOT auto-open.
  refCursor = 0;
  refs.length = 0;
  ArtifactChatNode({
    sessionId: 'sess-live',
    node: {
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      data: {
        callId: 'hist-1',
        phase: 'ready',
        sawStreaming: false,
        kind: 'svg',
        lang: 'svg',
        title: 'Historical Diagram',
        content: '<svg><rect/></svg>',
        artifactId: 'svg-hist',
        lines: 1,
        bytes: 18,
      },
    },
  });
  assert.equal(opened.length, 0);

  // Live artifact while session is off-screen does NOT auto-open yet.
  onScreenSession = 'other-session';
  refCursor = 0;
  refs.length = 0;
  ArtifactChatNode({
    sessionId: 'sess-live',
    node: {
      location: { kind: 'turn', turn: { turn: 2, status: 'open' } },
      data: {
        callId: 'live-1',
        phase: 'ready',
        sawStreaming: true,
        kind: 'html',
        lang: 'html',
        title: 'Live Dashboard',
        content: '<h1>Live</h1>',
        artifactId: 'html-live',
        lines: 1,
        bytes: 13,
      },
    },
  });
  assert.equal(opened.length, 0);

  // Once on-screen, opens exactly once (re-rendering the same callId never re-opens).
  onScreenSession = 'sess-live';
  refCursor = 0;
  ArtifactChatNode({
    sessionId: 'sess-live',
    node: {
      location: { kind: 'turn', turn: { turn: 2, status: 'closed' } },
      data: {
        callId: 'live-1',
        phase: 'ready',
        sawStreaming: true,
        kind: 'html',
        lang: 'html',
        title: 'Live Dashboard',
        content: '<h1>Live</h1>',
        artifactId: 'html-live',
        lines: 1,
        bytes: 13,
      },
    },
  });
  refCursor = 0;
  ArtifactChatNode({
    sessionId: 'sess-live',
    node: {
      location: { kind: 'turn', turn: { turn: 2, status: 'closed' } },
      data: {
        callId: 'live-1',
        phase: 'ready',
        sawStreaming: true,
        kind: 'html',
        lang: 'html',
        title: 'Live Dashboard',
        content: '<h1>Live</h1>',
        artifactId: 'html-live',
        lines: 1,
        bytes: 13,
      },
    },
  });
  assert.equal(opened.length, 1);
  assert.equal(opened[0]?.title, 'Live Dashboard');
  assert.equal(opened[0]?.destination, 'sidebar');
  assert.match(opened[0]?.address ?? '', /^dsh-resource:\/\/dsh-renderer\/call\/sess-live\/live-1$/);
});
