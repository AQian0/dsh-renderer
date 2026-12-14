# @aqian0/dsh-renderer

面向 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 的可视化与交互化渲染器插件（纯 TypeScript + ESM，零运行时依赖，基于 Vite+ `vp` + `pnpm` 构建）。

## 功能特性（Phase 1）

- **原生 `render_artifact` 工具、对话流一等常驻卡片与内置 `visual-artifact` 技能（Host `ctx.tools` + `ctx.skills` + Client `uiConversation` + `ctx.resources`）**：
  - 默认注册 `render_artifact` 工具（声明 `host: 'independent'` 支持远程执行主机，并通过 DSH 0.3.0 原生 `ToolDefinition.guidance` 绑定位于文件交付规则之后的意图驱动提示词引导，自动兼容 Native / PTC 根注册表与 `ctx.tools.restrict()` 裁剪）以及内置 `visual-artifact` 技能（自然融入 DSH `<available_skills>` 目录，也支持用户在输入框输入 `/visual-artifact` 一键唤起）；
  - 通过 `ctx.uiConversation.events.register` 将 `render_artifact` 提升为 `groupTree: 'turn'` 的独立对话流节点（兼容 Native 与 PTC 两种工具调用），在 DSH `Standard`/`Compact`/`Detailed`/`Verbose` 所有工作详情模式下，从流式第 1 个 token 起至轮次结束都直接呈现在对话流中，不再被过程组与整轮折叠隐藏；
  - 实时新生成的 `render_artifact` 首次完成时默认自动在右侧边栏展开（`autoOpenArtifact: true`），历史回放、切换会话与加载更早消息保持按需点击不误弹；
  - 注册 `ctx.resources` 协议提供者（`dsh-resource://dsh-renderer/**`），刷新页面后已打开的侧栏 Artifact 标签自动从 DSH Session 日志按需恢复，不再丢失。
- **对话流 Fence 可视化渲染与流式提前折叠（`conversation.chat.markdown.fence`）**：
  - 支持 `html`（含 `htm`/`xhtml` 别名）与 `svg`（含 `svg+xml` 别名及含 `<svg>` 根节点的 `xml` 围栏嗅探，普通 XML 零误伤），并在流式输出期间对高复杂度内容提前折叠为「生成中」文档卡片，避免先刷出几百行代码再突然塌缩；轻量片段仍保持原位流式高亮与行内渲染；
  - **高复杂度内容自动侧栏展开卡片（Antigravity / DSH 原生卡片风格）**：不局限于 HTML——当 HTML（完整页面、交互脚本、全屏视口布局或 Canvas/WebGL）、SVG（大型架构图、密集图元/文字节点）或任意其他语言的代码块/文档（超长代码模块、多节 Markdown 文档、大型 JSON/YAML/SQL 数据、多文件 Diff 等）复杂度过高时（或围栏元信息标注 `sidebar`/`artifact`/`document`），对话流中自动折叠为符合 DSH 原生视觉风格的整卡可点击展开卡片（按类型匹配图标、自动提取标题、行数与体积及右侧轻箭头指示），点击任意区域即可在右侧边栏工作台打开展示（围栏元信息标注 `inline` 或关闭 `complexContentToSidebar` 可强制保留行内）；
  - **Shiki 原生语法高亮**：内置 `@shikijs/core` + `@shikijs/engine-javascript`（纯 JS 正则引擎，无 WASM）及常用语言语法包（`html`/`css`/`js`/`ts`/`xml`/`json`/`yaml`/`markdown`/`python`/`bash`/`sql`/`go`/`rust`/`diff`），直接复用 DSH 的 `--shiki-*` 主题变量，在对话流卡片、右侧工作台与全屏弹窗中提供一致的浅/深色源码高亮；
  - **HTML 交互沙箱**：直接在隔离的不透明沙箱（`Blob URL` + `<iframe sandbox="allow-scripts">`，严禁 `allow-same-origin`）中运行，具备内容高度自动贴合、宿主浅/深色主题同步与全局 LRU 休眠回收；
  - **SVG 静态矢量查看器**：自动补全缺失的 `xmlns="http://www.w3.org/2000/svg"` 并剥离脚本，通过 `Blob URL` 在 `<img>` 上下文静态渲染，支持 25%–400% 缩放、适应宽度与透明棋盘格切换。
- **右侧边栏 Artifact 工作台与全屏降级**：
  - 当宿主存在 `sidebarRight` / `sidebarRightTabs` 服务时，注册独立 `dsh-renderer:artifact` Tab 与自定义标签标题图标，可将任意 HTML/SVG 产物投射到右侧边栏（同内容重复点击自动聚焦复用已有标签，支持停靠、悬浮与源码对照）；无侧栏服务时自动降级为 `shell.overlay` 全屏 Modal。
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
        fenceLanguages: [html, svg]
        defaultView: preview # preview | code
        allowExternalResources: false
        enableWorkbench: true
        complexContentToSidebar: true
        enableArtifactTool: true
        enableArtifactSkill: true
        autoOpenArtifact: true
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
│   ├── host/                # Host 侧辅助模块（render_artifact 工具与提示词、media-bridge）
│   ├── shared/              # Host/Client 共享纯模块（默认配置、多类型内容复杂度分析、HTML/SVG 净化、媒体提取、LRU 沙箱核心）
│   ├── client.ts            # Web Client 入口（经 vite.client.config.ts 打包为单一 IIFE lib/client.js）
│   └── client/              # 浏览器渲染模块（styles/locales/theme/sandbox/svg-view/fence-layer/workbench/turn-media）
├── test/
│   ├── build.test.ts        # 构建产物、清单、工具链与客户端重执行守卫测试
│   ├── content-complexity.test.ts # HTML/SVG/Markdown/数据/代码复杂度判定与标题提取单元测试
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

- DeepSeek Harness `0.3.x`（`engines.dsh: "0.3.x"`，兼容 `0.3.0-rc.2` 等 0.3 预发布版与正式版）
- [Vite+ (`vp`)](https://viteplus.dev/)（自动管理 Node.js 与 `packageManager` 指定的 `pnpm`）
- Node.js `24.22.3+`（24.x）或 `26.13.1+`（与 DSH 0.3.0 `engines.node` 一致）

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
