/**
 * Client-side localization dictionaries (`dshRenderer` namespace).
 *
 * Both `zh` and `en` MUST carry the exact same set of keys (`test/build.test.ts` enforces this).
 *
 * @module dsh-renderer/client/locales
 */

/** Client locale namespace registered with `ctx.locale`. */
export const LOCALE_NAMESPACE = 'dshRenderer';

/** Complete English baseline dictionary. */
export const EN_DICT = {
  title: 'Custom renderer',
  preview: 'Preview',
  code: 'Code',
  staticBadge: 'Static',
  interactiveBadge: 'Interactive',
  enableInteractive: 'Run scripts',
  disableInteractive: 'Static mode',
  openWorkbench: 'Workbench',
  fullscreen: 'Fullscreen',
  close: 'Close',
  download: 'Download',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomFit: 'Fit',
  checkerboard: 'Grid background',
  sleepingNotice: 'Interactive sandbox paused to save memory.',
  wakeUp: 'Resume preview',
  oversizeNotice: 'Preview skipped: content exceeds the configured byte limit.',
  invalidSvg: 'Unable to render SVG markup; showing source code.',
  runtimeError: 'Sandbox script error',
  sandboxFrameTitle: 'Sandboxed HTML preview',
  svgPreviewAlt: 'Rendered SVG preview',
  artifactMissing: 'This preview artifact is no longer available in memory.',
  artifactTabTitle: 'Preview',
  turnMediaHeading: 'Inline visual media',
  openImage: 'Inspect image',
} as const;

/** Exact locale key union derived from {@link EN_DICT}. */
export type LocaleKey = keyof typeof EN_DICT;

/** Complete Chinese dictionary with identical keys to {@link EN_DICT}. */
export const ZH_DICT: Record<LocaleKey, string> = {
  title: '自定义渲染器',
  preview: '预览',
  code: '源码',
  staticBadge: '静态安全',
  interactiveBadge: '交互沙箱',
  enableInteractive: '启用交互',
  disableInteractive: '切换静态',
  openWorkbench: '侧栏打开',
  fullscreen: '全屏',
  close: '关闭',
  download: '下载',
  zoomIn: '放大',
  zoomOut: '缩小',
  zoomFit: '适应',
  checkerboard: '透明网格',
  sleepingNotice: '交互沙箱已休眠以节省内存。',
  wakeUp: '恢复预览',
  oversizeNotice: '内容超过配置的字节上限，已自动回退为源码视图。',
  invalidSvg: '无法解析 SVG 内容，已回退为源码视图。',
  runtimeError: '沙箱脚本运行错误',
  sandboxFrameTitle: '沙箱 HTML 预览',
  svgPreviewAlt: 'SVG 矢量预览',
  artifactMissing: '当前预览产物已不在内存中。',
  artifactTabTitle: '预览工作台',
  turnMediaHeading: '行内视觉媒体',
  openImage: '查看大图',
};

/** Registered dictionary bundle handed to `ctx.locale.register`. */
export const DICTIONARIES: Record<'zh' | 'en', Record<LocaleKey, string>> = {
  zh: ZH_DICT,
  en: EN_DICT,
};
