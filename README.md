# @aqian0/dsh-renderer

面向 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 的可扩展渲染器插件项目（基于 Vite+ `vp` + `pnpm` + TypeScript 构建）。

## 目录结构

```text
.
├── .github/workflows/   # CI、npm OIDC 发布与过时 issue 清理
├── locale/              # DSH 插件展示元数据（en / zh）
├── src/
│   ├── index.ts         # Host 插件入口（name / inject / Config / apply）
│   ├── config.ts        # Schemastery 配置 schema
│   └── client.ts        # Web Client 经典脚本入口（IIFE + __ModuleLoader__）
├── test/
│   ├── build.test.ts    # 构建产物、清单、工具链与客户端重执行守卫测试
│   └── index.test.ts    # Host 入口单元测试
├── cordis.patch.yml     # DSH bundle patch
├── icon.svg             # 36×36 自包含插件图标
├── pnpm-workspace.yaml  # pnpm overrides（对齐 vite-plus 内置 vite / vitest）
├── tsconfig.json        # Host ESM 构建配置
├── tsconfig.client.json # Client 经典脚本构建配置
├── tsconfig.test.json   # 全仓类型检查配置（noEmit）
└── vite.config.ts       # Oxfmt / Oxlint / Vitest 统一配置
```

## 快速开始

### 环境要求

- [Vite+ (`vp`)](https://viteplus.dev/)（自动管理 Node.js 与 `packageManager` 指定的 `pnpm`）
- Node.js 24+

### 安装依赖与常用命令

```bash
# 安装依赖（按 pnpm-lock.yaml 还原）
vp install

# 构建 lib/ 与 lib/types/（含 Host ESM 与 Client 经典脚本）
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
