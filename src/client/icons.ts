/**
 * Minimal stroke-based 14px SVG icons matching DSH's compact action buttons.
 *
 * @module dsh-renderer/client/icons
 */

import type { ReactRuntime } from './types.ts';

/** Supported icon names rendered inside toolbar and floating controls. */
export type IconName = 'play' | 'pause' | 'sidebar' | 'expand' | 'download' | 'close' | 'zoomIn' | 'zoomOut' | 'grid';

/** Render a crisp 14x14 outline icon inheriting `currentColor`. */
export function renderIcon(React: ReactRuntime, name: IconName, size = 14): unknown {
  const h = React.createElement;
  const svgProps = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    style: { display: 'block', flex: 'none' },
  };

  switch (name) {
    case 'play':
      return h('svg', svgProps, h('path', { d: 'M5.2 3.4l7.4 4.6-7.4 4.6V3.4z' }));
    case 'pause':
      return h(
        'svg',
        svgProps,
        h('rect', { x: 4, y: 3.5, width: 2.6, height: 9, rx: 0.8 }),
        h('rect', { x: 9.4, y: 3.5, width: 2.6, height: 9, rx: 0.8 }),
      );
    case 'sidebar':
      return h(
        'svg',
        svgProps,
        h('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 2 }),
        h('path', { d: 'M9.8 2.5v11' }),
      );
    case 'expand':
      return h('svg', svgProps, h('path', { d: 'M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5L9.5 6.5M2.5 13.5l4-4' }));
    case 'download':
      return h('svg', svgProps, h('path', { d: 'M8 2.5v7.5M5 7.2L8 10.2l3-3M2.8 12.8h10.4' }));
    case 'close':
      return h('svg', svgProps, h('path', { d: 'M4 4l8 8M12 4l-8 8' }));
    case 'zoomIn':
      return h('svg', svgProps, h('path', { d: 'M8 3.5v9M3.5 8h9' }));
    case 'zoomOut':
      return h('svg', svgProps, h('path', { d: 'M3.5 8h9' }));
    case 'grid':
      return h(
        'svg',
        svgProps,
        h('rect', { x: 2.5, y: 2.5, width: 4.2, height: 4.2, rx: 0.7 }),
        h('rect', { x: 9.3, y: 2.5, width: 4.2, height: 4.2, rx: 0.7 }),
        h('rect', { x: 2.5, y: 9.3, width: 4.2, height: 4.2, rx: 0.7 }),
        h('rect', { x: 9.3, y: 9.3, width: 4.2, height: 4.2, rx: 0.7 }),
      );
  }
}
