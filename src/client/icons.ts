/**
 * Minimal stroke-based 14px SVG icons matching DSH's compact action buttons.
 *
 * @module dsh-renderer/client/icons
 */

import type { ReactRuntime } from './types.ts';

/** Supported icon names rendered inside toolbar and floating controls. */
export type IconName =
  | 'sidebar'
  | 'expand'
  | 'download'
  | 'close'
  | 'zoomIn'
  | 'zoomOut'
  | 'grid'
  | 'copy'
  | 'check'
  | 'wrap';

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
    case 'copy':
      return h(
        'svg',
        svgProps,
        h('rect', { x: 5.2, y: 5.2, width: 8.2, height: 8.2, rx: 1.6 }),
        h('path', { d: 'M10.8 5.2V3.8A1.3 1.3 0 0 0 9.5 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.7a1.3 1.3 0 0 0 1.3 1.3h1.4' }),
      );
    case 'check':
      return h('svg', svgProps, h('path', { d: 'M3.5 8.5l3 3 6-6.5' }));
    case 'wrap':
      return h(
        'svg',
        svgProps,
        h('path', { d: 'M2.5 4h11M2.5 8h8a2 2 0 0 1 0 4H8.5M10 10.5L8.5 12l1.5 1.5M2.5 12h3' }),
      );
  }
}
