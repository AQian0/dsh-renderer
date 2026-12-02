/**
 * Custom `tool.call.toolview` renderer for the `render_artifact` Host tool.
 *
 * Streams from the very first token as a compact DSH-native Document Card:
 * - `preparing`: reads `title`, `kind`, `lang`, and `stringLength('content', { step: 256 })`
 *   lazily through DSH's `PartialArguments` so the card updates live without flooding chat.
 * - `start` / `result`: reads the durable tool call payload from the Session log, hydrates
 *   `ArtifactStore` (surviving reloads and session switches), and opens in the right Sidebar
 *   on click (or automatically when `autoOpenArtifact` is enabled).
 *
 * @module dsh-renderer/client/artifact-toolview
 */

import {
  classifyContentCategory,
  computeArtifactId,
  formatByteSize,
  type ArtifactContentKind,
  type ContentCategory,
} from '../shared/content-complexity.ts';
import { utf8ByteLength } from '../shared/sanitize.ts';
import { fallbackDocumentTitle, iconForCategory, renderDocumentCard } from './document-card.ts';
import { renderIcon } from './icons.ts';
import type { ClientEnv, ToolCallSlotProps } from './types.ts';

/** Wire tool name matching `src/host/artifact-tool.ts`. */
export const ARTIFACT_TOOL_NAME = 'render_artifact';

function normalizeKind(raw: string | undefined): ArtifactContentKind {
  const lower = raw?.trim().toLowerCase();
  if (lower === 'html' || lower === 'svg' || lower === 'code') return lower;
  return 'html';
}

function categoryForArtifact(kind: ArtifactContentKind, lang: string): ContentCategory {
  if (kind === 'html') return 'html';
  if (kind === 'svg') return 'svg';
  return classifyContentCategory(lang);
}

/** Safely parse complete JSON arguments from `argsRaw` when `PartialArguments` is unavailable. */
function parseRawArgsObject(argsRaw: string | undefined): Record<string, unknown> | null {
  if (typeof argsRaw !== 'string' || argsRaw.trim().length === 0) return null;
  try {
    const parsed = JSON.parse(argsRaw) as unknown;
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Extract a concise error message from a failed `render_artifact` tool result. */
function extractErrorMessage(block: ToolCallSlotProps['block']): string | undefined {
  if (Array.isArray(block.content)) {
    for (const part of block.content) {
      if (part.type === 'text' && typeof part.text === 'string' && part.text.trim().length > 0) {
        return part.text.trim().slice(0, 160);
      }
    }
  }
  if (typeof block.error?.reason === 'string' && block.error.reason.trim().length > 0) {
    return block.error.reason.trim().slice(0, 160);
  }
  if (typeof block.error?.code === 'string' && block.error.code.length > 0) {
    return block.error.code;
  }
  return undefined;
}

/** Create the React component registered into `tool.call.toolview` under `key: 'render_artifact'`. */
export function createArtifactToolViewComponent(env: ClientEnv) {
  const { React, config, t, artifacts, openArtifact } = env;
  const h = React.createElement;
  const autoOpenedCalls = new Set<string>();

  return function ArtifactToolView(props: ToolCallSlotProps): unknown {
    const { phase, block, callId, sessionId } = props;
    const isPreparing = phase === 'preparing';
    const isError = phase === 'result' && block.isError === true;
    const promoted = env.isArtifactNodePromoted?.() === true;

    // Remember whether this call was ever observed preparing (live) vs replayed from history.
    const sawPreparingRef = React.useRef<boolean>(false);
    if (isPreparing) {
      sawPreparingRef.current = true;
    }

    // Read top-level fields lazily through DSH's PartialArguments during every phase so
    // streaming updates trigger automatic re-publication when title/kind/content length moves.
    const argsView = block.args;
    const rawArgsText = block.kind === 'tool-result' ? block.call?.argsRaw : block.argsRaw;
    const parsedFallback = !isPreparing ? parseRawArgsObject(rawArgsText) : null;

    const rawKind =
      argsView?.text?.('kind') ?? (typeof parsedFallback?.['kind'] === 'string' ? parsedFallback['kind'] : undefined);
    const kind = normalizeKind(rawKind);

    const rawLang =
      argsView?.text?.('lang') ?? (typeof parsedFallback?.['lang'] === 'string' ? parsedFallback['lang'] : undefined);
    const lang =
      kind === 'html'
        ? 'html'
        : kind === 'svg'
          ? 'svg'
          : rawLang !== undefined && rawLang.trim().length > 0
            ? rawLang.trim().toLowerCase()
            : 'text';

    const category = categoryForArtifact(kind, lang);

    const rawTitle =
      argsView?.text?.('title') ??
      (typeof parsedFallback?.['title'] === 'string' ? parsedFallback['title'] : undefined);
    const trimmedTitle = rawTitle?.trim() ?? '';
    const title =
      trimmedTitle.length > 0
        ? trimmedTitle
        : isPreparing
          ? t('generatingDocument')
          : fallbackDocumentTitle(env, category, lang);

    // During `preparing`, measure streamed content length in 256-char steps without copying text.
    const streamingBytes = isPreparing ? argsView?.stringLength?.('content', { step: 256 }) : undefined;

    const content = !isPreparing
      ? (argsView?.text?.('content') ??
        (typeof parsedFallback?.['content'] === 'string' ? parsedFallback['content'] : ''))
      : '';

    const hasContent = content.length > 0;
    const artifactId = React.useMemo(
      () => (!isPreparing && hasContent ? computeArtifactId(kind, content, lang) : ''),
      [isPreparing, hasContent, kind, content, lang],
    );
    const callAddress = env.resolveCallAddress?.(sessionId, callId);
    const bytes = React.useMemo(() => (hasContent ? utf8ByteLength(content) : 0), [hasContent, content]);
    const lines = React.useMemo(() => (hasContent ? content.trim().split(/\r?\n/).length : 0), [hasContent, content]);

    // Hydrate durable tool-call content into ArtifactStore so historical sessions and
    // reloaded right-Sidebar tabs always find the exact artifact content.
    React.useEffect(() => {
      if (isPreparing || isError || !hasContent || artifactId.length === 0) return;
      const existing = callAddress !== undefined ? artifacts.getByAddress(callAddress) : artifacts.get(artifactId);
      if (existing === undefined || existing.code !== content || existing.title !== title) {
        artifacts.put({
          id: artifactId,
          address: callAddress,
          kind,
          lang,
          title,
          code: content,
          sessionId,
        });
      }
      // When the promoted Chat node is active, it owns live auto-open; otherwise handle it here.
      if (
        !promoted &&
        config.autoOpenArtifact &&
        config.enableWorkbench &&
        phase === 'result' &&
        sawPreparingRef.current &&
        !autoOpenedCalls.has(callId)
      ) {
        autoOpenedCalls.add(callId);
        openArtifact({
          id: artifactId,
          address: callAddress,
          kind,
          lang,
          title,
          code: content,
          sessionId,
          destination: 'sidebar',
        });
      }
    }, [
      isPreparing,
      isError,
      hasContent,
      artifactId,
      callAddress,
      kind,
      lang,
      title,
      content,
      sessionId,
      phase,
      callId,
      promoted,
    ]);

    const handleOpen = (): void => {
      if (!hasContent || artifactId.length === 0) return;
      openArtifact({
        id: artifactId,
        address: callAddress,
        kind,
        lang,
        title,
        code: content,
        sessionId,
        destination: 'sidebar',
      });
    };

    // When the promoted `dsh-renderer:artifact` Chat node renders the full Document Card
    // directly in the conversation stream, keep the process-group tool row compact so
    // expanding process details never duplicates a second oversized card.
    if (promoted) {
      if (isError) {
        const message = extractErrorMessage(block) ?? t('artifactError');
        return h(
          'div',
          { className: 'dshr-tool-receipt', 'data-dshr-state': 'error', role: 'alert' },
          renderIcon(React, iconForCategory(category), 14),
          h('span', { className: 'dshr-tool-receipt-title' }, `${title} · ${message}`),
        );
      }
      if (isPreparing || !hasContent) {
        const sizeLabel =
          streamingBytes !== undefined && streamingBytes > 0 ? ` · ${formatByteSize(streamingBytes)}` : '';
        return h(
          'div',
          { className: 'dshr-tool-receipt', 'data-dshr-state': 'streaming', role: 'status' },
          renderIcon(React, iconForCategory(category), 14),
          h('span', { className: 'dshr-tool-receipt-title' }, `${title}${sizeLabel}`),
        );
      }
      return h(
        'button',
        {
          type: 'button',
          className: 'dshr-tool-receipt',
          'data-dshr-state': 'ready',
          title: t('openDocumentNamed', { title }),
          'aria-label': t('openDocumentNamed', { title }),
          onClick: handleOpen,
        },
        renderIcon(React, iconForCategory(category), 14),
        h('span', { className: 'dshr-tool-receipt-title' }, `${title} · ${formatByteSize(bytes)}`),
        h('span', { className: 'dshr-tool-receipt-action' }, t('artifactReceiptOpen')),
      );
    }

    if (isError) {
      return renderDocumentCard(env, {
        state: 'error',
        category,
        lang,
        title,
        errorMessage: extractErrorMessage(block),
      });
    }

    if (isPreparing || !hasContent) {
      return renderDocumentCard(env, {
        state: 'streaming',
        category,
        lang,
        title,
        bytes: streamingBytes,
      });
    }

    return renderDocumentCard(env, {
      state: 'ready',
      category,
      lang,
      title,
      lines,
      bytes,
      onOpen: handleOpen,
    });
  };
}
