# BFace 开发手册（开发哲学 · 规范 · 日志 · 手册地图）

> 适用对象：维护 BFace 的开发者与 AI Agent。本文是开发流程的唯一入口；
> 涉及**当前实现**以 [SPEC.md](SPEC.md) 为准，涉及**测试策略**以 [TEST_SPEC.md](TEST_SPEC.md) 为准。
> 文档与代码/事实不一致就是 bug：改代码时同步改文档，由 `tests/test_docs_consistency.js` 兜底。

## 1. 开发哲学

1. **测试先行（红 → 绿）**：先写下能复现问题的失败测试并保存失败输出（证据），再改实现，
   最后用同一命令复跑并保存通过输出。修 bug 不允许只有“我试了能跑”。
2. **规格与代码漂移即 bug**：`docs/SPEC.md`、README、安装说明、工具清单、版本号必须与实现同源；
   发现过期表述当场修掉，不把“以后再补”留成第二真相。
3. **单一权威实现**：同一事实只保留一个权威来源。版本号来自 `src/shared/version.js`；
   MCP 工具清单来自 `src/main/mcp_tools.js`；WS 方法来自 `ws_server.js`；
   更新检测常量来自 `src/shared/update_check.cjs`。文档只引用，不复制出第二套会漂移的数字。
4. **失败必须如实报告**：工具/测试/操作失败时返回真实失败原因，不用“看起来成功”掩盖；
   修复未验证就不标完成。测试跳过（skip）要说明原因，不伪装成 passed。
5. **语义优先，截图仅诊断**：读页面走语义树 / CDP / 应用数据模型，不依赖 OCR；
   `browse_screenshot` 只用于视觉诊断（布局、画布、验证码等），不做常规读页面的主路径。
6. **可回滚的小步前进**：一次只做一个主题（一个计划阶段一个 commit），改动尽量独立可 revert；
   高风险操作先备份基线（git bundle / 文件快照）并写进计划。

## 2. 开发环境与常用命令

- **Node.js ≥ 22.12.0**（与 `package.json` `engines` 一致；`@electron/asar` 等依赖要求 22.12+）。
- 需要桌面会话（GUI 应用）；Linux CI 用 `xvfb-run`。
- 首次拉取：`npm ci`（会下载 Electron 引擎，国内可设 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`）。

| 目的 | 命令 | 说明 |
|---|---|---|
| 全量单测 | `npm test` | 先 `pretest` 生成 `build/icon.png`，再 `vitest run` |
| 直接运行 Vitest | `npx vitest run` | `tests/_global_icons.mjs` 作为 globalSetup 会补齐图标 PNG，macOS/Linux 均可复现 |
| 运行单个测试文件 | `npx vitest run tests/test_xxx.js` | 修 bug 时先跑红，再跑绿 |
| 静态检查 | `npm run lint` / `npm run syntax` | ESLint flat config；`node --check` 全量语法检查 |
| 统一验收门禁 | `npm run verify` | `lint` + `syntax` + 全量单测（含文档一致性测试）+ 核心 e2e（`smoke/interact/upload/security/contract`） |
| 核心 e2e | `npm run e2e:core` | 复用 `e2e/run_all.cjs`，独立端口 + 可信摘要，fail-closed |
| 单项 e2e | `npm run smoke` / `security` / `background` / `input_routing` / `contract` | 起真实 Electron（隔离 profile），改动涉及相应区域必须跑 |
| 全量 e2e | `npm run e2e:all` | 全部 29 个套件，发版前跑 |
| 文档一致性 | `npx vitest run tests/test_docs_consistency.js` | 工具数、禁止过期说法、链接、Node engines |
| 图标产物 | `npm run icons` / `npm run icon:check` | 改 `build/icon.svg` 后重建整条图标链 |

### 测试基线（2026-12-30 实测）

- `npx vitest run`：**176 测试文件 / 3020 条（3018 passed，2 skipped，0 failed）**。
- 文档写数字必须带测量日期与命令；数字变化（新增测试/套件）在对应改动中同步更新 SPEC 基线。

## 3. 开发规范

### 3.1 提交与计划纪律

- 计划写在**本地** `.planning/<日期>-<主题>/PLAN.md`，配套 `progress.md`、`findings.md`、`evidence/`；
  `.planning/` 已在 `.gitignore` 中，**绝不入库，也不进入公开分支/tag 历史**。
- 每个阶段（S0、S1…）完成并验收后才进入下一阶段，不跳步、不合并阶段；
  阶段完成条件 = 全部验收标准有证据（命令输出、文件、CI 链接），并勾选 `PLAN.md`、更新 `progress.md`/`findings.md`。
- 一个阶段一个独立 commit（信息用 `type(scope): 摘要`，如 `fix(ci): ...`、`docs: ...`），
  推送后确认 CI 结果；若需回滚，单独 `git revert <stage-commit>`。
- 不提交个人隐私、真实内网地址、凭据、用户目录数据；文档示例统一用 `example.com` / `192.0.2.x` / `<NAS-IP>` 等占位。
- 失败测试/未通过门禁不得提交为“完成”；需要临时妥协必须写进 `findings.md` 并在计划中保留待办。

### 3.2 代码结构约束

- **大文件预算**：`src/main/page_manager.js` 拆分后不得超过 **6800 行**（由 `tests/test_file_size_budget.js` 钉住，S5 建立）；
  新增子系统必须建独立模块（如 `pm_embedded_scripts.js` / `pm_cdp_lifecycle.js` / `pm_snapshot_helpers.js`），
  不允许继续往 `page_manager.js` 堆内嵌脚本或成片工具函数。
- **单一权威实现**：不在两处复制同一逻辑（工具清单、协议方法、常量、格式化函数等）；需要共享时抽模块并补测试。
- **风格/语法**：所有 `src/`、`scripts/`、`bin/`、`e2e/`、`tests/` 的 JS/CJS/MJS 必须通过 `npm run lint`；
  新文件遵循仓库现有风格（2 空格缩进、单引号、分号、CommonJS/ESM 按目录约定）。
- **文档同步**：修改 MCP 工具数、Node engines、CI job、Chromium/Electron 版本、测试基线，必须同步更新
  README / README-CN / SPEC / DEVELOPMENT 等，并跑 `npx vitest run tests/test_docs_consistency.js`。
- **依赖与网络**：不新增需要联网才能跑的测试；测试中的外部命令优先用 Node 内置能力（如 `node:crypto`），保持 macOS/Linux 可移植。

### 3.3 发布门禁

- `npm run verify` 通过 → `npm run e2e:all`（或发版脚本要求套件）通过 → GitHub Release / npm / MCP registry 核对。
- `scripts/release.cjs` 默认跑全量 vitest（`--quick-test` 仅作显式应急开关并打印警告）并强制核心 e2e 闸门（`interact/upload/security/contract`，fail-closed）；`--dry` 会真实跑完测试与 e2e 闸门但停在写版本号/commit/tag 之前。CI 同步跑 lint、syntax、单测与核心 e2e job。
- 发布包必须包含 README 引用的文档/示例资源，或使用可直接访问的绝对链接（`npm pack --dry-run` 核对）。

## 4. 日志规范

| 内容 | 位置 | 是否公开 |
|---|---|---|
| 阶段计划、进度、发现 | `.planning/<日期>-<主题>/PLAN.md`、`progress.md`、`findings.md` | 否，仅本地 |
| 验收证据 | `.planning/<日期>-<主题>/evidence/S<N>-<名称>.txt`（如 `S2-red.txt` / `S2-green.txt` / `S2-ci.txt`） | 否，仅本地 |
| 当前项目状态 | `docs/STATUS.md` | 是（唯一当前状态入口） |
| 待办排序 | `docs/BACKLOG.md` | 是 |
| 发布说明 | `docs/release-notes/vX.Y.Z.md` | 是（唯一版本说明位置） |
| 历史审计/计划归档 | `docs/audit/`、`docs/PLAN_*.md`、`docs/refactor/` | 只读归档，不代表当前状态 |
| 运行时错误日志 | `~/.ai-browser/logs/error.jsonl`（用户在设置中可改 `AI_BROWSER_USER_DATA`） | 本地用户数据 |

- 2026-10-30 审计的旧快照已移到 `docs/archive/2026-10-30-audit/`（`TODO.md`、`findings.md`、`progress.md`、`task_plan.md`），是**历史快照**，不是当前日志；
  当前状态只看 `docs/STATUS.md`，当前待办只看 `docs/BACKLOG.md`。
- 证据文件名固定前缀 `S<N>-`，内容必须包含命令、日期、结果摘要；CI 结果附 run URL/编号。
- 日志里不写 token、密码、cookie、个人身份信息（PII）；涉及凭据的输出必须脱敏。
- 安全边界：本机控制 WS 只绑 `127.0.0.1`、拒绝带 `Origin` 的握手且不设 token（决策 [D-023](product/DECISIONS.md)）；改动连接/鉴权代码必须跑 `npm run security`（已含在 `npm run verify`、CI e2e-core 与发版闸门），不要把放开 Origin 或端口暴露写进默认路径。

## 5. 手册地图

| 文档 | 角色 | 权威性 |
|---|---|---|
| [README-CN.md](../README-CN.md) / [README.md](../README.md) | 用户入口、安装、MCP 配置、工具清单概览 | 与 `mcp_tools.js` / `package.json` 一致 |
| [SPEC.md](SPEC.md) | **当前实现**的唯一技术规格（架构、协议、边界、测试基线） | 与代码不一致即 bug |
| [TEST_SPEC.md](TEST_SPEC.md) | 测试策略、套件职责与回归要求 | 测试行为以代码为准 |
| `docs/DEVELOPMENT.md`（本文） | 开发哲学、开发规范、日志规范、手册地图 | 流程权威 |
| [STATUS.md](STATUS.md) | 当前状态、已验收能力、已知风险 | 当前状态唯一入口 |
| [BACKLOG.md](BACKLOG.md) | 按优先级排序的待办 | 待办唯一入口 |
| [docs/product/ROADMAP.md](product/ROADMAP.md) | 产品路线图（规划语境，不是承诺清单） | 产品方向参考 |
| [docs/release-notes/](release-notes/) | 每个版本的发布说明 | 版本事实唯一公开记录 |
| `docs/README.md` | 文档索引（S7 建立） | 导航 |
| `docs/audit/`、`docs/PLAN_*.md`、`docs/refactor/` | 历史审计与计划归档 | 只作历史资料，不改写 |

> 新增/更名权威文档时，同步更新本表与 `docs/README.md`，并跑文档一致性测试。
