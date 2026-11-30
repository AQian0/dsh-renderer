# @aqian0/dsh-renderer

面向 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 的可视化与交互化渲染器插件（纯 TypeScript + ESM，零运行时依赖，基于 Vite+ `vp` + `pnpm` 构建）。

## 功能特性（Phase 1）

- **对话流 Fence 可视化渲染（`conversation.chat.markdown.fence`）**：
  - 支持 `html` / `htm` 与 `svg` 代码块，流式输出阶段保持原生代码高亮（零闪烁），完成后切换为可视化预览卡片（支持「预览 / 源码 / 下载 / 全屏 / 侧栏打开」）；
  - **HTML 双模安全沙箱**：默认采用静态安全模式（纯 TypeScript 净化 + 严格 CSP `script-src 'none'` + `<iframe sandbox="">`）；支持按需点击授权或配置开启交互模式（`Blob URL` + `<iframe sandbox="allow-scripts">`，严禁 `allow-same-origin`），具备 `postMessage` 限高自适应、宿主浅/深色主题同步与全局 LRU 休眠回收；
  - **SVG 静态矢量查看器**：自动补全缺失的 `xmlns="http://www.w3.org/2000/svg"` 并剥离脚本，通过 `Blob URL` 在 `<img>` 上下文静态渲染，支持 25%–400% 缩放、适应宽度与透明棋盘格切换。
- **右侧边栏 Artifact 工作台与全屏降级**：
  - 当宿主存在 `sidebarRight` / `sidebarRightTabs` 服务时，注册独立 `dsh-renderer:artifact` Tab，可将任意 HTML/SVG 产物投射到右侧边栏（支持停靠、悬浮与源码对照）；无侧栏服务时自动降级为 `shell.overlay` 全屏 Modal。
- **非破坏性行内富媒体补齐（`conversation.chat.turnTail`）**：
  - 扫描已完成轮次的 Assistant 正文（自动跳过代码块与行内代码），提取并渲染被内置 Markdown 忽略的 `![alt](data:image/*)`、裸 `<img ...>` 与裸 `<svg>` 片段，支持灯箱查看大图。
- **Host 配置下发与可选工具图像桥接**：
  - 通过 `webserver/index-inject` 将 `cordis.patch.yml` 中的插件配置安全下发至浏览器端；
  - 可选开启 `bridgeToolDataImages`，通过 `tools/post-execute` 将第三方工具返回的 `data:image/*` 转为 DSH 原生持久化图片附件（`ctx.attachments.saveImage`）。

## 配置项（`cordis.patch.yml`）

```yaml
- insert:
    - id: renderer
      name: '@aqian0/dsh-renderer'
      config:
        enableFencePreview: true
        fenceLanguages: [html, htm, svg]
        defaultView: preview # preview | code
        htmlInteractiveMode: click-to-run # off | click-to-run | auto
        allowExternalResources: false
        enableWorkbench: true
        enableTurnMediaFallback: true
        bridgeToolDataImages: false
        maxContentBytes: 524288
        inlineMaxHeight: 480
        maxActiveSandboxes: 6
```

## 目录结构

```text
.
├── .github/workflows/       # CI、npm OIDC 发布与过时 issue 清理
├── locale/                  # DSH 插件展示元数据（en / zh）
├── src/
│   ├── index.ts             # Host 插件入口（webserver/index-inject 与可选图像桥接）
│   ├── config.ts            # Schemastery 配置 schema 与规范化逻辑
│   ├── host/                # Host 侧辅助模块（media-bridge）
│   ├── shared/              # Host/Client 共享纯模块（默认配置、HTML/SVG 净化、媒体提取、LRU 沙箱核心）
│   ├── client.ts            # Web Client 入口（经 vite.client.config.ts 打包为单一 IIFE lib/client.js）
│   └── client/              # 浏览器渲染模块（styles/locales/theme/sandbox/svg-view/fence-layer/workbench/turn-media）
├── test/
│   ├── build.test.ts        # 构建产物、清单、工具链与客户端重执行守卫测试
│   ├── index.test.ts        # Host 入口、配置与工具图像桥接单元测试
│   ├── sanitize.test.ts     # HTML/SVG 净化与 CSP 安全单元测试
│   ├── media-extractor.test.ts # 正文媒体提取与代码块去重单元测试
│   └── sandbox.test.ts      # LRU 沙箱池、postMessage 校验与 ArtifactStore 单元测试
├── cordis.patch.yml         # DSH bundle patch
├── icon.svg                 # 36×36 自包含插件图标
├── pnpm-workspace.yaml      # pnpm overrides（对齐 vite-plus 内置 vite / vitest）
├── tsconfig.json            # Host ESM 构建配置
├── tsconfig.client.json     # Client 类型声明构建配置
├── tsconfig.test.json       # 全仓类型检查配置（noEmit）
├── vite.config.ts           # Oxfmt / Oxlint / Vitest 统一配置
└── vite.client.config.ts    # Client 单文件 IIFE 打包配置
```

## 快速开始

### 环境要求

- [Vite+ (`vp`)](https://viteplus.dev/)（自动管理 Node.js 与 `packageManager` 指定的 `pnpm`）
- Node.js 24+

### 安装依赖与常用命令

```bash
# 安装依赖（按 pnpm-lock.yaml 还原）
vp install

# 构建 lib/ 与 lib/types/（含 Host ESM 与 Client 单文件 IIFE）
vp run build

# 提交前完整质量门禁（Oxfmt + Oxlint + tsc typecheck + Vitest）
vp run test

# 单独运行测试或覆盖率
vp test
vp test --coverage

# 格式化 / 静态检查与自动修复
vp fmt
vp run check
vp run check:fix

# 本地干跑校验打包产物
vp pm pack --json -- --dry-run --ignore-scripts
```

## 本地安装到 DeepSeek Harness

DSH 加载本地目录 bundle 时不会自动执行编译，安装前请先运行一次构建：

```bash
vp run build
```

然后在 DeepSeek Harness 中打开 **插件（Plugins）** → **添加插件（Add plugin）**，选择本仓库根目录即可安装并启用。

## 许可证

[MIT](./LICENSE)
