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
  height: 40px;
  padding: 0 10px 0 16px;
  background: var(--dsw-alias-markdown-code-block-banner, var(--dsw-alias-markdown-code-block, #f9fafb));
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.04));
  flex-wrap: nowrap;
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
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.dshr-seg-btn:hover:not([data-active="true"]) {
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-seg-btn[data-active="true"] {
  background: var(--dsw-alias-markdown-code-segment-selected, #ffffff);
  color: var(--dsw-alias-label-primary, inherit);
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

.dshr-code-wrap > *,
.dshr-code-wrap > [data-slot-children] > * {
  margin: 0 !important;
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}

.dshr-code-scroll {
  overflow: auto;
  background: var(--shiki-background, var(--dsw-alias-markdown-code-block, #f9fafb));
}

.dshr-code-pre {
  margin: 0 !important;
  padding: 14px 16px;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--shiki-foreground, var(--dsw-alias-label-primary, inherit));
  background: transparent;
  overflow: visible;
  white-space: pre;
  word-break: normal;
  overflow-wrap: normal;
  tab-size: 2;
}

.dshr-code-scroll[data-wrap="true"] .dshr-code-pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dshr-code-inner {
  font-family: inherit;
  font-size: inherit;
  line-height: inherit;
  background: transparent !important;
  border: none !important;
  padding: 0 !important;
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

.dshr-workbench-title {
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary, inherit);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 280px;
}

.dshr-tab-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  color: var(--dsw-alias-state-business-primary, #4176e6);
}

.dshr-doc-card {
  appearance: none;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  width: 100%;
  min-height: 60px;
  padding: 8px 12px 8px 10px;
  margin: 0;
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: var(--dsw-radius-lg, 16px);
  background: var(--dsw-alias-card-fill, var(--dsw-alias-markdown-code-block, #f9fafb));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: var(--dsw-font-family, system-ui, -apple-system, sans-serif);
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

@media (hover: hover) {
  .dshr-doc-card[data-dshr-state="ready"]:hover {
    background: var(--dsw-alias-card-fill-hover, var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06)));
    border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  }

  .dshr-doc-card[data-dshr-state="ready"]:hover .dshr-doc-chevron {
    color: var(--dsw-alias-label-primary, inherit);
    transform: translateX(2px);
  }
}

.dshr-doc-card:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6));
  outline-offset: 2px;
}

.dshr-doc-icon {
  box-sizing: border-box;
  flex: none;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 10px;
  background: var(--dsw-alias-card-tile-fill, var(--dsw-alias-bg-base, #ffffff));
  color: var(--dsw-alias-state-business-primary, #4176e6);
}

.dshr-doc-details {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-width: 0;
}

.dshr-doc-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-doc-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 400;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}

.dshr-doc-card[data-dshr-state="streaming"],
.dshr-doc-card[data-dshr-state="error"] {
  cursor: default;
}

.dshr-doc-card[data-dshr-state="error"] {
  border-color: var(--dsw-alias-state-error-primary, #ec1313);
}

.dshr-doc-card[data-dshr-state="error"] .dshr-doc-icon,
.dshr-doc-card[data-dshr-state="error"] .dshr-doc-meta {
  color: var(--dsw-alias-state-error-primary, #ec1313);
}

.dshr-tool-receipt {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 2px 6px;
  margin: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-family: var(--dsw-font-family, system-ui, -apple-system, sans-serif);
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
  transition: color 120ms ease, background-color 120ms ease;
}

.dshr-tool-receipt[data-dshr-state="streaming"],
.dshr-tool-receipt[data-dshr-state="error"] {
  cursor: default;
}

.dshr-tool-receipt[data-dshr-state="error"] {
  color: var(--dsw-alias-state-error-primary, #ec1313);
}

@media (hover: hover) {
  .dshr-tool-receipt[data-dshr-state="ready"]:hover {
    color: var(--dsw-alias-label-primary, inherit);
    background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.05));
  }
}

.dshr-tool-receipt-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.dshr-tool-receipt-action {
  flex: none;
  font-size: 11px;
  color: var(--dsw-alias-state-business-primary, #4176e6);
}

@keyframes dshr-spin {
  to {
    transform: rotate(360deg);
  }
}

.dshr-spinner {
  box-sizing: border-box;
  width: 15px;
  height: 15px;
  flex: none;
  border-radius: 50%;
  corner-shape: round;
  border: 1.75px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  border-top-color: var(--dsw-alias-state-business-primary, #4176e6);
  animation: dshr-spin 0.8s linear infinite;
}

.dshr-doc-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  color: var(--dsw-alias-label-tertiary, #81858c);
  transition: color 120ms ease, transform 120ms ease;
}

.dshr-workbench-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-base, #ffffff);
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
