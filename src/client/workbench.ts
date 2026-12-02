/**
 * Artifact workbench rendered either in DSH's right Sidebar (`sidebar.right.pane.tab`)
 * or inside a fullscreen overlay modal (`shell.overlay`) when the Sidebar service
 * is unavailable or the user explicitly requests Fullscreen.
 *
 * Supports interactive HTML previews, zoomable SVG previews, and full-height
 * Shiki-highlighted code/document artifacts.
 *
 * @module dsh-renderer/client/workbench
 */

import {
  classifyContentCategory,
  fileExtensionForFence,
  formatFenceLanguageLabel,
} from '../shared/content-complexity.ts';
import { ARTIFACT_RESOURCE_PROTOCOL, isArtifactResourceAddress, type ArtifactRecord } from '../shared/sandbox-core.ts';
import { copyTextToClipboard, createHighlightedCodeViewComponent } from './code-view.ts';
import { renderIcon, type IconName } from './icons.ts';
import { createHtmlSandboxComponent, downloadTextFile } from './sandbox.ts';
import { createSvgViewerComponent } from './svg-view.ts';
import type { ClientContext, ClientEnv, ClientSidebarRightTabsService, SidebarRightTabProps } from './types.ts';

/** Stable tab implementation id registered in `sidebarRightTabs` and `sidebar.right.pane.tab`. */
export const WORKBENCH_TAB_ID = '@aqian0/dsh-renderer/workbench';

/** Tab kind claimed by `@aqian0/dsh-renderer` for `dsh-resource://dsh-renderer/artifact/**`. */
export const WORKBENCH_TAB_KIND = 'dsh-renderer:artifact';

/** Choose the tab/document icon matching an artifact's kind and language. */
export function iconForArtifact(record: ArtifactRecord | undefined): IconName {
  if (record === undefined || record.kind === 'html') return 'htmlDoc';
  if (record.kind === 'svg') return 'svgDoc';
  const category = classifyContentCategory(record.lang ?? '');
  return category === 'markdown' ? 'textDoc' : 'codeDoc';
}

/** Subscribe React components to {@link ArtifactStore} updates. */
function useArtifactStoreTick(env: ClientEnv): number {
  const { React, artifacts } = env;
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => artifacts.subscribe(() => setTick((n) => n + 1)), []);
  return tick;
}

/** Shared body used inside both the right-Sidebar tab and the fullscreen modal. */
function createArtifactViewComponent(env: ClientEnv) {
  const { React, t } = env;
  const h = React.createElement;
  const HtmlSandbox = createHtmlSandboxComponent(env);
  const SvgViewer = createSvgViewerComponent(env);
  const HighlightedCodeView = createHighlightedCodeViewComponent(env);

  return function ArtifactView(props: {
    readonly record: ArtifactRecord | undefined;
    readonly resourceStatus?: 'none' | 'loading' | 'live' | 'failed' | undefined;
    readonly onClose?: (() => void) | undefined;
  }): unknown {
    const [view, setView] = React.useState<'preview' | 'code'>('preview');
    const [mountedCode, setMountedCode] = React.useState(false);
    const [wrapped, setWrapped] = React.useState(true);
    const [copied, setCopied] = React.useState(false);
    const [runtimeError, setRuntimeError] = React.useState<string | null>(null);
    const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    React.useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      };
    }, []);

    if (props.record === undefined) {
      const emptyCopy =
        props.resourceStatus === 'loading'
          ? t('artifactLoading')
          : props.resourceStatus === 'failed'
            ? t('artifactNotFound')
            : t('artifactMissing');
      return h('div', { className: 'dshr-sleeping', role: 'status' }, emptyCopy);
    }

    const record = props.record;
    const isCodeOnly = record.kind === 'code';
    const isSvg = record.kind === 'svg';
    const codeLang = record.lang ?? (isSvg ? 'svg' : 'html');
    const effectiveView: 'preview' | 'code' = isCodeOnly ? 'code' : view;

    const selectView = (next: 'preview' | 'code'): void => {
      if (next === 'code' && !mountedCode) setMountedCode(true);
      setView(next);
    };

    const handleCopy = (): void => {
      void copyTextToClipboard(record.code).then((ok) => {
        if (!ok) return;
        setCopied(true);
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => {
          setCopied(false);
          copyTimerRef.current = null;
        }, 1200);
      });
    };

    const handleDownload = (): void => {
      const ext = fileExtensionForFence(record.kind, record.lang);
      const mime = isSvg
        ? 'image/svg+xml;charset=utf-8'
        : record.kind === 'html'
          ? 'text/html;charset=utf-8'
          : 'text/plain;charset=utf-8';
      downloadTextFile(`${record.id}.${ext}`, record.code, mime);
    };

    return h(
      'div',
      { className: 'dshr-workbench', 'data-dshr-workbench-kind': record.kind },
      h(
        'div',
        { className: 'dshr-toolbar' },
        h(
          'div',
          { className: 'dshr-toolbar-group' },
          h('span', { className: 'dshr-workbench-title', title: record.title }, record.title),
          isCodeOnly
            ? h('span', { className: 'dshr-lang' }, formatFenceLanguageLabel(codeLang))
            : h(
                'div',
                { className: 'dshr-seg', role: 'tablist' },
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'tab',
                    className: 'dshr-seg-btn',
                    'data-active': effectiveView === 'preview' ? 'true' : 'false',
                    'aria-selected': effectiveView === 'preview',
                    onClick: () => selectView('preview'),
                  },
                  t('preview'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'tab',
                    className: 'dshr-seg-btn',
                    'data-active': effectiveView === 'code' ? 'true' : 'false',
                    'aria-selected': effectiveView === 'code',
                    onClick: () => selectView('code'),
                  },
                  t('code'),
                ),
              ),
        ),
        h(
          'div',
          { className: 'dshr-actions' },
          effectiveView === 'code'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dshr-icon-btn',
                  title: t('wrap'),
                  'aria-label': t('wrap'),
                  'aria-pressed': wrapped,
                  onClick: () => setWrapped((prev) => !prev),
                },
                renderIcon(React, 'wrap', 14),
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'dshr-icon-btn',
              title: copied ? t('copied') : t('copy'),
              'aria-label': copied ? t('copied') : t('copy'),
              onClick: handleCopy,
            },
            renderIcon(React, copied ? 'check' : 'copy', 14),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dshr-icon-btn',
              title: t('download'),
              'aria-label': t('download'),
              onClick: handleDownload,
            },
            renderIcon(React, 'download', 14),
          ),
          props.onClose !== undefined
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dshr-icon-btn',
                  title: t('close'),
                  'aria-label': t('close'),
                  onClick: props.onClose,
                },
                renderIcon(React, 'close', 14),
              )
            : null,
        ),
      ),
      h(
        'div',
        { className: 'dshr-workbench-body' },
        isCodeOnly || mountedCode
          ? h(
              'div',
              {
                style:
                  effectiveView === 'code'
                    ? { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }
                    : { display: 'none' },
              },
              h(HighlightedCodeView, {
                code: record.code,
                lang: codeLang,
                wrapped,
                fillHeight: true,
              }),
            )
          : null,
        !isCodeOnly
          ? h(
              'div',
              {
                style:
                  effectiveView === 'preview'
                    ? { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }
                    : { display: 'none' },
              },
              isSvg
                ? h(SvgViewer, { key: record.id, code: record.code, maxHeight: 2000, fillHeight: true })
                : h(HtmlSandbox, {
                    key: record.id,
                    sandboxId: `workbench-${record.id}`,
                    code: record.code,
                    maxHeight: 2000,
                    fillHeight: true,
                    visible: effectiveView === 'preview',
                    onRuntimeError: setRuntimeError,
                  }),
            )
          : null,
        !isCodeOnly && runtimeError !== null && effectiveView === 'preview'
          ? h('div', { className: 'dshr-error', role: 'alert' }, `${t('runtimeError')}: ${runtimeError}`)
          : null,
      ),
    );
  };
}

/**
 * Register the right-Sidebar workbench tab (when `sidebarRightTabs` is available)
 * and the `shell.overlay` fullscreen modal fallback.
 */
export function registerWorkbench(ctx: ClientContext, env: ClientEnv): () => void {
  const { React, artifacts, t } = env;
  const h = React.createElement;
  const ArtifactView = createArtifactViewComponent(env);
  const disposers: Array<() => void> = [];

  // 1. Optional right-Sidebar tab registration (`dsh-resource://dsh-renderer/**`).
  if (env.config.enableWorkbench) {
    const resolveTabAddress = (props: SidebarRightTabProps): string => {
      const tab = props.useTabInfo?.()?.tab;
      return tab?.navigation?.address ?? tab?.contentId ?? '';
    };

    const SidebarArtifactTab = (props: SidebarRightTabProps): unknown => {
      useArtifactStoreTick(env);
      const address = resolveTabAddress(props);
      const resource = props.useResource?.(address);
      const record = resource?.value ?? artifacts.getByAddress(address);
      return h(ArtifactView, { record, resourceStatus: resource?.status });
    };

    const SidebarArtifactTitle = (props: SidebarRightTabProps): unknown => {
      useArtifactStoreTick(env);
      const tab = props.useTabInfo?.()?.tab;
      const address = tab?.navigation?.address ?? tab?.contentId ?? '';
      const resource = props.useResource?.(address);
      const record = resource?.value ?? artifacts.getByAddress(address);
      const iconName = iconForArtifact(record);
      const label = record?.title ?? tab?.title ?? t('artifactTabTitle');
      return h(
        React.Fragment,
        null,
        h('span', { className: 'dshr-tab-title-icon', 'aria-hidden': true }, renderIcon(React, iconName, 16)),
        label,
      );
    };

    const registerSidebarTab = (
      targetCtx: ClientContext,
      tabsRegistry: ClientSidebarRightTabsService,
    ): (() => void) => {
      const localDisposers: Array<() => void> = [];
      localDisposers.push(
        tabsRegistry.register({
          id: WORKBENCH_TAB_ID,
          kind: WORKBENCH_TAB_KIND,
          patterns: [`dsh-resource://${ARTIFACT_RESOURCE_PROTOCOL}/**`],
          priority: 'extension',
          canOpen: isArtifactResourceAddress,
          title: (address: string) => artifacts.getByAddress(address)?.title ?? t('artifactTabTitle'),
          keepMounted: false,
        }),
      );

      const slots = targetCtx.slots ?? ctx.slots;
      const stopBody = slots?.inject('sidebar.right.pane.tab', () =>
        slots?.register({ name: 'sidebar.right.pane.tab', key: WORKBENCH_TAB_ID }, SidebarArtifactTab),
      );
      if (typeof stopBody === 'function') {
        localDisposers.push(stopBody);
      }

      const stopTitle = slots?.inject('sidebar.right.pane.tab.title', () =>
        slots?.register({ name: 'sidebar.right.pane.tab.title', key: WORKBENCH_TAB_ID }, SidebarArtifactTitle),
      );
      if (typeof stopTitle === 'function') {
        localDisposers.push(stopTitle);
      }

      return () => {
        for (const dispose of localDisposers.reverse()) {
          try {
            dispose();
          } catch {
            // Keep unwinding remaining registrations.
          }
        }
      };
    };

    try {
      const tabsRegistry = ctx.get?.('sidebarRightTabs') as ClientSidebarRightTabsService | undefined;
      if (tabsRegistry !== undefined && typeof tabsRegistry.register === 'function') {
        disposers.push(registerSidebarTab(ctx, tabsRegistry));
      } else if (typeof ctx.inject === 'function') {
        const fiber = ctx.inject(['sidebarRightTabs'], (scopedCtx) => {
          const lateRegistry = scopedCtx.get?.('sidebarRightTabs') as ClientSidebarRightTabsService | undefined;
          if (lateRegistry === undefined || typeof lateRegistry.register !== 'function') return;
          const cleanup = registerSidebarTab(scopedCtx, lateRegistry);
          if (typeof scopedCtx.effect === 'function') {
            scopedCtx.effect(() => cleanup, 'dsh-renderer: sidebar-tab');
          } else {
            disposers.push(cleanup);
          }
        }) as { dispose?: () => void } | undefined;
        if (typeof fiber?.dispose === 'function') {
          disposers.push(() => {
            fiber.dispose?.();
          });
        }
      }
    } catch {
      // Right-Sidebar services are optional; modal fallback remains available.
    }
  }

  // 2. Fullscreen modal overlay registered in `shell.overlay`.
  const FullscreenArtifactModal = (): unknown => {
    useArtifactStoreTick(env);
    const record = artifacts.getModalArtifact();

    React.useEffect(() => {
      if (record === undefined || typeof window === 'undefined') return;
      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          artifacts.closeModal();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
      };
    }, [record]);

    if (record === undefined) return null;

    return h(
      'div',
      {
        className: 'dshr-modal-backdrop',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': record.title,
        onClick: (event: MouseEvent) => {
          if (event.target === event.currentTarget) {
            artifacts.closeModal();
          }
        },
      },
      h('div', { className: 'dshr-modal-panel' }, h(ArtifactView, { record, onClose: () => artifacts.closeModal() })),
    );
  };

  const stopOverlay = ctx.slots?.inject('shell.overlay', () =>
    ctx.slots?.register(
      { name: 'shell.overlay', id: '@aqian0/dsh-renderer/modal', order: 50 },
      FullscreenArtifactModal,
    ),
  );
  if (typeof stopOverlay === 'function') {
    disposers.push(stopOverlay);
  }

  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
        // Keep unwinding remaining registrations.
      }
    }
  };
}
