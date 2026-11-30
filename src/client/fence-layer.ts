/**
 * `conversation.chat.markdown.fence` HOC layer for `html` and `svg`.
 *
 * Follows DSH's native code-block visual grammar:
 * - While `streaming === true`, renders `children` verbatim (no partial-markup flicker).
 * - Root element has `margin: 0` and inherits DSH's 16px card radius and hairline border.
 * - Single clean header bar with language label, segmented Preview/Code switch,
 *   contextual Copy/Wrap icons in Code view, and Workbench/Fullscreen/Download actions.
 * - Code view uses our own zero-dependency tokenizer aligned to DSH's `--shiki-token-*`
 *   variables, avoiding any nested double-header or private React tree peeking.
 *
 * @module dsh-renderer/client/fence-layer
 */

import { utf8ByteLength } from '../shared/sanitize.ts';
import { copyTextToClipboard, createHighlightedCodeViewComponent } from './code-view.ts';
import { renderIcon } from './icons.ts';
import { createHtmlSandboxComponent, downloadTextFile } from './sandbox.ts';
import { createSvgViewerComponent } from './svg-view.ts';
import type { ClientEnv, FenceSlotProps } from './types.ts';

let fenceInstanceSeq = 0;

/** Derive a concise human-readable title from fence metadata or `<title>` tag. */
function deriveArtifactTitle(lang: string, code: string, meta?: string): string {
  const trimmedMeta = meta?.trim();
  if (trimmedMeta !== undefined && trimmedMeta.length > 0) {
    const titleAttr = /\btitle\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(trimmedMeta);
    const extracted = titleAttr?.[1] ?? titleAttr?.[2] ?? titleAttr?.[3];
    if (extracted !== undefined && extracted.length > 0) return extracted.slice(0, 60);
  }
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(code);
  const tagText = titleTag?.[1]?.trim();
  if (tagText !== undefined && tagText.length > 0) return tagText.slice(0, 60);
  return lang === 'svg' ? 'svg' : 'html';
}

/** Create the HOC component registered into `conversation.chat.markdown.fence`. */
export function createFenceLayerComponent(env: ClientEnv) {
  const { React, config, t, openArtifact } = env;
  const h = React.createElement;
  const HtmlSandbox = createHtmlSandboxComponent(env);
  const SvgViewer = createSvgViewerComponent(env);
  const HighlightedCodeView = createHighlightedCodeViewComponent(env);

  return function VisualFenceLayer(props: FenceSlotProps): unknown {
    const isSvg = props.lang === 'svg';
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

    // Never mount sandboxes while the assistant is still streaming tokens.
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

    const kind: 'html' | 'svg' = isSvg ? 'svg' : 'html';
    const title = deriveArtifactTitle(props.lang, props.code, props.meta);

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
        kind,
        title,
        code: props.code,
        sessionId: props.sessionId,
        destination,
      });
    };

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
