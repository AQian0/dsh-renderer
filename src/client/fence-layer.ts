/**
 * `conversation.chat.markdown.fence` HOC layers:
 *
 * 1. `createFenceLayerComponent` (keyed `html` / `svg`):
 *    - While `streaming === true`, collapses early into a live "Generating…" Document Card
 *      as soon as full-document / large-canvas / explicit-sidebar / complexity signals appear;
 *      lightweight snippets stream inline verbatim without flicker.
 *    - Once settled, complex HTML/SVG renders as a clickable DSH Document Card opening in
 *      the right Sidebar; simple HTML/SVG renders inline inside a single-header DSH card.
 *
 * 2. `createComplexOverflowLayerComponent` (wildcard layer for all other languages):
 *    - Passes handled visual languages and ordinary/short code blocks through untouched.
 *    - Collapses overly complex or long code, Markdown, structured-data, and diff fences
 *      (including mid-stream early collapse) into the same DSH Document Card.
 *
 * @module dsh-renderer/client/fence-layer
 */

import {
  analyzeFenceComplexity,
  classifyContentCategory,
  computeArtifactId,
  deriveFenceDocumentTitle,
  resolveVisualFenceKind,
  shouldCollapseWhileStreaming,
} from '../shared/content-complexity.ts';
import type { ArtifactKind } from '../shared/sandbox-core.ts';
import { utf8ByteLength } from '../shared/sanitize.ts';
import { copyTextToClipboard, createHighlightedCodeViewComponent } from './code-view.ts';
import { fallbackDocumentTitle, renderDocumentCard } from './document-card.ts';
import { renderIcon } from './icons.ts';
import { createHtmlSandboxComponent, downloadTextFile } from './sandbox.ts';
import { createSvgViewerComponent } from './svg-view.ts';
import type { ClientEnv, FenceSlotProps } from './types.ts';

let fenceInstanceSeq = 0;

/** Count non-empty lines quickly for live streaming progress readouts. */
function countLines(code: string): number {
  const trimmed = code.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\r?\n/).length;
}

/** Create the HOC component registered into `conversation.chat.markdown.fence` for `html` and `svg`. */
export function createFenceLayerComponent(env: ClientEnv) {
  const { React, config, t, artifacts, openArtifact } = env;
  const h = React.createElement;
  const HtmlSandbox = createHtmlSandboxComponent(env);
  const SvgViewer = createSvgViewerComponent(env);
  const HighlightedCodeView = createHighlightedCodeViewComponent(env);

  return function VisualFenceLayer(props: FenceSlotProps): unknown {
    const resolvedKind = resolveVisualFenceKind(props.lang, props.code);
    const isVisual = resolvedKind !== null;
    const isSvg = resolvedKind === 'svg';
    const kind: 'html' | 'svg' = isSvg ? 'svg' : 'html';
    const [view, setView] = React.useState<'preview' | 'code'>(config.defaultView);
    const [mountedPreview, setMountedPreview] = React.useState<boolean>(config.defaultView === 'preview');
    const [mountedCode, setMountedCode] = React.useState<boolean>(config.defaultView === 'code');
    const [wrapped, setWrapped] = React.useState<boolean>(true);
    const [copied, setCopied] = React.useState<boolean>(false);
    const [runtimeError, setRuntimeError] = React.useState<string | null>(null);
    const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const collapsedDuringStreamRef = React.useRef<boolean>(false);
    const instanceIdRef = React.useRef<string | null>(null);
    if (instanceIdRef.current === null) {
      instanceIdRef.current = `fence-${++fenceInstanceSeq}`;
    }

    const streamingCollapse = React.useMemo(() => {
      if (!isVisual || !props.streaming || !config.complexContentToSidebar) return false;
      if (collapsedDuringStreamRef.current) return true;
      return shouldCollapseWhileStreaming(kind, props.code, props.meta);
    }, [isVisual, props.streaming, kind, props.code, props.meta]);
    if (streamingCollapse) {
      collapsedDuringStreamRef.current = true;
    } else if (!props.streaming) {
      collapsedDuringStreamRef.current = false;
    }

    const complexity = React.useMemo(
      () => (isVisual && !props.streaming ? analyzeFenceComplexity(kind, props.code, props.meta) : null),
      [isVisual, kind, props.streaming, props.code, props.meta],
    );
    const useDocumentCard =
      isVisual && !props.streaming && config.complexContentToSidebar && complexity?.isComplex === true;

    const artifactId = React.useMemo(
      () => (!isVisual || props.streaming ? '' : computeArtifactId(kind, props.code, kind)),
      [isVisual, props.streaming, kind, props.code],
    );
    const title = React.useMemo(
      () =>
        isVisual
          ? deriveFenceDocumentTitle(
              kind,
              props.code,
              props.meta,
              useDocumentCard || streamingCollapse ? fallbackDocumentTitle(env, kind, kind) : kind,
            )
          : props.lang,
      [isVisual, kind, props.lang, props.code, props.meta, useDocumentCard, streamingCollapse],
    );

    // Pre-hydrate settled complex artifacts into ArtifactStore so restored right-Sidebar
    // tabs reconnect automatically after a page reload.
    React.useEffect(() => {
      if (!isVisual || !useDocumentCard || artifactId.length === 0) return;
      if (utf8ByteLength(props.code) > config.maxContentBytes) return;
      const existing = artifacts.get(artifactId);
      if (existing !== undefined && existing.code === props.code && existing.title === title) return;
      artifacts.put({
        id: artifactId,
        kind,
        lang: kind,
        title,
        code: props.code,
        sessionId: props.sessionId,
      });
    }, [isVisual, useDocumentCard, artifactId, kind, title, props.code, props.sessionId]);

    React.useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      };
    }, []);

    // Plain XML (without a root `<svg>` element) passes through untouched to the default
    // code block or wildcard complexity layer.
    if (!isVisual) {
      return props.children ?? null;
    }

    const selectView = (next: 'preview' | 'code'): void => {
      if (next === 'preview' && !mountedPreview) setMountedPreview(true);
      if (next === 'code' && !mountedCode) setMountedCode(true);
      setView(next);
    };

    // During streaming: collapse complex documents immediately into a live progress card;
    // keep short/simple snippets in DSH's native streaming code block until settled.
    if (props.streaming) {
      if (streamingCollapse) {
        return renderDocumentCard(env, {
          state: 'streaming',
          category: kind,
          lang: kind,
          title,
          lines: countLines(props.code),
          bytes: utf8ByteLength(props.code),
        });
      }
      return props.children ?? null;
    }

    const oversize = utf8ByteLength(props.code) > config.maxContentBytes;
    if (oversize) {
      return h(
        'div',
        { className: 'dshr-card', 'data-dshr-oversize': 'true' },
        h('div', { className: 'dshr-notice' }, t('oversizeNotice')),
        h('div', { className: 'dshr-code-wrap' }, props.children),
      );
    }

    const handleDownload = (): void => {
      const ext = isSvg ? 'svg' : 'html';
      const mime = isSvg ? 'image/svg+xml;charset=utf-8' : 'text/html;charset=utf-8';
      downloadTextFile(`preview.${ext}`, props.code, mime);
    };

    const handleCopy = (): void => {
      void copyTextToClipboard(props.code).then((ok) => {
        if (!ok) return;
        setCopied(true);
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => {
          setCopied(false);
          copyTimerRef.current = null;
        }, 1200);
      });
    };

    const handleOpen = (destination: 'sidebar' | 'modal'): void => {
      openArtifact({
        id: artifactId,
        kind,
        lang: kind,
        title,
        code: props.code,
        sessionId: props.sessionId,
        destination,
      });
    };

    // Complex HTML or SVG renders as a compact DSH-native Document Expand Card in the Chat stream.
    if (useDocumentCard && complexity !== null) {
      return renderDocumentCard(env, {
        state: 'ready',
        category: complexity.category,
        lang: kind,
        title,
        lines: complexity.metrics.lines,
        bytes: complexity.metrics.bytes,
        onOpen: () => handleOpen('sidebar'),
      });
    }

    return h(
      'div',
      { className: 'dshr-card', 'data-dshr-fence': kind },
      h(
        'div',
        { className: 'dshr-toolbar' },
        h(
          'div',
          { className: 'dshr-toolbar-group' },
          h('span', { className: 'dshr-lang' }, props.lang),
          h(
            'div',
            { className: 'dshr-seg', role: 'tablist' },
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'dshr-seg-btn',
                'data-active': view === 'preview' ? 'true' : 'false',
                'aria-selected': view === 'preview',
                onClick: () => selectView('preview'),
              },
              t('preview'),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'dshr-seg-btn',
                'data-active': view === 'code' ? 'true' : 'false',
                'aria-selected': view === 'code',
                onClick: () => selectView('code'),
              },
              t('code'),
            ),
          ),
        ),
        h(
          'div',
          { className: 'dshr-actions' },
          view === 'code'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dshr-icon-btn',
                  title: t('wrap'),
                  'aria-label': t('wrap'),
                  'aria-pressed': wrapped,
                  onClick: () => setWrapped((prev) => !prev),
                },
                renderIcon(React, 'wrap', 14),
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'dshr-icon-btn',
              title: copied ? t('copied') : t('copy'),
              'aria-label': copied ? t('copied') : t('copy'),
              onClick: handleCopy,
            },
            renderIcon(React, copied ? 'check' : 'copy', 14),
          ),
          config.enableWorkbench
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dshr-icon-btn',
                  title: t('openWorkbench'),
                  'aria-label': t('openWorkbench'),
                  onClick: () => handleOpen('sidebar'),
                },
                renderIcon(React, 'sidebar', 14),
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'dshr-icon-btn',
              title: t('fullscreen'),
              'aria-label': t('fullscreen'),
              onClick: () => handleOpen('modal'),
            },
            renderIcon(React, 'expand', 14),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dshr-icon-btn',
              title: t('download'),
              'aria-label': t('download'),
              onClick: handleDownload,
            },
            renderIcon(React, 'download', 14),
          ),
        ),
      ),
      h(
        'div',
        { className: 'dshr-body' },
        mountedCode
          ? h(
              'div',
              {
                className: 'dshr-code-wrap',
                style: view === 'code' ? undefined : { display: 'none' },
              },
              h(HighlightedCodeView, {
                code: props.code,
                lang: kind,
                wrapped,
                maxHeight: config.inlineMaxHeight,
              }),
            )
          : null,
        mountedPreview
          ? h(
              'div',
              { style: view === 'preview' ? undefined : { display: 'none' } },
              isSvg
                ? h(SvgViewer, {
                    code: props.code,
                    maxHeight: config.inlineMaxHeight,
                  })
                : h(HtmlSandbox, {
                    sandboxId: instanceIdRef.current,
                    code: props.code,
                    maxHeight: config.inlineMaxHeight,
                    visible: view === 'preview',
                    onRuntimeError: setRuntimeError,
                  }),
            )
          : null,
        runtimeError !== null && view === 'preview'
          ? h('div', { className: 'dshr-error', role: 'alert' }, `${t('runtimeError')}: ${runtimeError}`)
          : null,
      ),
    );
  };
}

/**
 * Create the wildcard HOC component registered into `conversation.chat.markdown.fence`
 * to offload overly complex non-visual fences (code, Markdown, JSON/YAML, large diffs)
 * into a DSH-styled Document Expand Card that opens in the right Sidebar.
 */
export function createComplexOverflowLayerComponent(env: ClientEnv, handledVisualLangs: ReadonlySet<string>) {
  const { React, config, artifacts, openArtifact } = env;

  return function ComplexFenceOverflowLayer(props: FenceSlotProps): unknown {
    const normalizedLang = (props.lang ?? '').trim().toLowerCase();
    const resolvedVisualKind = resolveVisualFenceKind(normalizedLang, props.code);
    const skipForVisualLayer = resolvedVisualKind !== null && handledVisualLangs.has(resolvedVisualKind);
    const collapsedDuringStreamRef = React.useRef<boolean>(false);

    const streamingCollapse = React.useMemo(() => {
      if (skipForVisualLayer || !props.streaming || !config.complexContentToSidebar) return false;
      if (collapsedDuringStreamRef.current) return true;
      return shouldCollapseWhileStreaming(normalizedLang, props.code, props.meta);
    }, [skipForVisualLayer, props.streaming, normalizedLang, props.code, props.meta]);
    if (streamingCollapse) {
      collapsedDuringStreamRef.current = true;
    } else if (!props.streaming) {
      collapsedDuringStreamRef.current = false;
    }

    const complexity = React.useMemo(
      () =>
        !skipForVisualLayer && !props.streaming && config.complexContentToSidebar
          ? analyzeFenceComplexity(normalizedLang, props.code, props.meta)
          : null,
      [skipForVisualLayer, props.streaming, normalizedLang, props.code, props.meta],
    );

    const artifactKind: ArtifactKind = resolvedVisualKind ?? 'code';

    const shouldCollapse =
      complexity !== null && complexity.isComplex && utf8ByteLength(props.code) <= config.maxContentBytes;

    const category = complexity?.category ?? classifyContentCategory(normalizedLang, props.code);

    const artifactId = React.useMemo(
      () => (shouldCollapse ? computeArtifactId(artifactKind, props.code, normalizedLang) : ''),
      [shouldCollapse, artifactKind, props.code, normalizedLang],
    );

    const title = React.useMemo(
      () =>
        shouldCollapse || streamingCollapse
          ? deriveFenceDocumentTitle(
              normalizedLang,
              props.code,
              props.meta,
              fallbackDocumentTitle(env, category, normalizedLang),
            )
          : '',
      [shouldCollapse, streamingCollapse, normalizedLang, props.code, props.meta, category],
    );

    React.useEffect(() => {
      if (!shouldCollapse || artifactId.length === 0) return;
      const existing = artifacts.get(artifactId);
      if (existing !== undefined && existing.code === props.code && existing.title === title) return;
      artifacts.put({
        id: artifactId,
        kind: artifactKind,
        lang: normalizedLang,
        title,
        code: props.code,
        sessionId: props.sessionId,
      });
    }, [shouldCollapse, artifactId, artifactKind, normalizedLang, title, props.code, props.sessionId]);

    if (skipForVisualLayer) {
      return props.children ?? null;
    }

    if (props.streaming) {
      if (streamingCollapse) {
        return renderDocumentCard(env, {
          state: 'streaming',
          category,
          lang: normalizedLang || 'text',
          title,
          lines: countLines(props.code),
          bytes: utf8ByteLength(props.code),
        });
      }
      return props.children ?? null;
    }

    if (!shouldCollapse || complexity === null) {
      return props.children ?? null;
    }

    return renderDocumentCard(env, {
      state: 'ready',
      category: complexity.category,
      lang: normalizedLang || 'text',
      title,
      lines: complexity.metrics.lines,
      bytes: complexity.metrics.bytes,
      onOpen: () => {
        openArtifact({
          id: artifactId,
          kind: artifactKind,
          lang: normalizedLang,
          title,
          code: props.code,
          sessionId: props.sessionId,
          destination: 'sidebar',
        });
      },
    });
  };
}
