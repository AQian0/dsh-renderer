/**
 * `conversation.chat.markdown.fence` HOC layer for `html`, `htm`, and `svg`.
 *
 * Follows DSH's Chat fence contract:
 * - While `streaming === true`, renders `children` verbatim (no partial-markup flicker).
 * - Root element has `margin: 0`.
 * - Content-dependent failures gracefully keep the source code accessible.
 *
 * @module dsh-renderer/client/fence-layer
 */

import { utf8ByteLength } from '../shared/sanitize.ts';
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
  return lang === 'svg' ? 'SVG Preview' : 'HTML Preview';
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
    const [interactive, setInteractive] = React.useState<boolean>(!isSvg && config.htmlInteractiveMode === 'auto');
    const [runtimeError, setRuntimeError] = React.useState<string | null>(null);
    const instanceIdRef = React.useRef<string | null>(null);
    if (instanceIdRef.current === null) {
      instanceIdRef.current = `fence-${++fenceInstanceSeq}`;
    }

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
    const canToggleInteractive = !isSvg && config.htmlInteractiveMode !== 'off';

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
        interactive: !isSvg && interactive,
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
          !isSvg
            ? h(
                'span',
                {
                  className: interactive ? 'dshr-badge dshr-badge-interactive' : 'dshr-badge',
                },
                interactive ? t('interactiveBadge') : t('staticBadge'),
              )
            : null,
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
                onClick: () => setView('preview'),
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
                onClick: () => setView('code'),
              },
              t('code'),
            ),
          ),
        ),
        h(
          'div',
          { className: 'dshr-toolbar-group' },
          canToggleInteractive && view === 'preview'
            ? h(
                'button',
                {
                  type: 'button',
                  className: interactive ? 'dshr-btn' : 'dshr-btn dshr-btn-accent',
                  onClick: () => {
                    setRuntimeError(null);
                    setInteractive((prev) => !prev);
                  },
                },
                interactive ? t('disableInteractive') : t('enableInteractive'),
              )
            : null,
          config.enableWorkbench
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dshr-btn',
                  onClick: () => handleOpen('sidebar'),
                },
                t('openWorkbench'),
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'dshr-btn',
              onClick: () => handleOpen('modal'),
            },
            t('fullscreen'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dshr-btn',
              onClick: handleDownload,
            },
            t('download'),
          ),
        ),
      ),
      h(
        'div',
        { className: 'dshr-body' },
        view === 'code'
          ? h('div', { className: 'dshr-code-wrap' }, props.children)
          : isSvg
            ? h(SvgViewer, {
                code: props.code,
                maxHeight: config.inlineMaxHeight,
              })
            : h(HtmlSandbox, {
                sandboxId: instanceIdRef.current,
                code: props.code,
                interactive,
                maxHeight: config.inlineMaxHeight,
                onRuntimeError: setRuntimeError,
              }),
        runtimeError !== null && view === 'preview'
          ? h('div', { className: 'dshr-error', role: 'alert' }, `${t('runtimeError')}: ${runtimeError}`)
          : null,
      ),
    );
  };
}
