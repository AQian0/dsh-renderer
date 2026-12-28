# AGENTS.md

面向本仓库 AI 代理与开发者的开发说明。用户文档见 [README.md](./README.md)；内容以代码和 `vp run test` 为准。
本仓库自身是 **jj-colocated** 工作区，版本控制一律使用 jj。

## 项目速览

- `@aqian0/dsh-renderer`：面向 DeepSeek Harness 的可扩展渲染器插件包，纯 TypeScript + ESM，Host 侧**零运行时依赖**（`@shikijs/*` 作为 `devDependencies` 在构建时打包进 `lib/client.js`）。
- 入口结构（bundle patch 定义在 `cordis.patch.yml`）：
  - `src/index.ts`（`renderer`）：Host 侧 Cordis 插件入口，导出 `name` / `inject` / `Config` / `apply`，通过 `webserver/index-inject` 下发配置并支持可选 `tools/post-execute` 图像附件桥接；
  - `src/config.ts`：基于 `@deepseek-ai/schemastery` 的配置 schema 与规范化逻辑（共享纯默认值在 `src/shared/config-defaults.ts`）；
  - `src/client.ts` + `src/client/*`：Web 侧客户端模块（经 `tsconfig.client.json` 生成声明 + `vite.client.config.ts` 打包为无 `import`/`export` 的单一匿名 IIFE `lib/client.js`，经 `window.__ModuleLoader__.load` 注册）。

## 环境与命令

- **工具链与运行时版本**：通过全局 `vp`（Vite+）统一管理环境与依赖（底层锁文件由 `packageManager: pnpm@12.23.0` 驱动）：DSH `0.4.x`（`engines.dsh`，锁定 0.4 minor 线）、Node.js `^24.22.3 || >=26.13.1`（`engines.node`，CI 固定 Node 24）、`vite-plus@1.8.0`、`@vitest/coverage-v8@5.1.1`、`typescript@7.0.2`、`@types/node@26.6.11`。
- 测试使用与宿主版本一致的 `@deepseek-ai/dsh-system-prompt` 检查提示词排序。该包仅供开发测试，客户端保持零运行时依赖。
- **首次准备**：仓库根执行 `vp install`（`pnpm-lock.yaml` 已提交）；查询 DSH API 可直接读本地 `node_modules/@deepseek-ai/*`。
- **构建/测试分工**：Host 构建用 `tsc -p tsconfig.json`，Client 声明用 `tsc -p tsconfig.client.json`，Client 单文件 IIFE 用 `vp build --config vite.client.config.ts`（统一经 `vp run build` 调用）；格式化（Oxfmt）、lint（Oxlint）与单元测试/覆盖率（Vitest + v8）统一由 `vite.config.ts` 配置并经 `vp` 执行。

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

| 路径                            | 职责                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| `src/index.ts`                  | Host 插件入口（`name` / `inject` / `Config` / `apply`）                                 |
| `src/config.ts`                 | Schemastery 配置 schema 与规范化函数                                                    |
| `src/host/artifact-tool.ts`     | `render_artifact` 工具定义（含 `host: 'independent'` 与原生 `ToolDefinition.guidance`） |
| `src/host/artifact-skill.ts`    | 内置 `visual-artifact` 运行时技能定义（注册到 `ctx.skills`）                            |
| `src/host/media-bridge.ts`      | 可选 `tools/post-execute` base64 图像转 DSH 原生附件桥接                                |
| `src/shared/*`                  | Host/Client 共享纯模块（默认配置、HTML/SVG 净化与 CSP、媒体提取、LRU 沙箱与 Artifact）  |
| `src/client.ts`、`src/client/*` | Web 客户端模块（经 `vite.client.config.ts` 打包为单文件 IIFE `lib/client.js`）          |
| `cordis.patch.yml`              | DSH bundle patch                                                                        |
| `locale/en.json`、`zh.json`     | 插件商店 / 设置页展示元信息                                                             |
| `icon.svg`                      | 自包含 36×36 插件图标                                                                   |
| `test/build.test.ts`            | 构建产物、清单、locale/icon、工具链与客户端复执/槽位注册守卫测试                        |
| `test/index.test.ts`            | Host 入口、配置与图像桥接单元测试                                                       |
| `test/theme.test.ts`            | 客户端 `ThemeSnapshot.active.colorScheme` 主题桥接与回退单元测试                        |
| `test/artifact-*.test.ts`       | `render_artifact` 流式参数解析、一等节点提升与资源恢复测试                              |
| `test/sanitize.test.ts`         | HTML/SVG 净化、CSP 与沙箱文档安全测试                                                   |
| `test/media-extractor.test.ts`  | 正文媒体提取与代码块隔离测试                                                            |
| `test/sandbox.test.ts`          | LRU 沙箱池、postMessage 校验与 ArtifactStore 单元测试                                   |

## 代码约定与打包守卫

- TypeScript strict + `erasableSyntaxOnly` + `verbatimModuleSyntax`：禁用 `enum`/`namespace`/参数属性，类型导入用 `import type`，相对导入带 `.ts` 扩展名。
- 格式与 lint 统一由 `vite.config.ts` 管理（`printWidth: 120`、`singleQuote`、2 空格、LF）。改动后运行 `vp fmt` 与 `vp run test`，禁止用注释绕过 lint 告警。源码与测试注释用英文，用户文档用中文。
- **客户端脚本约束**：`lib/client.js` 必须由 `vite.client.config.ts` 打包为无顶层 `import`/`export` 的单一匿名 IIFE，不得引入 Schemastery 或 DSH 内部 UI 包，确保 HMR 或插件升级重执行时不触发顶层重声明、不泄漏全局变量。
- **新增公开子路径**时同步三处：`src/<name>.ts`、`package.json` 的 `exports`/`files` 与 `tsconfig.test.json` 的 `paths`（`./client` 为经典脚本不进 `paths`）；同时更新 `.github/workflows/release.yml` 的 tarball 校验列表。
- **版本与 peerDependencies 约束**：`engines.dsh` 使用 minor 线范围（如 `"0.4.x"`）锁定兼容的 DSH 次版本（DSH 校验启用 `includePrerelease: true`，`0.4.x` 同时覆盖 `0.4.0-rc.1` 等 0.4 预发布版与 0.4 正式版，并拒绝 `0.5.x`）；`@deepseek-ai/*` peer 依赖必须使用 caret 范围（`^x.y.z`），禁止精确钉版；升级 `vite-plus` 时同步更新 `pnpm-workspace.yaml` 中的 `vite@*` / `vitest@*` overrides 与 `@vitest/coverage-v8`。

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
