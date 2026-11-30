# AGENTS.md

面向本仓库 AI 代理与开发者的开发说明。用户文档见 [README.md](./README.md)；内容以代码和 `vp run test` 为准。
本仓库自身是 **jj-colocated** 工作区，版本控制一律使用 jj。

## 项目速览

- `@aqian0/dsh-renderer`：面向 DeepSeek Harness 的可扩展渲染器插件包，纯 TypeScript + ESM，**零运行时依赖**。
- 入口结构（bundle patch 定义在 `cordis.patch.yml`）：
  - `src/index.ts`（`renderer`）：Host 侧 Cordis 插件入口，导出 `name` / `inject` / `Config` / `apply`；
  - `src/config.ts`：基于 `@deepseek-ai/schemastery` 的配置 schema 与规范化逻辑；
  - `src/client.ts`：Web 侧经典脚本入口（独立 `tsconfig.client.json` 编译为无 `import`/`export` 的 `lib/client.js`，包裹在 IIFE 中经 `window.__ModuleLoader__.load` 注册）。

## 环境与命令

- **工具链版本**：通过全局 `vp`（Vite+）统一管理环境与依赖（底层锁文件由 `packageManager: pnpm@12.23.0` 驱动）：Node.js 24+（CI 固定 Node 24）、`vite-plus@1.8.0`、`@vitest/coverage-v8@5.1.1`、`typescript@7.0.2`、`@types/node@26.6.11`。
- **首次准备**：仓库根执行 `vp install`（`pnpm-lock.yaml` 已提交）；查询 DSH API 可直接读本地 `node_modules/@deepseek-ai/*`。
- **构建/测试分工**：构建用 `tsc`（主包 `tsconfig.json` + 客户端 `tsconfig.client.json`，调用 `vp run build`）；格式化（Oxfmt）、lint（Oxlint）与单元测试/覆盖率（Vitest + v8）统一由 `vite.config.ts` 配置并经 `vp` 执行。

| 命令                                          | 作用                                                                             |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| `vp run test`                                 | 提交前完整门禁：`vp run check` → `vp run typecheck` → `vp test`                  |
| `vp test` / `vp test --coverage`              | 运行单元测试（Vitest）/ 生成 v8 覆盖率报告                                       |
| `vp run build`                                | 编译 `src/` → `lib/`（含 `lib/client.js`，不入库）                               |
| `vp run typecheck`                            | `tsc -p tsconfig.test.json`（覆盖 `src/`、`test/`、`vite.config.ts`）            |
| `vp check --deny-warnings` / `vp check --fix` | Oxfmt + Oxlint 检查（警告即失败）/ 自动修复（对应 `vp run check` / `check:fix`） |
| `vp fmt` / `vp fmt --check`                   | Oxfmt 格式化 / 只检查                                                            |

CI（`.github/workflows/ci.yml` / `release.yml`）使用固定 commit SHA 的 `voidzero-dev/setup-vp` 安装 `vp` 与 Node 24，执行 `vp install --frozen-lockfile` → `vp run test` → `vp pm pack --json -- --dry-run --ignore-scripts` 校验；`release.yml` 通过 npm OIDC 发布。

## 仓库结构

| 路径                        | 职责                                                                   |
| --------------------------- | ---------------------------------------------------------------------- |
| `src/index.ts`              | Host 插件入口（`name` / `inject` / `Config` / `apply`）                |
| `src/config.ts`             | Schemastery 配置 schema 与规范化函数                                   |
| `src/client.ts`             | 经典脚本客户端入口（经 `tsconfig.client.json` 编译为 `lib/client.js`） |
| `cordis.patch.yml`          | DSH bundle patch                                                       |
| `locale/en.json`、`zh.json` | 插件商店 / 设置页展示元信息                                            |
| `icon.svg`                  | 自包含 36×36 插件图标                                                  |
| `test/build.test.ts`        | 构建产物、清单、locale/icon、工具链与经典脚本复执守卫测试              |
| `test/index.test.ts`        | Host 入口与配置单元测试                                                |

## 代码约定与打包守卫

- TypeScript strict + `erasableSyntaxOnly` + `verbatimModuleSyntax`：禁用 `enum`/`namespace`/参数属性，类型导入用 `import type`，相对导入带 `.ts` 扩展名。
- 格式与 lint 统一由 `vite.config.ts` 管理（`printWidth: 120`、`singleQuote`、2 空格、LF）。改动后运行 `vp fmt` 与 `vp run test`，禁止用注释绕过 lint 告警。源码与测试注释用英文，用户文档用中文。
- **客户端脚本约束**：`src/client.ts` 必须保持无运行时 `import`/`export`，整文件包裹在 IIFE 中，确保 HMR 或插件升级重执行时不触发顶层重声明、不泄漏全局变量。
- **新增公开子路径**时同步三处：`src/<name>.ts`、`package.json` 的 `exports`/`files` 与 `tsconfig.test.json` 的 `paths`（`./client` 为经典脚本不进 `paths`）；同时更新 `.github/workflows/release.yml` 的 tarball 校验列表。
- **peerDependencies 约束**：`@deepseek-ai/*` peer 依赖必须使用 caret 范围（`^x.y.z`），禁止精确钉版；升级 `vite-plus` 时同步更新 `pnpm-workspace.yaml` 中的 `vite@*` / `vitest@*` overrides 与 `@vitest/coverage-v8`。

## 版本控制与发布

- 工作副本 `@` 即提交：`jj commit -m "…"`（或 `jj describe` + `jj new`），提交后执行 `jj bookmark set main -r @-`。**禁止 git 写操作**。
- 提交信息严格采用 **`type(scope): 中文描述` 的仅标题风格**（无正文 body；类型：`feat` / `fix` / `refactor` / `docs` / `style` / `test` / `chore` / `ci` / `build`）。未获明确要求不要 push。
- `lib/`、`coverage/`、`node_modules/`、`scratch/`、`*.tgz` 均已忽略；**`pnpm-lock.yaml` 必须提交**。
- 发版步骤：改 `package.json` 版本 → `jj commit -m "chore(release): 发布 vX.Y.Z"` → `jj bookmark set main -r @-` → `jj tag set -r @- vX.Y.Z` → `jj git push --bookmark main` 与 `jj git push --tag vX.Y.Z`（触发 `release.yml`）。

## 提交前检查

- [ ] `vp run test` 全绿（`vp check --deny-warnings` → `typecheck` → `vp test`）
- [ ] `jj diff` 仅含预期改动，未混入构建产物或临时文件
- [ ] 用户可见变更已同步 `README.md` 与对应 `locale/*.json`
- [ ] 未新增不必要运行时依赖，依赖变更已更新 `pnpm-lock.yaml`
