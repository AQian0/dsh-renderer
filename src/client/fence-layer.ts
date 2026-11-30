/**
 * `conversation.chat.markdown.fence` HOC layer for `html`, `htm`, and `svg`.
 *
 * Follows DSH's native code-block visual grammar:
 * - While `streaming === true`, renders `children` verbatim (no partial-markup flicker).
 * - Root element has `margin: 0` and inherits DSH's 16px card radius and hairline border.
 * - Header combines subtle monospace language label, segmented Preview/Code switch,
 *   and borderless ghost icon buttons (workbench, fullscreen, download).
 *
 * @module dsh-renderer/client/fence-layer
 */

import { utf8ByteLength } from '../shared/sanitize.ts';
import { renderIcon } from './icons.ts';
import { createHtmlSandboxComponent, downloadTextFile } from './sandbox.ts';
import { createSvgViewerComponent } from './svg-view.ts';
import type { ClientEnv, FenceSlotProps, ReactRuntime } from './types.ts';

let fenceInstanceSeq = 0;

/**
 * DSH's Shiki fence alias map (`FenceCodeBlock`) includes `xml` and `html`
 * grammars, but omits `svg` and `htm` aliases. In `conversation.chat.markdown.fence`,
 * `ui-renderer` wraps the owner's `<FenceCodeBlock>` inside `<HocContentBoundary>`,
 * so we walk down at most 3 React element levels to clone the `<FenceCodeBlock>`
 * with the canonical Shiki language (`xml` / `html`) while preserving boundaries
 * and importing zero internal DSH UI packages.
 */
function rewriteFenceLang(
  React: ReactRuntime,
  node: unknown,
  fromLang: string,
  toLang: string,
  depth: number,
): unknown {
  if (
    typeof React.isValidElement !== 'function' ||
    typeof React.cloneElement !== 'function' ||
    !React.isValidElement(node)
  ) {
    return node;
  }
  const nodeProps = node.props;
  if (nodeProps !== undefined && nodeProps['lang'] === fromLang) {
    return React.cloneElement(node, { lang: toLang });
  }
  if (depth <= 0 || nodeProps === undefined || nodeProps['children'] === undefined) {
    return node;
  }
  const nextChild = rewriteFenceLang(React, nodeProps['children'], fromLang, toLang, depth - 1);
  if (nextChild === nodeProps['children']) {
    return node;
  }
  return React.cloneElement(node, { children: nextChild });
}

function resolveHighlightedCodeChildren(React: ReactRuntime, lang: string, children: unknown): unknown {
  const shikiAlias = lang === 'svg' ? 'xml' : lang === 'htm' ? 'html' : undefined;
  if (shikiAlias === undefined) return children;
  return rewriteFenceLang(React, children, lang, shikiAlias, 3);
}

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

  return function VisualFenceLayer(props: FenceSlotProps): unknown {
    const isSvg = props.lang === 'svg';
    const [view, setView] = React.useState<'preview' | 'code'>(config.defaultView);
    const [mountedPreview, setMountedPreview] = React.useState<boolean>(config.defaultView === 'preview');
    const [mountedCode, setMountedCode] = React.useState<boolean>(config.defaultView === 'code');
    const [runtimeError, setRuntimeError] = React.useState<string | null>(null);
    const instanceIdRef = React.useRef<string | null>(null);
    if (instanceIdRef.current === null) {
      instanceIdRef.current = `fence-${++fenceInstanceSeq}`;
    }

    const selectView = (next: 'preview' | 'code'): void => {
      if (next === 'preview' && !mountedPreview) setMountedPreview(true);
      if (next === 'code' && !mountedCode) setMountedCode(true);
      setView(next);
    };

    const highlightedChildren = resolveHighlightedCodeChildren(React, props.lang, props.children);

    // Never mount sandboxes while the assistant is still streaming tokens.
    if (props.streaming) {
      return highlightedChildren ?? null;
    }

    const oversize = utf8ByteLength(props.code) > config.maxContentBytes;
    if (oversize) {
      return h(
        'div',
        { className: 'dshr-card', 'data-dshr-oversize': 'true' },
        h('div', { className: 'dshr-notice' }, t('oversizeNotice')),
        h('div', { className: 'dshr-code-wrap' }, highlightedChildren),
      );
    }

    const kind: 'html' | 'svg' = isSvg ? 'svg' : 'html';
    const title = deriveArtifactTitle(props.lang, props.code, props.meta);

    const handleDownload = (): void => {
      const ext = isSvg ? 'svg' : 'html';
      const mime = isSvg ? 'image/svg+xml;charset=utf-8' : 'text/html;charset=utf-8';
      downloadTextFile(`preview.${ext}`, props.code, mime);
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
              highlightedChildren,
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
