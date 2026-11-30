/**
 * `conversation.chat.markdown.fence` HOC layers:
 *
 * 1. `createFenceLayerComponent` (keyed `html` / `svg`):
 *    - While `streaming === true`, renders `children` verbatim (no partial-markup flicker).
 *    - When the HTML or SVG fence is complex and `complexContentToSidebar` is enabled,
 *      renders a compact DSH-native Document Expand Card that opens in the right Sidebar.
 *    - Otherwise renders inline inside a single-header DSH preview card.
 *
 * 2. `createComplexOverflowLayerComponent` (wildcard layer for all other languages):
 *    - Passes streaming, handled visual languages, and ordinary/short code blocks through
 *      untouched (`props.children`).
 *    - Collapses overly complex or long code, Markdown, structured-data, and diff fences
 *      into the same DSH-native Document Expand Card that opens in the right Sidebar.
 *
 * @module dsh-renderer/client/fence-layer
 */

import {
  analyzeFenceComplexity,
  computeArtifactId,
  deriveFenceDocumentTitle,
  formatByteSize,
  formatFenceLanguageLabel,
  type ContentCategory,
  type ContentComplexityAnalysis,
} from '../shared/content-complexity.ts';
import type { ArtifactKind } from '../shared/sandbox-core.ts';
import { utf8ByteLength } from '../shared/sanitize.ts';
import { copyTextToClipboard, createHighlightedCodeViewComponent } from './code-view.ts';
import { renderIcon, type IconName } from './icons.ts';
import { createHtmlSandboxComponent, downloadTextFile } from './sandbox.ts';
import { createSvgViewerComponent } from './svg-view.ts';
import type { ClientEnv, FenceSlotProps } from './types.ts';

let fenceInstanceSeq = 0;

/** Choose the localized document-type label shown in the Document Expand Card metadata row. */
function documentTypeLabel(env: ClientEnv, category: ContentCategory, lang: string): string {
  if (category === 'html') return env.t('htmlDocument');
  if (category === 'svg') return env.t('svgDocument');
  if (category === 'markdown') return env.t('markdownDocument');
  return formatFenceLanguageLabel(lang);
}

/** Choose the fallback title when neither fence metadata nor source content provides one. */
function fallbackDocumentTitle(env: ClientEnv, category: ContentCategory, lang: string): string {
  if (category === 'html') return env.t('htmlDocument');
  if (category === 'svg') return env.t('svgDocument');
  if (category === 'markdown') return env.t('markdownDocument');
  return env.t('codeDocument', { lang: formatFenceLanguageLabel(lang) });
}

/** Choose the 20x20 document sheet icon for a Document Expand Card category. */
function iconForCategory(category: ContentCategory): IconName {
  if (category === 'html') return 'htmlDoc';
  if (category === 'svg') return 'svgDoc';
  if (category === 'markdown') return 'textDoc';
  return 'codeDoc';
}

/** Shared DSH-native Document Expand Card rendered in Chat for complex content. */
function renderDocumentExpandCard(
  env: ClientEnv,
  options: {
    readonly category: ContentCategory;
    readonly lang: string;
    readonly title: string;
    readonly analysis: ContentComplexityAnalysis;
    readonly copied: boolean;
    readonly onCopy: () => void;
    readonly onOpen: () => void;
  },
): unknown {
  const { React, t } = env;
  const h = React.createElement;
  const typeLabel = documentTypeLabel(env, options.category, options.lang);
  const metaSummary = t('docMeta', {
    type: typeLabel,
    lines: options.analysis.metrics.lines,
    size: formatByteSize(options.analysis.metrics.bytes),
  });

  return h(
    'div',
    {
      className: 'dshr-doc-card',
      'data-dshr-document-card': options.category,
      'data-dshr-lang': options.lang,
    },
    h('button', {
      type: 'button',
      className: 'dshr-doc-hit',
      title: t('openDocumentNamed', { title: options.title }),
      'aria-label': t('openDocumentNamed', { title: options.title }),
      onClick: options.onOpen,
    }),
    h(
      'span',
      { className: 'dshr-doc-icon', 'aria-hidden': true },
      renderIcon(React, iconForCategory(options.category), 20),
    ),
    h(
      'div',
      { className: 'dshr-doc-details' },
      h('span', { className: 'dshr-doc-title' }, options.title),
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
          title: options.copied ? t('copied') : t('copy'),
          'aria-label': options.copied ? t('copied') : t('copy'),
          onClick: options.onCopy,
        },
        renderIcon(React, options.copied ? 'check' : 'copy', 14),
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

/** Create the HOC component registered into `conversation.chat.markdown.fence` for `html` and `svg`. */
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
      () => (!props.streaming ? analyzeFenceComplexity(kind, props.code, props.meta) : null),
      [kind, props.streaming, props.code, props.meta],
    );
    const useDocumentCard = !props.streaming && config.complexContentToSidebar && complexity?.isComplex === true;

    const artifactId = React.useMemo(
      () => (props.streaming ? '' : computeArtifactId(kind, props.code, kind)),
      [props.streaming, kind, props.code],
    );
    const title = React.useMemo(
      () =>
        deriveFenceDocumentTitle(
          kind,
          props.code,
          props.meta,
          useDocumentCard ? fallbackDocumentTitle(env, kind, kind) : kind,
        ),
      [kind, props.code, props.meta, useDocumentCard],
    );

    // Pre-hydrate settled complex artifacts into ArtifactStore so restored right-Sidebar
    // tabs reconnect automatically after a page reload.
    React.useEffect(() => {
      if (!useDocumentCard || artifactId.length === 0) return;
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
        lang: kind,
        title,
        code: props.code,
        sessionId: props.sessionId,
        destination,
      });
    };

    // Complex HTML or SVG renders as a compact DSH-native Document Expand Card in the Chat stream.
    if (useDocumentCard && complexity !== null) {
      return renderDocumentExpandCard(env, {
        category: complexity.category,
        lang: kind,
        title,
        analysis: complexity,
        copied,
        onCopy: handleCopy,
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
    const skipForVisualLayer = handledVisualLangs.has(normalizedLang);
    const [copied, setCopied] = React.useState<boolean>(false);
    const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    const complexity = React.useMemo(
      () =>
        !skipForVisualLayer && !props.streaming && config.complexContentToSidebar
          ? analyzeFenceComplexity(normalizedLang, props.code, props.meta)
          : null,
      [skipForVisualLayer, props.streaming, normalizedLang, props.code, props.meta],
    );

    const artifactKind: ArtifactKind = normalizedLang === 'html' ? 'html' : normalizedLang === 'svg' ? 'svg' : 'code';

    const shouldCollapse =
      complexity !== null && complexity.isComplex && utf8ByteLength(props.code) <= config.maxContentBytes;

    const artifactId = React.useMemo(
      () => (shouldCollapse ? computeArtifactId(artifactKind, props.code, normalizedLang) : ''),
      [shouldCollapse, artifactKind, props.code, normalizedLang],
    );

    const title = React.useMemo(
      () =>
        shouldCollapse && complexity !== null
          ? deriveFenceDocumentTitle(
              normalizedLang,
              props.code,
              props.meta,
              fallbackDocumentTitle(env, complexity.category, normalizedLang),
            )
          : '',
      [shouldCollapse, complexity, normalizedLang, props.code, props.meta],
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

    React.useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      };
    }, []);

    if (skipForVisualLayer || props.streaming || !shouldCollapse || complexity === null) {
      return props.children ?? null;
    }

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

    const handleOpen = (): void => {
      openArtifact({
        id: artifactId,
        kind: artifactKind,
        lang: normalizedLang,
        title,
        code: props.code,
        sessionId: props.sessionId,
        destination: 'sidebar',
      });
    };

    return renderDocumentExpandCard(env, {
      category: complexity.category,
      lang: normalizedLang || 'text',
      title,
      analysis: complexity,
      copied,
      onCopy: handleCopy,
      onOpen: handleOpen,
    });
  };
}
