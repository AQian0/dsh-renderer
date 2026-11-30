/**
 * Non-destructive `conversation.chat.turnTail` fallback rendering inline
 * `data:image/*` URIs, raw `<img>` tags, and raw `<svg>` fragments emitted in
 * Assistant prose outside code fences.
 *
 * @module dsh-renderer/client/turn-media
 */

import { computeArtifactId } from '../shared/content-complexity.ts';
import { extractFallbackMedia, type ExtractedMediaItem } from '../shared/media-extractor.ts';
import { renderIcon } from './icons.ts';
import type { ChatSnapshotLike, ClientEnv, TurnTailSlotProps } from './types.ts';

/** Select combined settled Assistant text for one completed Turn. */
function selectTurnAssistantText(snapshot: ChatSnapshotLike, turnNumber: number | undefined): string {
  if (turnNumber === undefined) return '';
  const keys = snapshot.locations?.getTurn?.(turnNumber);
  if (!Array.isArray(keys) || keys.length === 0) return '';
  const chunks: string[] = [];
  for (const key of keys) {
    const node = snapshot.nodes?.get?.(key);
    if (node?.kind !== 'assistant-step') continue;
    const blocks = node.data?.blocks;
    if (!Array.isArray(blocks)) continue;
    for (const block of blocks) {
      if (block.kind === 'text' && typeof block.text === 'string' && block.text.length > 0) {
        chunks.push(block.text);
      }
    }
  }
  return chunks.join('\n\n');
}

/** Create the React component registered into `conversation.chat.turnTail`. */
export function createTurnMediaComponent(env: ClientEnv) {
  const { React, config, t, openArtifact } = env;
  const h = React.createElement;

  function MediaThumb(props: {
    readonly item: ExtractedMediaItem;
    readonly onInspect: (item: ExtractedMediaItem, resolvedUrl: string) => void;
  }): unknown {
    const [svgUrl, setSvgUrl] = React.useState<string | null>(null);
    const [failed, setFailed] = React.useState(false);

    React.useEffect(() => {
      setFailed(false);
      if (props.item.kind !== 'svg') {
        setSvgUrl(null);
        return;
      }
      if (typeof Blob === 'undefined' || typeof URL === 'undefined') return;
      const url = URL.createObjectURL(new Blob([props.item.source], { type: 'image/svg+xml;charset=utf-8' }));
      setSvgUrl(url);
      return () => {
        URL.revokeObjectURL(url);
      };
    }, [props.item.kind, props.item.source]);

    const src = props.item.kind === 'svg' ? svgUrl : props.item.source;
    if (src === null || failed) return null;

    return h(
      'button',
      {
        type: 'button',
        className: 'dshr-turn-media-thumb',
        title: `${t('openImage')}: ${props.item.alt}`,
        onClick: () => props.onInspect(props.item, src),
      },
      h('img', {
        className: 'dshr-turn-media-img',
        src,
        alt: props.item.alt,
        loading: 'lazy',
        decoding: 'async',
        referrerPolicy: 'no-referrer',
        onError: () => setFailed(true),
      }),
      h('span', { className: 'dshr-turn-media-caption' }, props.item.alt),
    );
  }

  return function TurnMediaFallback(props: TurnTailSlotProps): unknown {
    const [lightbox, setLightbox] = React.useState<{ readonly src: string; readonly alt: string } | null>(null);
    const turnNumber = props.turn?.turn;
    const text =
      typeof props.useChat === 'function'
        ? props.useChat((snapshot) => selectTurnAssistantText(snapshot, turnNumber))
        : '';

    const items = React.useMemo(() => extractFallbackMedia(text, { maxContentBytes: config.maxContentBytes }), [text]);

    React.useEffect(() => {
      if (lightbox === null || typeof window === 'undefined') return;
      const onKey = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') setLightbox(null);
      };
      window.addEventListener('keydown', onKey);
      return () => {
        window.removeEventListener('keydown', onKey);
      };
    }, [lightbox]);

    if (items.length === 0) return null;

    const handleInspect = (item: ExtractedMediaItem, resolvedUrl: string): void => {
      if (item.kind === 'svg') {
        openArtifact({
          id: computeArtifactId('svg', item.source, 'svg'),
          kind: 'svg',
          lang: 'svg',
          title: item.alt,
          code: item.source,
          sessionId: props.sessionId,
          destination: config.enableWorkbench ? 'sidebar' : 'modal',
        });
        return;
      }
      setLightbox({ src: resolvedUrl, alt: item.alt });
    };

    return h(
      'div',
      { className: 'dshr-turn-media', 'data-dshr-turn-media': 'true' },
      h('div', { className: 'dshr-turn-media-header' }, t('turnMediaHeading')),
      h(
        'div',
        { className: 'dshr-turn-media-grid' },
        ...items.map((item) => h(MediaThumb, { key: item.key, item, onInspect: handleInspect })),
      ),
      lightbox !== null
        ? h(
            'div',
            {
              className: 'dshr-modal-backdrop',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': lightbox.alt,
              onClick: (event: MouseEvent) => {
                if (event.target === event.currentTarget) setLightbox(null);
              },
            },
            h(
              'div',
              { className: 'dshr-modal-panel' },
              h(
                'div',
                { className: 'dshr-toolbar' },
                h('span', { className: 'dshr-lang' }, lightbox.alt),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dshr-icon-btn',
                    title: t('close'),
                    'aria-label': t('close'),
                    onClick: () => setLightbox(null),
                  },
                  renderIcon(React, 'close', 14),
                ),
              ),
              h(
                'div',
                { className: 'dshr-workbench-body', style: { padding: '16px' } },
                h('img', {
                  className: 'dshr-lightbox-img',
                  src: lightbox.src,
                  alt: lightbox.alt,
                  referrerPolicy: 'no-referrer',
                }),
              ),
            ),
          )
        : null,
    );
  };
}
