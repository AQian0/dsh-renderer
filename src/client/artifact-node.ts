/**
 * First-class Chat Conversation Node (`dsh-renderer:artifact`) promoted outside
 * DSH's Process Grouping and Whole-Turn Folding (`groupTree: 'turn'`).
 *
 * Ensures `render_artifact` cards remain directly visible in the conversation
 * flow across all DSH Work-details modes (`compact`, `standard`, `detailed`,
 * `verbose`), both while streaming and after the turn completes, for native
 * tool calls and PTC dispatches alike.
 *
 * @module dsh-renderer/client/artifact-node
 */

import {
  RENDER_ARTIFACT_TOOL_NAME,
  extractStreamingArtifactFields,
  parseArtifactToolArguments,
} from '../shared/artifact-stream.ts';
import {
  classifyContentCategory,
  type ArtifactContentKind,
  type ContentCategory,
} from '../shared/content-complexity.ts';
import { fallbackDocumentTitle, renderDocumentCard } from './document-card.ts';
import type { ClientEnv } from './types.ts';

/** Conversation Node kind registered into `ctx.uiConversation.events` and `conversation.chat.node`. */
export const ARTIFACT_CHAT_NODE_KIND = 'dsh-renderer:artifact';

/** Synthetic offset placing the promoted card immediately after its originating tool call. */
const ARTIFACT_ANCHOR_OFFSET = 0.02;

const MAX_TRACKED_CALL_IDS = 512;

/** View payload stored on each `dsh-renderer:artifact` Chat Node. */
export interface ArtifactChatNodeData {
  readonly callId: string;
  readonly phase: 'streaming' | 'ready' | 'error';
  readonly sawStreaming: boolean;
  readonly kind: ArtifactContentKind;
  readonly lang: string;
  readonly title: string;
  readonly content: string;
  readonly artifactId: string;
  readonly lines: number;
  readonly bytes: number;
  readonly errorMessage?: string | undefined;
}

interface ArtifactNodeState extends ArtifactChatNodeData {
  readonly rawDelta: string;
  readonly hasDurableCall: boolean;
}

interface ConversationEventLike {
  readonly type: string;
  readonly seq: number;
  readonly data: unknown;
  readonly surfaceOp?: string;
}

interface ConversationLocationLike {
  readonly kind?: string;
  readonly turn?: { readonly turn?: number; readonly status?: string };
  readonly step?: { readonly step?: number; readonly status?: string };
}

interface ConversationMatchLike {
  readonly event: ConversationEventLike;
  readonly role: 'start' | 'update';
  readonly location: ConversationLocationLike;
}

interface ConversationNodeContextLike<State> {
  readonly key: string;
  readonly kind: string;
  readonly id: string;
  readonly matches: readonly ConversationMatchLike[];
  readonly start: ConversationMatchLike | undefined;
  readonly state: State | undefined;
  readonly current: ReadonlyMap<string, Record<string, unknown> | null>;
}

/** Props received by the keyed `conversation.chat.node` renderer for `dsh-renderer:artifact`. */
export interface ArtifactChatNodeProps {
  readonly node?: {
    readonly key?: string;
    readonly id?: string;
    readonly location?: ConversationLocationLike;
    readonly data?: ArtifactChatNodeData;
  };
  readonly sessionId?: string | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rememberBounded(set: Set<string>, id: string): void {
  if (set.has(id)) return;
  if (set.size >= MAX_TRACKED_CALL_IDS) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  set.add(id);
}

function extractResultError(data: Record<string, unknown>): string | undefined {
  const message = isRecord(data['message']) ? data['message'] : undefined;
  const content = Array.isArray(message?.['content'])
    ? message['content']
    : Array.isArray(data['content'])
      ? data['content']
      : undefined;
  if (content !== undefined) {
    for (const part of content) {
      if (isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string') {
        const trimmed = part['text'].trim();
        if (trimmed.length > 0) return trimmed.slice(0, 160);
      }
    }
  }
  const error = isRecord(data['error']) ? data['error'] : undefined;
  if (typeof error?.['reason'] === 'string' && error['reason'].trim().length > 0) {
    return error['reason'].trim().slice(0, 160);
  }
  if (typeof error?.['code'] === 'string' && error['code'].length > 0) {
    return error['code'];
  }
  return undefined;
}

function isLocationClosed(location: ConversationLocationLike | undefined): boolean {
  if (location === undefined) return false;
  if (location.kind === 'step' && location.step?.status === 'closed') return true;
  if ((location.kind === 'step' || location.kind === 'turn') && location.turn?.status === 'closed') return true;
  return false;
}

function emptyState(callId: string): ArtifactNodeState {
  return {
    callId,
    phase: 'streaming',
    sawStreaming: false,
    rawDelta: '',
    hasDurableCall: false,
    kind: 'html',
    lang: 'html',
    title: '',
    content: '',
    artifactId: '',
    lines: 0,
    bytes: 0,
  };
}

function applyArtifactEvent(state: ArtifactNodeState, event: ConversationEventLike): ArtifactNodeState {
  if (!isRecord(event.data)) return state;

  if (event.type === 'assistant/live-chunk') {
    const chunk = event.data['chunk'];
    if (!isRecord(chunk)) return state;

    if (chunk['type'] === 'tool-call-delta') {
      const delta = typeof chunk['argumentsDelta'] === 'string' ? chunk['argumentsDelta'] : '';
      const rawDelta = state.rawDelta + delta;
      const streamed = extractStreamingArtifactFields(rawDelta);
      const kind = streamed.kind ?? state.kind;
      const lang =
        kind === 'html'
          ? 'html'
          : kind === 'svg'
            ? 'svg'
            : (streamed.lang ?? (state.lang === 'html' || state.lang === 'svg' ? 'text' : state.lang));
      return {
        ...state,
        phase:
          state.phase === 'error' ? 'error' : state.hasDurableCall && state.content.length > 0 ? 'ready' : 'streaming',
        sawStreaming: true,
        rawDelta,
        kind,
        lang,
        title: streamed.title ?? state.title,
        bytes: streamed.contentBytes ?? state.bytes,
        lines: streamed.contentLines ?? state.lines,
      };
    }

    if (chunk['type'] === 'block-end') {
      const block = chunk['block'];
      if (!isRecord(block) || block['type'] !== 'tool-call' || block['name'] !== RENDER_ARTIFACT_TOOL_NAME) {
        return state;
      }
      const parsed = parseArtifactToolArguments(block['arguments']);
      if (parsed === null) {
        return { ...state, sawStreaming: true };
      }
      return {
        ...state,
        sawStreaming: true,
        kind: parsed.kind,
        lang: parsed.lang,
        title: parsed.title,
        content: parsed.content,
        artifactId: parsed.artifactId,
        lines: parsed.lines,
        bytes: parsed.bytes,
      };
    }
    return state;
  }

  if (event.type === 'tool/call') {
    if (event.data['name'] !== RENDER_ARTIFACT_TOOL_NAME) return state;
    const parsed = parseArtifactToolArguments(event.data['arguments']);
    if (parsed === null) {
      return { ...state, hasDurableCall: true };
    }
    return {
      ...state,
      phase: state.phase === 'error' ? 'error' : 'ready',
      hasDurableCall: true,
      kind: parsed.kind,
      lang: parsed.lang,
      title: parsed.title,
      content: parsed.content,
      artifactId: parsed.artifactId,
      lines: parsed.lines,
      bytes: parsed.bytes,
    };
  }

  if (event.type === 'tool/result') {
    const message = isRecord(event.data['message']) ? event.data['message'] : undefined;
    const isError = message?.['isError'] === true;
    if (isError) {
      return {
        ...state,
        phase: 'error',
        errorMessage: extractResultError(event.data),
      };
    }
    if (state.content.length > 0) {
      return {
        ...state,
        phase: 'ready',
        errorMessage: undefined,
      };
    }
    return state;
  }

  if (event.type === 'tool/ptc-dispatch-start') {
    if (event.data['name'] !== RENDER_ARTIFACT_TOOL_NAME) return state;
    const parsed = parseArtifactToolArguments(event.data['arguments']);
    if (parsed === null) {
      return { ...state, sawStreaming: true, hasDurableCall: true };
    }
    return {
      ...state,
      phase: state.phase === 'error' ? 'error' : 'streaming',
      sawStreaming: true,
      hasDurableCall: true,
      kind: parsed.kind,
      lang: parsed.lang,
      title: parsed.title,
      content: parsed.content,
      artifactId: parsed.artifactId,
      lines: parsed.lines,
      bytes: parsed.bytes,
    };
  }

  if (event.type === 'tool/ptc-dispatch') {
    if (event.data['name'] !== RENDER_ARTIFACT_TOOL_NAME) return state;
    const parsed = parseArtifactToolArguments(event.data['arguments']);
    const isError = event.data['isError'] === true;
    const next: ArtifactNodeState =
      parsed === null
        ? { ...state, hasDurableCall: true }
        : {
            ...state,
            hasDurableCall: true,
            kind: parsed.kind,
            lang: parsed.lang,
            title: parsed.title,
            content: parsed.content,
            artifactId: parsed.artifactId,
            lines: parsed.lines,
            bytes: parsed.bytes,
          };
    if (isError) {
      return {
        ...next,
        phase: 'error',
        errorMessage: extractResultError(event.data),
      };
    }
    return {
      ...next,
      phase: next.content.length > 0 ? 'ready' : next.phase,
      errorMessage: undefined,
    };
  }

  return state;
}

function sameNodeData(left: ArtifactChatNodeData | undefined, right: ArtifactChatNodeData): boolean {
  if (left === undefined) return false;
  return (
    left.callId === right.callId &&
    left.phase === right.phase &&
    left.sawStreaming === right.sawStreaming &&
    left.kind === right.kind &&
    left.lang === right.lang &&
    left.title === right.title &&
    left.content === right.content &&
    left.artifactId === right.artifactId &&
    left.lines === right.lines &&
    left.bytes === right.bytes &&
    left.errorMessage === right.errorMessage
  );
}

/**
 * Create the non-exclusive DSH `ConversationNodeDefinition` that projects
 * `render_artifact` tool calls (native and PTC) as top-level `groupTree: 'turn'`
 * Chat nodes outside Process Grouping and Whole-Turn Folding.
 */
export function createArtifactNodeDefinition(): Record<string, unknown> {
  const knownCallIds = new Set<string>();

  const matchLiveChunk = (event: ConversationEventLike): { readonly id: string; readonly role: 'start' } | null => {
    if (!isRecord(event.data)) return null;
    const chunk = event.data['chunk'];
    if (!isRecord(chunk)) return null;

    if (chunk['type'] === 'tool-call-delta') {
      const id = typeof chunk['id'] === 'string' ? chunk['id'] : '';
      if (id.length === 0) return null;
      const name = typeof chunk['name'] === 'string' ? chunk['name'] : '';
      if (name === RENDER_ARTIFACT_TOOL_NAME) {
        rememberBounded(knownCallIds, id);
        return { id, role: 'start' };
      }
      if (name.length === 0 && knownCallIds.has(id)) {
        return { id, role: 'start' };
      }
      return null;
    }

    if (chunk['type'] === 'block-end') {
      const block = chunk['block'];
      if (!isRecord(block) || block['type'] !== 'tool-call' || block['name'] !== RENDER_ARTIFACT_TOOL_NAME) {
        return null;
      }
      const id = typeof block['id'] === 'string' ? block['id'] : '';
      if (id.length === 0) return null;
      rememberBounded(knownCallIds, id);
      return { id, role: 'start' };
    }
    return null;
  };

  const matchToolCall = (event: ConversationEventLike): { readonly id: string; readonly role: 'start' } | null => {
    if (!isRecord(event.data) || event.data['name'] !== RENDER_ARTIFACT_TOOL_NAME) return null;
    const id = typeof event.data['callId'] === 'string' ? event.data['callId'] : '';
    if (id.length === 0) return null;
    rememberBounded(knownCallIds, id);
    return { id, role: 'start' };
  };

  const matchToolResult = (event: ConversationEventLike): { readonly id: string; readonly role: 'update' } | null => {
    if (event.surfaceOp !== undefined && event.surfaceOp !== 'append') return null;
    if (!isRecord(event.data) || !isRecord(event.data['message'])) return null;
    const source = event.data['message']['source'];
    if (!isRecord(source)) return null;
    const id = typeof source['callId'] === 'string' ? source['callId'] : '';
    if (id.length === 0 || !knownCallIds.has(id)) return null;
    return { id, role: 'update' };
  };

  const matchPtcDispatch = (event: ConversationEventLike): { readonly id: string; readonly role: 'start' } | null => {
    if (!isRecord(event.data) || event.data['name'] !== RENDER_ARTIFACT_TOOL_NAME) return null;
    const id = typeof event.data['subCallId'] === 'string' ? event.data['subCallId'] : '';
    if (id.length === 0) return null;
    rememberBounded(knownCallIds, id);
    return { id, role: 'start' };
  };

  return {
    kind: ARTIFACT_CHAT_NODE_KIND,
    target: 'chat',
    match: {
      'assistant/live-chunk': matchLiveChunk,
      'tool/call': matchToolCall,
      'tool/result': matchToolResult,
      'tool/ptc-dispatch-start': matchPtcDispatch,
      'tool/ptc-dispatch': matchPtcDispatch,
    },
    start(context: ConversationNodeContextLike<ArtifactNodeState>, match: ConversationMatchLike): ArtifactNodeState {
      return applyArtifactEvent(emptyState(context.id), match.event);
    },
    update(
      context: ConversationNodeContextLike<ArtifactNodeState> & { readonly state: ArtifactNodeState },
      match: ConversationMatchLike,
    ): ArtifactNodeState {
      return applyArtifactEvent(context.state, match.event);
    },
    publication(match: ConversationMatchLike): 'animation-frame' | 'immediate' {
      return match.event.type === 'assistant/live-chunk' ? 'animation-frame' : 'immediate';
    },
    buildViewNode(context: ConversationNodeContextLike<ArtifactNodeState>): Record<string, unknown> | null {
      const state = context.state;
      const start = context.start ?? context.matches[0];
      if (state === undefined || start === undefined) return null;

      const location = start.location;
      const abandonedStreaming = !state.hasDurableCall && state.phase === 'streaming' && isLocationClosed(location);
      const visibility = abandonedStreaming ? 'hidden' : 'visible';
      const anchorSeq = start.event.seq + ARTIFACT_ANCHOR_OFFSET;

      const nextData: ArtifactChatNodeData = {
        callId: state.callId,
        phase: state.phase,
        sawStreaming: state.sawStreaming,
        kind: state.kind,
        lang: state.lang,
        title: state.title,
        content: state.content,
        artifactId: state.artifactId,
        lines: state.lines,
        bytes: state.bytes,
        ...(state.errorMessage === undefined ? {} : { errorMessage: state.errorMessage }),
      };

      const current = context.current.get('chat') ?? undefined;
      if (
        current !== undefined &&
        current['anchorSeq'] === anchorSeq &&
        current['visibility'] === visibility &&
        current['location'] === location &&
        sameNodeData(current['data'] as ArtifactChatNodeData | undefined, nextData)
      ) {
        return current;
      }

      return {
        key: context.key,
        kind: ARTIFACT_CHAT_NODE_KIND,
        id: context.id,
        target: 'chat',
        anchorSeq,
        location,
        visibility,
        groupTree: 'turn',
        data: nextData,
      };
    },
  };
}

function categoryForNode(kind: ArtifactContentKind, lang: string): ContentCategory {
  if (kind === 'html') return 'html';
  if (kind === 'svg') return 'svg';
  return classifyContentCategory(lang);
}

/**
 * Create the keyed `conversation.chat.node` renderer for promoted
 * `dsh-renderer:artifact` nodes.
 */
export function createArtifactChatNodeComponent(env: ClientEnv) {
  const { React, config, t, artifacts, openArtifact } = env;
  const autoOpenedCalls = new Set<string>();

  return function ArtifactChatNode(props: ArtifactChatNodeProps): unknown {
    const data = props.node?.data;
    const sessionId = props.sessionId;
    const turnStatus = props.node?.location?.turn?.status;

    const [onScreenTick, setOnScreenTick] = React.useState(0);
    React.useEffect(() => {
      if (env.subscribeSessionOnScreen === undefined) return undefined;
      return env.subscribeSessionOnScreen(() => setOnScreenTick((n) => n + 1));
    }, []);
    void onScreenTick;

    // Remember if this card was ever observed live (via streaming or inside an open turn)
    // so a turn/end settling in the same frame still qualifies for single auto-open.
    const liveEligibleRef = React.useRef<boolean>(false);
    if (data !== undefined && (data.sawStreaming || turnStatus === 'open')) {
      liveEligibleRef.current = true;
    }

    const category = data !== undefined ? categoryForNode(data.kind, data.lang) : 'html';
    const displayTitle =
      data !== undefined && data.title.trim().length > 0
        ? data.title.trim()
        : data?.phase === 'streaming'
          ? t('generatingDocument')
          : fallbackDocumentTitle(env, category, data?.lang ?? 'html');

    const callAddress = data !== undefined ? env.resolveCallAddress?.(sessionId, data.callId) : undefined;
    const isOnScreen = env.isSessionOnScreen?.(sessionId) ?? true;

    React.useEffect(() => {
      if (data === undefined || data.phase !== 'ready' || data.content.length === 0 || data.artifactId.length === 0) {
        return;
      }
      const existing = callAddress !== undefined ? artifacts.getByAddress(callAddress) : artifacts.get(data.artifactId);
      if (existing === undefined || existing.code !== data.content || existing.title !== displayTitle) {
        artifacts.put({
          id: data.artifactId,
          address: callAddress,
          kind: data.kind,
          lang: data.lang,
          title: displayTitle,
          code: data.content,
          sessionId,
        });
      }

      if (!config.autoOpenArtifact || !config.enableWorkbench) return;
      if (!liveEligibleRef.current || !isOnScreen) return;

      const openKey = `${sessionId ?? ''}:${data.callId}`;
      if (autoOpenedCalls.has(openKey)) return;
      autoOpenedCalls.add(openKey);

      openArtifact({
        id: data.artifactId,
        address: callAddress,
        kind: data.kind,
        lang: data.lang,
        title: displayTitle,
        code: data.content,
        sessionId,
        destination: 'sidebar',
      });
    }, [data, callAddress, displayTitle, sessionId, isOnScreen]);

    if (data === undefined) return null;

    if (data.phase === 'error') {
      return renderDocumentCard(env, {
        state: 'error',
        category,
        lang: data.lang,
        title: displayTitle,
        errorMessage: data.errorMessage,
      });
    }

    if (data.phase === 'streaming' || data.content.length === 0) {
      return renderDocumentCard(env, {
        state: 'streaming',
        category,
        lang: data.lang,
        title: displayTitle,
        lines: data.lines > 0 ? data.lines : undefined,
        bytes: data.bytes > 0 ? data.bytes : undefined,
      });
    }

    return renderDocumentCard(env, {
      state: 'ready',
      category,
      lang: data.lang,
      title: displayTitle,
      lines: data.lines,
      bytes: data.bytes,
      onOpen: () => {
        openArtifact({
          id: data.artifactId,
          address: callAddress,
          kind: data.kind,
          lang: data.lang,
          title: displayTitle,
          code: data.content,
          sessionId,
          destination: 'sidebar',
        });
      },
    });
  };
}
