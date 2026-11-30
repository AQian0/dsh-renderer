/**
 * Interactive HTML sandbox iframe component (`Blob URL` + `sandbox="allow-scripts"`).
 *
 * Runs HTML previews directly in an opaque-origin iframe (never `allow-same-origin`),
 * managed by {@link SandboxLruPool}, with token-verified `postMessage` auto-height,
 * runtime error reporting, and live host theme synchronization.
 *
 * @module dsh-renderer/client/sandbox
 */

import { parseSandboxMessage } from '../shared/sandbox-core.ts';
import { buildInteractiveHtmlDocument } from '../shared/sanitize.ts';
import type { ClientEnv } from './types.ts';

/** Props accepted by the HTML sandbox component. */
export interface HtmlSandboxProps {
  readonly sandboxId: string;
  readonly code: string;
  readonly maxHeight: number;
  readonly fillHeight?: boolean | undefined;
  readonly visible?: boolean | undefined;
  readonly onRuntimeError?: ((message: string | null) => void) | undefined;
}

const MIN_FRAME_HEIGHT = 36;

/** Generate an opaque random hex string using Web Crypto when available. */
function mintSecret(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let hex = '';
    for (const byte of bytes) {
      hex += byte.toString(16).padStart(2, '0');
    }
    return `${prefix}${hex}`;
  }
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

/** Estimate a compact initial iframe height before the first `resize` message arrives. */
function estimateInitialHtmlHeight(code: string, maxHeight: number): number {
  const explicitCanvas = /<(?:canvas|svg)\b[^>]*\bheight\s*=\s*["']?(\d{2,4})/i.exec(code);
  if (explicitCanvas?.[1] !== undefined) {
    const parsed = Number.parseInt(explicitCanvas[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(maxHeight, Math.max(64, parsed + 32));
    }
  }
  const hasRichLayout = /<(?:table|canvas|form|section|article|main|nav)\b|grid-template|display\s*:\s*grid/i.test(
    code,
  );
  const bodyLines = code.split('\n').length;
  if (!hasRichLayout && bodyLines <= 32) {
    return Math.min(maxHeight, 80);
  }
  return Math.min(maxHeight, hasRichLayout ? 280 : 180);
}

/** Trigger a client-side file download for one HTML or SVG artifact. */
export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/** Hook helper subscribing to the host theme bridge across React versions. */
function useHostTheme(env: ClientEnv) {
  const { React, theme } = env;
  if (typeof React.useSyncExternalStore === 'function') {
    return React.useSyncExternalStore(theme.subscribe, theme.getSnapshot);
  }
  const [snap, setSnap] = React.useState(() => theme.getSnapshot());
  React.useEffect(() => theme.subscribe(() => setSnap(theme.getSnapshot())), []);
  return snap;
}

/** Create the React component rendering interactive sandboxed HTML. */
export function createHtmlSandboxComponent(env: ClientEnv) {
  const { React, config, t, sandboxPool } = env;
  const h = React.createElement;

  return function HtmlSandbox(props: HtmlSandboxProps): unknown {
    const themeSnap = useHostTheme(env);
    const [sleeping, setSleeping] = React.useState(false);
    const [wakeNonce, setWakeNonce] = React.useState(0);
    const [frameHeight, setFrameHeight] = React.useState<number>(() =>
      estimateInitialHtmlHeight(props.code, props.maxHeight),
    );
    const [blobUrl, setBlobUrl] = React.useState<string | null>(null);

    const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
    const tokenRef = React.useRef<string>(mintSecret('dshr-'));
    const visibleRef = React.useRef(props.visible !== false);
    visibleRef.current = props.visible !== false;

    // Manage Blob URL lifetime, LRU pool registration, and postMessage listener.
    React.useEffect(() => {
      if (sleeping) {
        setBlobUrl(null);
        return;
      }

      const token = mintSecret('dshr-');
      tokenRef.current = token;
      props.onRuntimeError?.(null);

      sandboxPool.activate(props.sandboxId, () => {
        setSleeping(true);
      });

      const doc = buildInteractiveHtmlDocument(props.code, {
        allowExternalResources: config.allowExternalResources,
        theme: themeSnap,
        token,
      });

      let url: string | null = null;
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        url = URL.createObjectURL(new Blob([doc], { type: 'text/html;charset=utf-8' }));
        setBlobUrl(url);
      }

      const handleMessage = (event: MessageEvent): void => {
        const frameWindow = iframeRef.current?.contentWindow;
        if (frameWindow !== null && frameWindow !== undefined && event.source !== frameWindow) {
          return;
        }
        const parsed = parseSandboxMessage(event.data, token, MIN_FRAME_HEIGHT, props.maxHeight);
        if (parsed === null) return;
        if (parsed.type === 'resize') {
          if (visibleRef.current) setFrameHeight(parsed.height);
        } else {
          props.onRuntimeError?.(parsed.message);
        }
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('message', handleMessage);
      }

      return () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('message', handleMessage);
        }
        if (url !== null && typeof URL !== 'undefined') {
          URL.revokeObjectURL(url);
        }
        sandboxPool.release(props.sandboxId);
      };
    }, [props.code, props.sandboxId, props.maxHeight, sleeping, wakeNonce]);

    // Push live theme updates into the mounted sandbox without reloading it.
    React.useEffect(() => {
      if (sleeping) return;
      try {
        iframeRef.current?.contentWindow?.postMessage(
          { token: tokenRef.current, type: 'dsh-renderer:theme', theme: themeSnap },
          '*',
        );
      } catch {
        // Ignore postMessage failures during iframe teardown.
      }
    }, [sleeping, themeSnap]);

    if (sleeping) {
      return h(
        'div',
        { className: 'dshr-sleeping', 'data-dshr-sleeping': 'true' },
        h('div', null, t('sleepingNotice')),
        h(
          'button',
          {
            type: 'button',
            className: 'dshr-btn dshr-btn-accent',
            onClick: () => {
              setSleeping(false);
              setWakeNonce((n) => n + 1);
            },
          },
          t('wakeUp'),
        ),
      );
    }

    const hostStyle = props.fillHeight
      ? { height: '100%', flex: '1 1 auto' }
      : { height: `${Math.min(props.maxHeight, Math.max(MIN_FRAME_HEIGHT, frameHeight))}px` };

    return h(
      'div',
      { className: 'dshr-frame-host', style: hostStyle },
      blobUrl !== null
        ? h('iframe', {
            ref: iframeRef,
            key: blobUrl,
            className: 'dshr-iframe',
            sandbox: 'allow-scripts',
            src: blobUrl,
            title: t('sandboxFrameTitle'),
            'data-dshr-sandbox': 'interactive',
          })
        : null,
    );
  };
}
