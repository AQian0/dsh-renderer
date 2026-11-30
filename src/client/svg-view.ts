/**
 * Safe static SVG viewer rendered through an `<img>` Blob URL.
 *
 * Browsers strictly prohibit script execution and sub-resource fetches inside
 * `<img src="blob:...">` SVG documents, matching DSH's `ImageBody` security model
 * while preserving crisp vector scaling and floating zoom controls.
 *
 * @module dsh-renderer/client/svg-view
 */

import { prepareSvgForImage } from '../shared/sanitize.ts';
import { renderIcon } from './icons.ts';
import type { ClientEnv } from './types.ts';

/** Props accepted by the SVG viewer component. */
export interface SvgViewerProps {
  readonly code: string;
  readonly maxHeight: number;
  readonly fillHeight?: boolean | undefined;
  readonly onInvalid?: (() => void) | undefined;
}

const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400] as const;

/** Create the React component rendering sanitized SVG inside an `<img>` Blob URL. */
export function createSvgViewerComponent(env: ClientEnv) {
  const { React, t } = env;
  const h = React.createElement;

  return function SvgViewer(props: SvgViewerProps): unknown {
    const [zoom, setZoom] = React.useState<number | 'fit'>('fit');
    const [checker, setChecker] = React.useState(false);
    const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
    const [loadError, setLoadError] = React.useState(false);

    const prepared = React.useMemo(() => prepareSvgForImage(props.code), [props.code]);

    React.useEffect(() => {
      setLoadError(false);
      if (prepared === null) {
        setBlobUrl(null);
        props.onInvalid?.();
        return;
      }
      if (typeof Blob === 'undefined' || typeof URL === 'undefined') {
        setBlobUrl(null);
        return;
      }
      const url = URL.createObjectURL(new Blob([prepared], { type: 'image/svg+xml;charset=utf-8' }));
      setBlobUrl(url);
      return () => {
        URL.revokeObjectURL(url);
      };
    }, [prepared]);

    if (prepared === null || loadError) {
      return h('div', { className: 'dshr-notice', role: 'alert' }, t('invalidSvg'));
    }

    const stepZoom = (direction: -1 | 1): void => {
      const current = zoom === 'fit' ? 100 : zoom;
      if (direction > 0) {
        const next = ZOOM_STEPS.find((step) => step > current) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
        setZoom(next);
      } else {
        let next: number = ZOOM_STEPS[0];
        for (const step of ZOOM_STEPS) {
          if (step < current) next = step;
        }
        setZoom(next);
      }
    };

    const stageStyle = props.fillHeight
      ? { flex: '1 1 auto', minHeight: '200px' }
      : { maxHeight: `${props.maxHeight}px` };

    const imgStyle =
      zoom === 'fit'
        ? { maxWidth: '100%', maxHeight: props.fillHeight ? '100%' : `${Math.max(120, props.maxHeight - 64)}px` }
        : { width: `${zoom}%`, maxWidth: 'none' };

    return h(
      'div',
      { className: 'dshr-svg-wrap' },
      h(
        'div',
        {
          className: 'dshr-svg-stage',
          style: stageStyle,
          'data-checker': checker ? 'true' : 'false',
        },
        blobUrl !== null
          ? h('img', {
              className: 'dshr-svg-img',
              style: imgStyle,
              src: blobUrl,
              alt: t('svgPreviewAlt'),
              decoding: 'async',
              onError: () => setLoadError(true),
            })
          : null,
      ),
      h(
        'div',
        { className: 'dshr-svg-floating' },
        h(
          'button',
          {
            type: 'button',
            className: 'dshr-icon-btn',
            onClick: () => setChecker((prev) => !prev),
            'aria-pressed': checker,
            'aria-label': t('checkerboard'),
            title: t('checkerboard'),
          },
          renderIcon(React, 'grid', 13),
        ),
        h('span', { className: 'dshr-svg-divider', 'aria-hidden': true }),
        h(
          'button',
          {
            type: 'button',
            className: 'dshr-icon-btn',
            onClick: () => stepZoom(-1),
            'aria-label': t('zoomOut'),
            title: t('zoomOut'),
          },
          renderIcon(React, 'zoomOut', 13),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dshr-zoom-readout',
            onClick: () => setZoom('fit'),
            title: t('zoomFit'),
          },
          zoom === 'fit' ? t('zoomFit') : `${zoom}%`,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dshr-icon-btn',
            onClick: () => stepZoom(1),
            'aria-label': t('zoomIn'),
            title: t('zoomIn'),
          },
          renderIcon(React, 'zoomIn', 13),
        ),
      ),
    );
  };
}
