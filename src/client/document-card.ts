/**
 * Shared DSH-native Document Expand Card rendered in the Chat stream for both:
 * - `render_artifact` tool calls (`tool.call.toolview`) across preparing/start/result
 * - Complex Markdown fences (`conversation.chat.markdown.fence`) during streaming and settled states
 *
 * Uses a single native `<button>` when ready (consistent `cursor: pointer` across the
 * whole surface) and a matching non-interactive card container with a subtle spinner
 * while streaming so layout height stays completely stable (zero jump on completion).
 *
 * @module dsh-renderer/client/document-card
 */

import { formatByteSize, formatFenceLanguageLabel, type ContentCategory } from '../shared/content-complexity.ts';
import { renderIcon, type IconName } from './icons.ts';
import type { ClientEnv } from './types.ts';

/** Choose the localized document-type label shown in the card metadata row. */
export function documentTypeLabel(env: ClientEnv, category: ContentCategory, lang: string): string {
  if (category === 'html') return env.t('htmlDocument');
  if (category === 'svg') return env.t('svgDocument');
  if (category === 'markdown') return env.t('markdownDocument');
  return formatFenceLanguageLabel(lang);
}

/** Choose the fallback title when neither metadata nor source content provides one. */
export function fallbackDocumentTitle(env: ClientEnv, category: ContentCategory, lang: string): string {
  if (category === 'html') return env.t('htmlDocument');
  if (category === 'svg') return env.t('svgDocument');
  if (category === 'markdown') return env.t('markdownDocument');
  return env.t('codeDocument', { lang: formatFenceLanguageLabel(lang) });
}

/** Choose the 20x20 document sheet icon for a Document Expand Card category. */
export function iconForCategory(category: ContentCategory): IconName {
  if (category === 'html') return 'htmlDoc';
  if (category === 'svg') return 'svgDoc';
  if (category === 'markdown') return 'textDoc';
  return 'codeDoc';
}

/** Props for rendering one DSH-native Document Expand Card. */
export interface DocumentCardRenderOptions {
  readonly state: 'streaming' | 'ready' | 'error';
  readonly category: ContentCategory;
  readonly lang: string;
  readonly title: string;
  readonly lines?: number | undefined;
  readonly bytes?: number | undefined;
  readonly errorMessage?: string | undefined;
  readonly onOpen?: (() => void) | undefined;
}

/** Render one DSH-native Document Expand Card (streaming, ready, or error). */
export function renderDocumentCard(env: ClientEnv, options: DocumentCardRenderOptions): unknown {
  const { React, t } = env;
  const h = React.createElement;
  const typeLabel = documentTypeLabel(env, options.category, options.lang);

  let metaSummary: string;
  if (options.state === 'error') {
    metaSummary =
      options.errorMessage !== undefined && options.errorMessage.length > 0 ? options.errorMessage : t('artifactError');
  } else if (options.state === 'streaming') {
    if (options.lines !== undefined && options.lines > 0 && options.bytes !== undefined && options.bytes > 0) {
      metaSummary = t('docStreamingMeta', {
        type: typeLabel,
        lines: options.lines,
        size: formatByteSize(options.bytes),
      });
    } else if (options.bytes !== undefined && options.bytes > 0) {
      metaSummary = t('docStreamingSizeMeta', {
        type: typeLabel,
        size: formatByteSize(options.bytes),
      });
    } else {
      metaSummary = t('docStreamingBareMeta', { type: typeLabel });
    }
  } else {
    metaSummary = t('docMeta', {
      type: typeLabel,
      lines: options.lines ?? 0,
      size: formatByteSize(options.bytes ?? 0),
    });
  }

  const children = [
    h(
      'span',
      { className: 'dshr-doc-icon', 'aria-hidden': true },
      renderIcon(React, iconForCategory(options.category), 20),
    ),
    h(
      'span',
      { className: 'dshr-doc-details' },
      h('span', { className: 'dshr-doc-title' }, options.title),
      h('span', { className: 'dshr-doc-meta' }, metaSummary),
    ),
    options.state === 'streaming'
      ? h('span', { className: 'dshr-spinner', 'aria-hidden': true })
      : options.state === 'ready'
        ? h('span', { className: 'dshr-doc-chevron', 'aria-hidden': true }, renderIcon(React, 'chevronRight', 16))
        : null,
  ];

  if (options.state === 'ready' && options.onOpen !== undefined) {
    return h(
      'button',
      {
        type: 'button',
        className: 'dshr-doc-card',
        'data-dshr-document-card': options.category,
        'data-dshr-lang': options.lang,
        'data-dshr-state': 'ready',
        title: t('openDocumentNamed', { title: options.title }),
        'aria-label': t('openDocumentNamed', { title: options.title }),
        onClick: options.onOpen,
      },
      ...children,
    );
  }

  return h(
    'div',
    {
      className: 'dshr-doc-card',
      'data-dshr-document-card': options.category,
      'data-dshr-lang': options.lang,
      'data-dshr-state': options.state,
      role: options.state === 'error' ? 'alert' : 'status',
      'aria-live': options.state === 'streaming' ? 'polite' : undefined,
    },
    ...children,
  );
}
