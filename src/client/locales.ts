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
  copy: 'Copy code',
  copied: 'Copied',
  wrap: 'Toggle word wrap',
  openWorkbench: 'Workbench',
  fullscreen: 'Fullscreen',
  close: 'Close',
  download: 'Download',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomFit: 'Fit',
  checkerboard: 'Grid background',
  sleepingNotice: 'HTML sandbox paused to save memory.',
  wakeUp: 'Resume preview',
  oversizeNotice: 'Preview skipped: content exceeds the configured byte limit.',
  invalidSvg: 'Unable to render SVG markup; showing source code.',
  runtimeError: 'Sandbox script error',
  sandboxFrameTitle: 'Sandboxed HTML preview',
  svgPreviewAlt: 'Rendered SVG preview',
  artifactMissing: 'This preview artifact is no longer available in memory.',
  artifactLoading: 'Loading artifact…',
  artifactNotFound: 'This artifact could not be found in the session history.',
  artifactReceiptOpen: 'Open',
  artifactTabTitle: 'Preview',
  htmlDocument: 'HTML Document',
  svgDocument: 'SVG Graphic',
  markdownDocument: 'Markdown Document',
  codeDocument: '{lang} Document',
  generatingDocument: 'Generating document…',
  openDocumentNamed: 'Open document in sidebar: {title}',
  docMeta: '{type} · {lines} lines · {size}',
  docStreamingMeta: '{type} · Generating… · {lines} lines · {size}',
  docStreamingSizeMeta: '{type} · Generating… · {size}',
  docStreamingBareMeta: '{type} · Generating…',
  artifactError: 'Failed to render document',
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
  copy: '复制代码',
  copied: '已复制',
  wrap: '切换自动换行',
  openWorkbench: '侧栏打开',
  fullscreen: '全屏',
  close: '关闭',
  download: '下载',
  zoomIn: '放大',
  zoomOut: '缩小',
  zoomFit: '适应',
  checkerboard: '透明网格',
  sleepingNotice: 'HTML 沙箱已休眠以节省内存。',
  wakeUp: '恢复预览',
  oversizeNotice: '内容超过配置的字节上限，已自动回退为源码视图。',
  invalidSvg: '无法解析 SVG 内容，已回退为源码视图。',
  runtimeError: '沙箱脚本运行错误',
  sandboxFrameTitle: '沙箱 HTML 预览',
  svgPreviewAlt: 'SVG 矢量预览',
  artifactMissing: '当前预览产物已不在内存中。',
  artifactLoading: '正在恢复预览产物…',
  artifactNotFound: '会话历史中未找到该预览产物。',
  artifactReceiptOpen: '打开',
  artifactTabTitle: '预览工作台',
  htmlDocument: 'HTML 文档',
  svgDocument: 'SVG 矢量图',
  markdownDocument: 'Markdown 文档',
  codeDocument: '{lang} 文档',
  generatingDocument: '正在生成文档…',
  openDocumentNamed: '在侧边栏打开文档：{title}',
  docMeta: '{type} · {lines} 行 · {size}',
  docStreamingMeta: '{type} · 生成中 · {lines} 行 · {size}',
  docStreamingSizeMeta: '{type} · 生成中 · {size}',
  docStreamingBareMeta: '{type} · 正在生成…',
  artifactError: '文档渲染失败',
  turnMediaHeading: '行内视觉媒体',
  openImage: '查看大图',
};

/** Registered dictionary bundle handed to `ctx.locale.register`. */
export const DICTIONARIES: Record<'zh' | 'en', Record<LocaleKey, string>> = {
  zh: ZH_DICT,
  en: EN_DICT,
};
