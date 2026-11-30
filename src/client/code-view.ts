/**
 * Shiki-highlighted source code viewer shared by Chat fence cards, the
 * right-Sidebar workbench, and fullscreen modal.
 *
 * Renders token lines as pure React elements styled via DSH's `--shiki-*`
 * theme tokens without `dangerouslySetInnerHTML` or nested headers.
 *
 * @module dsh-renderer/client/code-view
 */

import { highlightCode } from './highlight.ts';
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

/** Create the React component rendering Shiki-highlighted HTML/SVG source. */
export function createHighlightedCodeViewComponent(env: ClientEnv) {
  const { React } = env;
  const h = React.createElement;

  return function HighlightedCodeView(props: HighlightedCodeViewProps): unknown {
    const lines = React.useMemo(() => highlightCode(props.code, props.lang), [props.code, props.lang]);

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
          ...lines.map((line, lineIndex) =>
            h(
              React.Fragment,
              { key: lineIndex },
              lineIndex > 0 ? '\n' : null,
              ...line.map((tok, tokIndex) =>
                tok.style === undefined ? tok.text : h('span', { key: tokIndex, style: tok.style }, tok.text),
              ),
            ),
          ),
        ),
      ),
    );
  };
}
