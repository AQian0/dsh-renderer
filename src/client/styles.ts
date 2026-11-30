/**
 * Scoped stylesheet aligned with DSH's native design system (`--dsw-alias-*`,
 * `--dsw-radius-*`, `--dsw-font-family`, `--ds-font-family-code`).
 *
 * Visual rules matched to DSH's native `.md-code-block` and document preview:
 * - Outer card uses `--dsw-radius-lg` (16px), `--dsw-alias-markdown-code-block`,
 *   and crisp `0.5px` `--dsw-alias-border-l2` hairlines.
 * - Header matches native code-block banner height, typography, and padding.
 * - Segmented Preview/Code toggle uses DSH's dedicated
 *   `--dsw-alias-markdown-code-segment-*` tokens.
 * - Toolbar actions are borderless ghost icon buttons + soft blue tinted pill
 *   for interactive mode (no heavy black borders or box-inside-box clutter).
 * - SVG zoom controls float cleanly in a compact pill matching `ImageBody`.
 * - Fence root sets `margin: 0` so Chat's block container owns spacing.
 *
 * @module dsh-renderer/client/styles
 */

const STYLE_ELEMENT_ATTR = 'data-dsh-renderer-styles';

export const RENDERER_STYLES = `
.dshr-card {
  margin: 0;
  border-radius: var(--dsw-radius-lg, 16px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-markdown-code-block, #f9fafb);
  color: var(--dsw-alias-label-primary, inherit);
  font-family: var(--dsw-font-family, system-ui, -apple-system, sans-serif);
  font-size: 13px;
  line-height: 1.5;
  overflow: hidden;
}

.dshr-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 6px 10px 6px 16px;
  background: var(--dsw-alias-markdown-code-block-banner, var(--dsw-alias-markdown-code-block, #f9fafb));
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.04));
  flex-wrap: wrap;
}

.dshr-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dshr-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.dshr-lang {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, #81858c);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.dshr-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, #81858c);
  user-select: none;
}

.dshr-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
  background: var(--dsw-alias-state-idle-primary, #d4d4d4);
}

.dshr-status-dot[data-active="true"] {
  background: var(--dsw-alias-state-success-primary, #22c55e);
}

.dshr-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-markdown-code-segment-unselected, rgba(38, 49, 72, 0.06));
}

.dshr-seg-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  padding: 2px 9px;
  border-radius: 6px;
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  font-weight: 400;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.dshr-seg-btn:hover:not([data-active="true"]) {
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-seg-btn[data-active="true"] {
  background: var(--dsw-alias-markdown-code-segment-selected, #ffffff);
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

.dshr-icon-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.dshr-icon-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-icon-btn[aria-pressed="true"] {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, 0.1));
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-pill-btn {
  appearance: none;
  border: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  margin-right: 4px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-state-business-tertiary, #e4edfd);
  color: var(--dsw-alias-state-business-primary, #4176e6);
  font-family: inherit;
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
}

.dshr-pill-btn:hover {
  opacity: 0.88;
}

.dshr-pill-btn[data-active="true"] {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-secondary, #61666b);
}

.dshr-pill-btn[data-active="true"]:hover {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, 0.1));
  color: var(--dsw-alias-label-primary, inherit);
  opacity: 1;
}

.dshr-btn {
  appearance: none;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-button-floating-fill, var(--dsw-alias-bg-base, #ffffff));
  color: var(--dsw-alias-label-primary, inherit);
  padding: 5px 12px;
  border-radius: var(--dsw-radius-sm, 8px);
  font-family: inherit;
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.dshr-btn:hover {
  background: var(--dsw-alias-button-floating-hover, var(--dsw-alias-interactive-bg-hover));
}

.dshr-btn-accent {
  border-color: transparent;
  background: var(--dsw-alias-state-business-tertiary, #e4edfd);
  color: var(--dsw-alias-state-business-primary, #4176e6);
}

.dshr-btn-accent:hover {
  background: var(--dsw-alias-state-business-tertiary, #e4edfd);
  opacity: 0.88;
}

.dshr-body {
  position: relative;
  background: var(--dsw-alias-bg-base, #ffffff);
}

.dshr-code-wrap {
  background: var(--dsw-alias-markdown-code-block, #f9fafb);
}

.dshr-code-wrap > * {
  margin: 0 !important;
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}

.dshr-frame-host {
  position: relative;
  width: 100%;
  background: var(--dsw-alias-bg-base, #ffffff);
  overflow: hidden;
  contain: layout style;
}

.dshr-iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: none;
  background: var(--dsw-alias-bg-base, #ffffff);
}

.dshr-iframe-overlay {
  position: absolute;
  inset: 0;
}

.dshr-resize-handle {
  height: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: ns-resize;
  background: var(--dsw-alias-bg-base, #ffffff);
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.04));
  user-select: none;
  touch-action: none;
}

.dshr-resize-handle::after {
  content: '';
  width: 32px;
  height: 3px;
  border-radius: 999px;
  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  transition: background-color 0.14s ease, width 0.14s ease;
}

.dshr-resize-handle:hover::after {
  width: 44px;
  background: var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.22));
}

.dshr-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #61666b);
  background: var(--dsw-alias-markdown-code-block, #f9fafb);
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.04));
}

.dshr-error {
  padding: 8px 14px;
  font-size: 12px;
  color: var(--dsw-alias-state-error-primary, #ec1313);
  background: var(--dsw-alias-interactive-bg-hover-danger, rgba(236, 19, 19, 0.05));
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  overflow-wrap: anywhere;
}

.dshr-sleeping {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 28px 16px;
  color: var(--dsw-alias-label-secondary, #61666b);
  text-align: center;
}

.dshr-svg-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--dsw-alias-bg-base, #ffffff);
}

.dshr-svg-stage {
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 16px 42px;
  min-height: 120px;
}

.dshr-svg-stage[data-checker="true"] {
  background-image:
    linear-gradient(45deg, var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05)) 25%, transparent 25%),
    linear-gradient(-45deg, var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05)) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05)) 75%),
    linear-gradient(-45deg, transparent 75%, var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05)) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.dshr-svg-img {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: var(--dsw-radius-xs, 4px);
  user-select: none;
}

.dshr-svg-floating {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-button-floating-fill, var(--dsw-alias-bg-base, #ffffff));
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.08);
}

.dshr-svg-divider {
  width: 1px;
  height: 14px;
  margin: 0 2px;
  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
}

.dshr-zoom-readout {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  min-width: 42px;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  font-family: inherit;
  font-size: 11px;
  line-height: 24px;
  text-align: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.dshr-zoom-readout:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-svg-floating .dshr-icon-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
}

.dshr-workbench {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, inherit);
  font-family: var(--dsw-font-family, system-ui, -apple-system, sans-serif);
}

.dshr-workbench-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-base, #ffffff);
}

.dshr-workbench-code {
  margin: 0;
  padding: 16px;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-markdown-code-block, #f9fafb);
  flex: 1 1 auto;
}

.dshr-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  pointer-events: auto;
  background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.28));
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.dshr-modal-panel {
  width: min(1120px, 94vw);
  height: min(820px, 90vh);
  border-radius: var(--dsw-radius-lg, 16px);
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-base, #ffffff);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.22);
  display: flex;
  flex-direction: column;
}

.dshr-turn-media {
  margin: 8px 0 0;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md, 12px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-markdown-code-block, #f9fafb);
  font-family: var(--dsw-font-family, system-ui, -apple-system, sans-serif);
}

.dshr-turn-media-header {
  font-size: 11px;
  line-height: 16px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, #81858c);
  margin-bottom: 8px;
}

.dshr-turn-media-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.dshr-turn-media-thumb {
  appearance: none;
  padding: 6px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-base, #ffffff);
  cursor: pointer;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  max-width: 220px;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}

.dshr-turn-media-thumb:hover {
  border-color: var(--dsw-alias-state-business-primary, #4176e6);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
}

.dshr-turn-media-img {
  display: block;
  max-width: 208px;
  max-height: 150px;
  object-fit: contain;
  border-radius: var(--dsw-radius-xs, 4px);
}

.dshr-turn-media-caption {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #61666b);
  max-width: 204px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dshr-lightbox-img {
  display: block;
  max-width: 100%;
  max-height: 100%;
  margin: auto;
  object-fit: contain;
  border-radius: var(--dsw-radius-sm, 8px);
}
`;

/** Insert the plugin stylesheet into `document.head` and return a cleanup callback. */
export function injectRendererStyles(): () => void {
  if (typeof document === 'undefined' || document.head === null) {
    return () => {};
  }
  const existing = document.head.querySelector(`style[${STYLE_ELEMENT_ATTR}]`);
  existing?.remove();
  const style = document.createElement('style');
  style.setAttribute(STYLE_ELEMENT_ATTR, '');
  style.textContent = RENDERER_STYLES;
  document.head.appendChild(style);
  return () => {
    style.remove();
  };
}
