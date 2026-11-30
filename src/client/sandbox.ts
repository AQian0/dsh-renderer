/**
 * Dual-mode HTML sandbox iframe component (`static` vs `interactive`).
 *
 * - Static mode: `srcDoc` + `sandbox=""` + strict CSP (`script-src 'none'`).
 * - Interactive mode: `Blob URL` + `sandbox="allow-scripts"` (opaque origin,
 *   NEVER `allow-same-origin`), managed by {@link SandboxLruPool}, with
 *   token-verified `postMessage` height/error/theme bridging.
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

/** Generate a per-instance opaque token for postMessage verification. */
function mintToken(): string {
  const random = Math.random().toString(36).slice(2);
  return `dshr-${Date.now().toString(36)}-${random}`;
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
    const [frameHeight, setFrameHeight] = React.useState<number>(Math.min(320, props.maxHeight));
    const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
    const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
    const tokenRef = React.useRef<string>(mintToken());

    // Reset sleep state when switching back to static mode or when content changes.
    React.useEffect(() => {
      if (!props.interactive) {
        setSleeping(false);
        sandboxPool.release(props.sandboxId);
      }
    }, [props.interactive, props.sandboxId]);

    // Manage interactive Blob URL lifetime, LRU pool registration, and postMessage listener.
    React.useEffect(() => {
      if (!props.interactive || sleeping) {
        setBlobUrl(null);
        return;
      }

      const token = mintToken();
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
        const parsed = parseSandboxMessage(event.data, token, 120, props.maxHeight);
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

    const staticDoc = React.useMemo(() => {
      if (props.interactive) return '';
      return buildStaticHtmlDocument(props.code, {
        allowExternalResources: config.allowExternalResources,
        theme: themeSnap,
      });
    }, [props.interactive, props.code, themeSnap]);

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

    const heightStyle = props.fillHeight
      ? { height: '100%', flex: '1 1 auto' }
      : { height: `${Math.min(props.maxHeight, Math.max(120, frameHeight))}px` };

    if (!props.interactive) {
      return h('iframe', {
        className: 'dshr-iframe',
        style: heightStyle,
        sandbox: '',
        srcDoc: staticDoc,
        title: t('sandboxFrameTitle'),
        'data-dshr-sandbox': 'static',
      });
    }

    if (blobUrl === null) {
      return null;
    }

    return h('iframe', {
      ref: iframeRef,
      key: blobUrl,
      className: 'dshr-iframe',
      style: heightStyle,
      sandbox: 'allow-scripts',
      src: blobUrl,
      title: t('sandboxFrameTitle'),
      'data-dshr-sandbox': 'interactive',
    });
  };
}
