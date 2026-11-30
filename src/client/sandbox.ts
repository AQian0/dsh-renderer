/**
 * Dual-mode HTML sandbox iframe component (`static` vs `interactive`).
 *
 * - Static mode: `srcDoc` + `sandbox=""` + strict CSP (`script-src 'none'`).
 * - Interactive mode: `Blob URL` + `sandbox="allow-scripts"` (opaque origin,
 *   NEVER `allow-same-origin`), managed by {@link SandboxLruPool}, with
 *   token-verified `postMessage` height/error/theme bridging.
 *
 * Keeps a height-preserving `.dshr-frame-host` wrapper and double-buffers the
 * static-to-interactive transition until the new iframe fires `onLoad` so
 * toggling modes never collapses height to `0px` or flashes white.
 *
 * @module dsh-renderer/client/sandbox
 */

import { parseSandboxMessage } from '../shared/sandbox-core.ts';
import { buildInteractiveHtmlDocument, buildStaticHtmlDocument } from '../shared/sanitize.ts';
import type { ClientEnv } from './types.ts';

/** Props accepted by the HTML sandbox component. */
export interface HtmlSandboxProps {
  readonly sandboxId: string;
  readonly code: string;
  readonly interactive: boolean;
  readonly maxHeight: number;
  readonly fillHeight?: boolean | undefined;
  readonly onRuntimeError?: ((message: string | null) => void) | undefined;
}

const MIN_FRAME_HEIGHT = 72;

/** Generate a per-instance opaque token for postMessage verification. */
function mintToken(): string {
  const random = Math.random().toString(36).slice(2);
  return `dshr-${Date.now().toString(36)}-${random}`;
}

/**
 * Estimate a comfortable initial iframe height before interactive resize arrives
 * (and for script-free static previews), avoiding excessive empty whitespace on
 * compact HTML snippets.
 */
function estimateInitialHtmlHeight(code: string, maxHeight: number): number {
  const explicitCanvas = /<(?:canvas|svg)\b[^>]*\bheight\s*=\s*["']?(\d{2,4})/i.exec(code);
  if (explicitCanvas?.[1] !== undefined) {
    const parsed = Number.parseInt(explicitCanvas[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(maxHeight, Math.max(120, parsed + 40));
    }
  }
  const hasRichLayout = /<(?:table|canvas|form|section|article|main|nav)\b|grid-template|display\s*:\s*grid/i.test(
    code,
  );
  const bodyLines = code.split('\n').length;
  if (!hasRichLayout && bodyLines <= 32) {
    return Math.min(maxHeight, 128);
  }
  return Math.min(maxHeight, hasRichLayout ? 320 : 220);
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

/** Create the React component rendering static or interactive sandboxed HTML. */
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
    const [manualHeight, setManualHeight] = React.useState<number | null>(null);
    const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
    const [interactiveLoaded, setInteractiveLoaded] = React.useState(false);
    const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
    const tokenRef = React.useRef<string>(mintToken());

    // Reset sleep state when switching back to static mode or when content changes.
    React.useEffect(() => {
      if (!props.interactive) {
        setSleeping(false);
        setInteractiveLoaded(false);
        sandboxPool.release(props.sandboxId);
      }
    }, [props.interactive, props.sandboxId]);

    // Manage interactive Blob URL lifetime, LRU pool registration, and postMessage listener.
    React.useEffect(() => {
      if (!props.interactive || sleeping) {
        setBlobUrl(null);
        setInteractiveLoaded(false);
        return;
      }

      const token = mintToken();
      tokenRef.current = token;
      setInteractiveLoaded(false);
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
          setFrameHeight(parsed.height);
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
    }, [props.interactive, props.code, props.sandboxId, props.maxHeight, sleeping, wakeNonce]);

    // Push live theme updates into already-mounted interactive sandboxes without reloading them.
    React.useEffect(() => {
      if (!props.interactive || sleeping) return;
      try {
        iframeRef.current?.contentWindow?.postMessage(
          { token: tokenRef.current, type: 'dsh-renderer:theme', theme: themeSnap },
          '*',
        );
      } catch {
        // Ignore postMessage failures during iframe teardown.
      }
    }, [props.interactive, sleeping, themeSnap]);

    // Keep the static document ready while static or while interactive is still loading (double-buffer).
    const needStaticUnderlay = !props.interactive || !interactiveLoaded;
    const staticDoc = React.useMemo(() => {
      if (!needStaticUnderlay) return '';
      return buildStaticHtmlDocument(props.code, {
        allowExternalResources: config.allowExternalResources,
        theme: themeSnap,
      });
    }, [needStaticUnderlay, props.code, themeSnap]);

    if (props.interactive && sleeping) {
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

    const effectiveHeight = manualHeight ?? frameHeight;
    const hostStyle = props.fillHeight
      ? { height: '100%', flex: '1 1 auto' }
      : { height: `${Math.min(props.maxHeight, Math.max(MIN_FRAME_HEIGHT, effectiveHeight))}px` };

    const handleResizePointerDown = (event: PointerEvent): void => {
      if (props.fillHeight || typeof window === 'undefined') return;
      event.preventDefault();
      const startY = event.clientY;
      const startHeight = effectiveHeight;
      const onMove = (moveEvent: PointerEvent): void => {
        const next = Math.min(props.maxHeight, Math.max(MIN_FRAME_HEIGHT, startHeight + (moveEvent.clientY - startY)));
        setManualHeight(Math.round(next));
      };
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

    return h(
      React.Fragment,
      null,
      h(
        'div',
        { className: 'dshr-frame-host', style: hostStyle },
        needStaticUnderlay
          ? h('iframe', {
              key: 'static',
              className: 'dshr-iframe',
              sandbox: '',
              srcDoc: staticDoc,
              title: t('sandboxFrameTitle'),
              'data-dshr-sandbox': 'static',
            })
          : null,
        props.interactive && blobUrl !== null
          ? h('iframe', {
              ref: iframeRef,
              key: blobUrl,
              className: interactiveLoaded ? 'dshr-iframe' : 'dshr-iframe dshr-iframe-overlay',
              style: interactiveLoaded ? undefined : { opacity: 0, pointerEvents: 'none' },
              sandbox: 'allow-scripts',
              src: blobUrl,
              title: t('sandboxFrameTitle'),
              'data-dshr-sandbox': 'interactive',
              onLoad: () => setInteractiveLoaded(true),
            })
          : null,
      ),
      !props.fillHeight
        ? h('div', {
            className: 'dshr-resize-handle',
            onPointerDown: handleResizePointerDown,
          })
        : null,
    );
  };
}
