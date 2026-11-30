/**
 * Highlighted source code viewer shared by Chat fence cards, the right-Sidebar
 * workbench, and fullscreen modal.
 *
 * Uses {@link tokenizeMarkup} mapped onto DSH's `--shiki-token-*` CSS custom
 * properties so HTML, HTM, and SVG code views stay theme-consistent without
 * relying on DSH internal components or duplicating nested headers.
 *
 * @module dsh-renderer/client/code-view
 */

import { tokenizeMarkup } from '../shared/highlight.ts';
import type { ClientEnv } from './types.ts';

/** Props accepted by the highlighted code viewer. */
export interface HighlightedCodeViewProps {
  readonly code: string;
  readonly lang: 'html' | 'svg';
  readonly wrapped: boolean;
  readonly maxHeight?: number | undefined;
  readonly fillHeight?: boolean | undefined;
}

/** Copy text to the system clipboard with a textarea fallback. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy execCommand copy.
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Create the React component rendering syntax-highlighted HTML/SVG source. */
export function createHighlightedCodeViewComponent(env: ClientEnv) {
  const { React } = env;
  const h = React.createElement;

  return function HighlightedCodeView(props: HighlightedCodeViewProps): unknown {
    const tokens = React.useMemo(() => tokenizeMarkup(props.code, props.lang), [props.code, props.lang]);

    const wrapStyle = props.fillHeight
      ? { flex: '1 1 auto', minHeight: 0 }
      : props.maxHeight !== undefined
        ? { maxHeight: `${props.maxHeight}px` }
        : undefined;

    return h(
      'div',
      {
        className: 'dshr-code-scroll',
        style: wrapStyle,
        'data-wrap': props.wrapped ? 'true' : 'false',
      },
      h(
        'pre',
        { className: 'dshr-code-pre' },
        h(
          'code',
          { className: 'dshr-code-inner' },
          ...tokens.map((tok, index) =>
            tok.kind === 'plain' ? tok.text : h('span', { key: index, className: `dshr-tok-${tok.kind}` }, tok.text),
          ),
        ),
      ),
    );
  };
}
