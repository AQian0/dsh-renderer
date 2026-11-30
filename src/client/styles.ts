/**
 * Scoped stylesheet for `@aqian0/dsh-renderer` using DSH `--dsw-alias-*` theme tokens.
 *
 * Follows DSH UI practices:
 * - Fence root sets `margin: 0` so Chat's block container owns spacing.
 * - All class names carry the `dshr-` prefix.
 * - Colors reference `--dsw-alias-*` CSS custom properties with safe fallbacks.
 *
 * @module dsh-renderer/client/styles
 */

const STYLE_ELEMENT_ATTR = 'data-dsh-renderer-styles';

export const RENDERER_STYLES = `
.dshr-card {
  margin: 0;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, #f7f8fa);
  color: var(--dsw-alias-label-primary, inherit);
  overflow: hidden;
  font-size: 13px;
}

.dshr-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.18));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.06));
  flex-wrap: wrap;
}

.dshr-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dshr-lang {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-secondary, #6b7280);
}

.dshr-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1.5;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
  color: var(--dsw-alias-label-secondary, #6b7280);
}

.dshr-badge-interactive {
  color: var(--dsw-alias-state-warn-primary, #d97706);
  border-color: var(--dsw-alias-state-warn-primary, #d97706);
}

.dshr-seg {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 7px;
  background: var(--dsw-alias-bg-base, rgba(128, 128, 128, 0.08));
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.18));
}

.dshr-seg-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280);
  padding: 2px 8px;
  border-radius: 5px;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}

.dshr-seg-btn[data-active="true"] {
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.dshr-btn {
  appearance: none;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
  background: var(--dsw-alias-bg-base, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}

.dshr-btn:hover {
  border-color: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.4));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08));
}

.dshr-btn-accent {
  border-color: var(--dsw-alias-brand-primary, #3b82f6);
  color: var(--dsw-alias-brand-primary, #3b82f6);
}

.dshr-body {
  position: relative;
  background: var(--dsw-alias-bg-base, #ffffff);
}

.dshr-code-wrap > * {
  margin: 0 !important;
  border: none !important;
  border-radius: 0 !important;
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

.dshr-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.06));
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.16));
}

.dshr-error {
  padding: 6px 12px;
  font-size: 12px;
  color: var(--dsw-alias-state-error-primary, #dc2626);
  background: var(--dsw-alias-bg-layer-2, rgba(220, 38, 38, 0.06));
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.16));
  overflow-wrap: anywhere;
}

.dshr-sleeping {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 28px 16px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  text-align: center;
}

.dshr-svg-stage {
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  min-height: 120px;
}

.dshr-svg-stage[data-checker="true"] {
  background-image:
    linear-gradient(45deg, rgba(128, 128, 128, 0.12) 25%, transparent 25%),
    linear-gradient(-45deg, rgba(128, 128, 128, 0.12) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, rgba(128, 128, 128, 0.12) 75%),
    linear-gradient(-45deg, transparent 75%, rgba(128, 128, 128, 0.12) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.dshr-svg-img {
  display: block;
  max-width: 100%;
  height: auto;
  transform-origin: center center;
}

.dshr-svg-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding: 4px 10px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.16));
  background: var(--dsw-alias-bg-layer-1, #f7f8fa);
}

.dshr-zoom-label {
  font-size: 11px;
  min-width: 38px;
  text-align: center;
  color: var(--dsw-alias-label-secondary, #6b7280);
}

.dshr-workbench {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-workbench-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.dshr-workbench-code {
  margin: 0;
  padding: 14px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary, inherit);
}

.dshr-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  pointer-events: auto;
  background: rgba(0, 0, 0, 0.56);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.dshr-modal-panel {
  width: min(1120px, 94vw);
  height: min(820px, 90vh);
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  background: var(--dsw-alias-bg-overlay, #ffffff);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
}

.dshr-turn-media {
  margin: 8px 0 0;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.2));
  background: var(--dsw-alias-bg-layer-1, #f7f8fa);
}

.dshr-turn-media-header {
  font-size: 11px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary, #6b7280);
  margin-bottom: 6px;
}

.dshr-turn-media-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.dshr-turn-media-thumb {
  appearance: none;
  padding: 4px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.2));
  background: var(--dsw-alias-bg-base, #ffffff);
  cursor: pointer;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  max-width: 220px;
}

.dshr-turn-media-thumb:hover {
  border-color: var(--dsw-alias-brand-primary, #3b82f6);
}

.dshr-turn-media-img {
  display: block;
  max-width: 208px;
  max-height: 150px;
  object-fit: contain;
  border-radius: 5px;
}

.dshr-turn-media-caption {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #6b7280);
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
