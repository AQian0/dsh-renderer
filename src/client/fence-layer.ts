/**
 * `conversation.chat.markdown.fence` HOC layer for `html` and `svg`.
 *
 * Follows DSH's native visual grammar:
 * - While `streaming === true`, renders `children` verbatim (no partial-markup flicker).
 * - When an HTML fence is complex (full webpage, interactive app, heavy layout/scripts)
 *   and `complexHtmlToSidebar` is enabled, renders a compact DSH-native Document Expand
 *   Card (matching DSH Plan/Deliverable cards and Antigravity artifact cards) that opens
 *   the artifact in the right Sidebar workbench on click.
 * - Simple HTML snippets and SVG fences render inline inside a single-header DSH card
 *   with segmented Preview/Code switch, Shiki highlighting, and Workbench/Fullscreen/Download.
 *
 * @module dsh-renderer/client/fence-layer
 */

import {
  analyzeHtmlComplexity,
  computeArtifactId,
  deriveHtmlDocumentTitle,
  formatByteSize,
} from '../shared/html-complexity.ts';
import { utf8ByteLength } from '../shared/sanitize.ts';
import { copyTextToClipboard, createHighlightedCodeViewComponent } from './code-view.ts';
import { renderIcon } from './icons.ts';
import { createHtmlSandboxComponent, downloadTextFile } from './sandbox.ts';
import { createSvgViewerComponent } from './svg-view.ts';
import type { ClientEnv, FenceSlotProps } from './types.ts';

let fenceInstanceSeq = 0;

/** Create the HOC component registered into `conversation.chat.markdown.fence`. */
export function createFenceLayerComponent(env: ClientEnv) {
  const { React, config, t, artifacts, openArtifact } = env;
  const h = React.createElement;
  const HtmlSandbox = createHtmlSandboxComponent(env);
  const SvgViewer = createSvgViewerComponent(env);
  const HighlightedCodeView = createHighlightedCodeViewComponent(env);

  return function VisualFenceLayer(props: FenceSlotProps): unknown {
    const isSvg = props.lang === 'svg';
    const kind: 'html' | 'svg' = isSvg ? 'svg' : 'html';
    const [view, setView] = React.useState<'preview' | 'code'>(config.defaultView);
    const [mountedPreview, setMountedPreview] = React.useState<boolean>(config.defaultView === 'preview');
    const [mountedCode, setMountedCode] = React.useState<boolean>(config.defaultView === 'code');
    const [wrapped, setWrapped] = React.useState<boolean>(true);
    const [copied, setCopied] = React.useState<boolean>(false);
    const [runtimeError, setRuntimeError] = React.useState<string | null>(null);
    const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const instanceIdRef = React.useRef<string | null>(null);
    if (instanceIdRef.current === null) {
      instanceIdRef.current = `fence-${++fenceInstanceSeq}`;
    }

    const complexity = React.useMemo(
      () => (!isSvg && !props.streaming ? analyzeHtmlComplexity(props.code, props.meta) : null),
      [isSvg, props.streaming, props.code, props.meta],
    );
    const useDocumentCard = !isSvg && !props.streaming && config.complexHtmlToSidebar && complexity?.isComplex === true;

    const artifactId = React.useMemo(
      () => (props.streaming ? '' : computeArtifactId(kind, props.code)),
      [props.streaming, kind, props.code],
    );
    const title = React.useMemo(
      () =>
        deriveHtmlDocumentTitle(props.code, props.meta, useDocumentCard ? t('htmlDocument') : isSvg ? 'svg' : 'html'),
      [props.code, props.meta, useDocumentCard, isSvg],
    );

    // Pre-hydrate settled complex HTML documents into ArtifactStore so restored right-Sidebar
    // tabs reconnect automatically after a page reload.
    React.useEffect(() => {
      if (!useDocumentCard || artifactId.length === 0) return;
      if (utf8ByteLength(props.code) > config.maxContentBytes) return;
      const existing = artifacts.get(artifactId);
      if (existing !== undefined && existing.code === props.code && existing.title === title) return;
      artifacts.put({
        id: artifactId,
        kind,
        title,
        code: props.code,
        sessionId: props.sessionId,
      });
    }, [useDocumentCard, artifactId, kind, title, props.code, props.sessionId]);

    React.useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      };
    }, []);

    const selectView = (next: 'preview' | 'code'): void => {
      if (next === 'preview' && !mountedPreview) setMountedPreview(true);
      if (next === 'code' && !mountedCode) setMountedCode(true);
      setView(next);
    };

    // Never mount sandboxes or collapse into a document card while still streaming tokens.
    if (props.streaming) {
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
        title,
        code: props.code,
        sessionId: props.sessionId,
        destination,
      });
    };

    // Complex HTML renders as a compact DSH-native Document Expand Card in the Chat stream.
    if (useDocumentCard && complexity !== null) {
      const metaSummary = t('docMeta', {
        lines: complexity.metrics.lines,
        size: formatByteSize(complexity.metrics.bytes),
      });
      return h(
        'div',
        { className: 'dshr-doc-card', 'data-dshr-document-card': 'html' },
        h('button', {
          type: 'button',
          className: 'dshr-doc-hit',
          title: t('openDocumentNamed', { title }),
          'aria-label': t('openDocumentNamed', { title }),
          onClick: () => handleOpen('sidebar'),
        }),
        h('span', { className: 'dshr-doc-icon', 'aria-hidden': true }, renderIcon(React, 'htmlDoc', 20)),
        h(
          'div',
          { className: 'dshr-doc-details' },
          h('span', { className: 'dshr-doc-title' }, title),
          h('span', { className: 'dshr-doc-meta' }, metaSummary),
        ),
        h(
          'div',
          { className: 'dshr-doc-actions' },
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
          h(
            'span',
            { className: 'dshr-doc-open', 'aria-hidden': true },
            renderIcon(React, 'sidebar', 14),
            h('span', null, t('openDocument')),
          ),
        ),
      );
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
